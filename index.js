// dsh-mode-switch — host half.
//
// Two backends share one bridge:
//   hub     — the original personal setup: modes.json + skills.lock.json +
//             skillsync.py `mode <name> --platform dsh --apply`.
//   library — the generic setup: a modes file names a skill library directory
//             and the DSH skill directory, and this plugin manages the links
//             itself with Node. No Python, no lock file, no fixed hub path.
//
// `apply(ctx, config)` picks the backend from `config.backend`
// ("auto" | "hub" | "library"; default "auto").
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdir,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rmdir,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const name = "dsh-mode-switch";

const PLATFORM = "dsh";
const ROUTE_PREFIX = "/api/dsh-mode";
const HUB_DEFAULT = "D:\\skills-hub";
const MAX_BODY_BYTES = 64 * 1024;
const MAX_LIBRARY_DEPTH = 4;
const MAX_PROMPT_CHARS = 8000;

export function hubDir(config) {
  const fromConfig = config && typeof config.hub === "string" ? config.hub.trim() : "";
  return fromConfig || process.env.DSH_MODE_HUB || HUB_DEFAULT;
}

function pythonBin(config) {
  const fromConfig = config && typeof config.python === "string" ? config.python.trim() : "";
  return fromConfig || process.env.DSH_MODE_PYTHON || "python";
}

function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
}

export function modesFilePath(config) {
  const fromConfig = config && typeof config.modesFile === "string" ? config.modesFile.trim() : "";
  return fromConfig || process.env.DSH_MODE_MODES_FILE || path.join(dshHome(), "mode-switch", "modes.json");
}

/* ------------------------------------------------------------------ */
/* Persistent history, preferences and change revision                 */
/* ------------------------------------------------------------------ */

const HISTORY_LIMIT = 10;
const UNDO_MIN_SECONDS = 3;
const UNDO_MAX_SECONDS = 120;
const UNDO_DEFAULT_SECONDS = 10;

export function historyFilePath(config) {
  const fromConfig = config && typeof config.historyFile === "string" ? config.historyFile.trim() : "";
  return fromConfig || process.env.DSH_MODE_HISTORY_FILE || path.join(dshHome(), "mode-switch", "history.json");
}

export function prefsFilePath(config) {
  const fromConfig = config && typeof config.prefsFile === "string" ? config.prefsFile.trim() : "";
  return fromConfig || process.env.DSH_MODE_PREFS_FILE || path.join(dshHome(), "mode-switch", "preferences.json");
}

function emptyHistory() {
  return { version: 1, past: [], future: [] };
}

function sanitizeHistoryEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  if (entry.kind !== "switch" && entry.kind !== "save") return null;
  if (typeof entry.id !== "string" || !entry.id) return null;
  if (typeof entry.label !== "string") return null;
  const clean = { id: entry.id, kind: entry.kind, label: entry.label, time: Number.isFinite(entry.time) ? entry.time : 0 };
  if (entry.kind === "switch") {
    if (entry.before !== null && typeof entry.before !== "string") return null;
    if (entry.after !== null && typeof entry.after !== "string") return null;
    clean.before = entry.before === undefined ? null : entry.before;
    clean.after = entry.after === undefined ? null : entry.after;
  } else {
    if (!entry.before || typeof entry.before !== "object" || Array.isArray(entry.before)) return null;
    if (!entry.after || typeof entry.after !== "object" || Array.isArray(entry.after)) return null;
    clean.before = entry.before;
    clean.after = entry.after;
  }
  return clean;
}

/** Read history.json; a missing or damaged file is treated as empty history. */
export async function readHistory(file) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return emptyHistory();
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return emptyHistory();
  }
  if (!data || typeof data !== "object") return emptyHistory();
  const pick = (list) =>
    (Array.isArray(list) ? list.map(sanitizeHistoryEntry).filter(Boolean) : []).slice(-HISTORY_LIMIT);
  return { version: 1, past: pick(data.past), future: pick(data.future) };
}

async function writeJsonFile(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2) + "\n", "utf8");
  await rename(temporary, file);
}

/** The public shape is deliberately small: no mode snapshots leave the host. */
export function publicHistory(history) {
  const brief = (list) => list.map((entry) => ({ id: entry.id, kind: entry.kind, label: entry.label, time: entry.time }));
  return { past: brief(history.past), future: brief(history.future), limit: HISTORY_LIMIT };
}

export async function readPrefs(file) {
  let data = null;
  try {
    data = JSON.parse(await readFile(file, "utf8"));
  } catch {
    data = null;
  }
  const raw = data && Number(data.undoSeconds);
  const value = Number.isFinite(raw) ? Math.round(raw) : UNDO_DEFAULT_SECONDS;
  return { undoSeconds: Math.min(UNDO_MAX_SECONDS, Math.max(UNDO_MIN_SECONDS, value)) };
}

export function validUndoSeconds(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= UNDO_MIN_SECONDS && n <= UNDO_MAX_SECONDS ? n : null;
}

/** Snapshot only the editable part of a mode list; safe to persist in history.json. */
export function snapshotModes(modes) {
  const result = {};
  for (const mode of Array.isArray(modes) ? modes : []) {
    if (!mode || typeof mode.key !== "string") continue;
    const spec = {
      label: typeof mode.label === "string" ? mode.label : mode.key,
      skills: Array.isArray(mode.skills) ? [...mode.skills] : [],
    };
    if (mode.all === true) spec.all = true;
    if (Array.isArray(mode.agentsSkills)) spec.agentsSkills = [...mode.agentsSkills];
    if (typeof mode.prompt === "string" && mode.prompt) spec.prompt = mode.prompt;
    result[mode.key] = spec;
  }
  return result;
}

/** One-line Chinese summary of a save, used as the history entry label. */
export function describeModesChange(before, after) {
  const b = before || {};
  const a = after || {};
  const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const added = Object.keys(a).filter((key) => !owns(b, key)).length;
  const removed = Object.keys(b).filter((key) => !owns(a, key)).length;
  const modified = Object.keys(a).filter((key) => owns(b, key) && JSON.stringify(a[key]) !== JSON.stringify(b[key])).length;
  const parts = [];
  if (added) parts.push(`新增 ${added} 个`);
  if (modified) parts.push(`修改 ${modified} 个`);
  if (removed) parts.push(`删除 ${removed} 个`);
  if (parts.length === 0) {
    parts.push(JSON.stringify(Object.keys(b)) === JSON.stringify(Object.keys(a)) ? "未改变模式" : "调整了顺序");
  }
  return `保存：${parts.join("、")}`;
}

function sameSet(a, b) {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

function isInside(child, parent) {
  const relative = path.relative(parent, child);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/* ------------------------------------------------------------------ */
/* Hub backend (legacy, kept for the existing personal setup)          */
/* ------------------------------------------------------------------ */

/** Read the current state of the DSH skill directory against the hub's modes. */
export async function loadState(hub) {
  const [modesText, lockText] = await Promise.all([
    readFile(path.join(hub, "modes.json"), "utf8"),
    readFile(path.join(hub, "skills.lock.json"), "utf8"),
  ]);
  const modesCfg = JSON.parse(modesText);
  const lock = JSON.parse(lockText);
  const platform = lock && lock.platforms && lock.platforms[PLATFORM];
  if (!platform || typeof platform.dir !== "string") {
    throw new Error("skills.lock.json has no dsh platform directory");
  }
  const dir = platform.dir;
  const present = new Set();
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    present.add(entry.name);
  }
  const skills = (lock && lock.skills) || {};
  const eligible = new Set(
    Object.keys(skills).filter((skill) => Array.isArray(skills[skill].targets) && skills[skill].targets.includes(PLATFORM)),
  );
  const selected = new Set([...present].filter((entry) => eligible.has(entry)));
  const modes = [];
  let current = null;
  for (const [key, spec] of Object.entries(modesCfg.modes || {})) {
    const wanted = spec && spec.all
      ? [...eligible]
      : (Array.isArray(spec && spec.skills) ? spec.skills.filter((skill) => eligible.has(skill)) : []);
    const wantedSet = new Set(wanted);
    const active = wanted.length > 0 ? sameSet(selected, wantedSet) : selected.size === 0;
    if (active && current === null) current = key;
    modes.push({
      key,
      label: (spec && typeof spec.label === "string" && spec.label) || key,
      count: wanted.length,
      selectedCount: wanted.filter((skill) => present.has(skill)).length,
      missing: wanted.filter((skill) => !present.has(skill)),
      active,
      all: Boolean(spec && spec.all),
    });
  }
  return {
    backend: "hub",
    hub,
    dir,
    platform: PLATFORM,
    total: eligible.size,
    selected: selected.size,
    current,
    modes,
  };
}

function runSkillsync(hub, python, mode) {
  return new Promise((resolve) => {
    execFile(
      python,
      [path.join(hub, "skillsync.py"), "mode", mode, "--platform", PLATFORM, "--apply"],
      {
        cwd: hub,
        timeout: 60_000,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
      },
      (error, stdout, stderr) => {
        resolve({
          code: error ? (typeof error.code === "number" ? error.code : 1) : 0,
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
          error: error ? String(error.message || error) : undefined,
        });
      },
    );
  });
}

/** Apply one mode through skillsync.py and return the fresh state. */
export async function switchMode(hub, python, mode) {
  if (typeof mode !== "string" || !/^[^\s/\\]{1,64}$/.test(mode)) {
    return { ok: false, status: 400, code: "invalid-mode", message: "模式名无效" };
  }
  const before = await loadState(hub);
  if (!before.modes.some((entry) => entry.key === mode)) {
    return { ok: false, status: 400, code: "unknown-mode", message: `未知模式：${mode}` };
  }
  const run = await runSkillsync(hub, python, mode);
  const output = [run.stdout, run.stderr].filter(Boolean).join("\n").trim();
  if (run.code !== 0) {
    return { ok: false, status: 500, code: "sync-failed", message: run.error || "skillsync.py 执行失败", output };
  }
  const after = await loadState(hub);
  const warnings = run.stdout
    .split(/\r?\n/)
    .filter((line) => /^\s+[!?]\s/.test(line))
    .map((line) => line.trim());
  return { ok: true, data: { ...after, output, warnings, reached: after.current === mode } };
}

/* ------------------------------------------------------------------ */
/* Library backend (generic)                                           */
/* ------------------------------------------------------------------ */

async function readLibraryConfig(config) {
  const file = modesFilePath(config);
  let data;
  try {
    data = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error && error.code === "ENOENT") {
      throw new Error(`模式配置不存在：${file}。请参考插件目录里的 modes.example.json 创建它。`);
    }
    throw error;
  }
  const library = (config && config.library) || process.env.DSH_MODE_LIBRARY || data.library;
  const target = (config && config.target) || process.env.DSH_MODE_TARGET || data.target;
  if (typeof library !== "string" || !library.trim()) {
    throw new Error(`模式配置缺少 library：${file}`);
  }
  if (typeof target !== "string" || !target.trim()) {
    throw new Error(`模式配置缺少 target：${file}`);
  }
  const libraryDir = path.resolve(library);
  const targetDir = path.resolve(target);
  if (libraryDir === targetDir || isInside(targetDir, libraryDir)) {
    throw new Error("target 不能等于或位于 library 内部，否则切换会删掉技能库本身");
  }
  let extra = null;
  if (data.extra && data.extra.enabled) {
    const extraDir = data.extra.dir;
    if (typeof extraDir !== "string" || !extraDir.trim()) {
      throw new Error(`模式配置的 extra.dir 无效：${file}`);
    }
    const libraries = Array.isArray(data.extra.libraries)
      ? data.extra.libraries.filter((entry) => typeof entry === "string" && entry.trim()).map((entry) => path.resolve(entry))
      : [];
    extra = {
      enabled: true,
      dir: path.resolve(extraDir),
      libraries,
    };
  }
  return { file, libraryDir, targetDir, modes: data.modes || {}, raw: data, extra };
}

/**
 * Find skill directories under a library root. A directory is a skill when it
 * contains a SKILL.md file; the id is the directory name. Nested category
 * directories are supported (skills/<category>/<name>/SKILL.md).
 */
export async function discoverSkills(root) {
  const found = new Map();
  const duplicates = [];
  const categories = new Map();
  async function walk(dir, depth) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((entry) => entry.isFile() && entry.name === "SKILL.md")) {
      const id = path.basename(dir);
      if (found.has(id)) duplicates.push({ name: id, first: found.get(id), skipped: dir });
      else {
        found.set(id, dir);
        const category = path.relative(path.resolve(root), path.dirname(dir)) || "未分类";
        categories.set(id, category.split(path.sep).join(" / "));
      }
      return;
    }
    if (depth >= MAX_LIBRARY_DEPTH) return;
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      await walk(path.join(dir, entry.name), depth + 1);
    }
  }
  await walk(path.resolve(root), 0);
  return { skills: found, duplicates, categories };
}

async function readTargetNames(targetDir) {
  const present = new Set();
  try {
    for (const entry of await readdir(targetDir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      if (entry.isDirectory() || entry.isSymbolicLink()) present.add(entry.name);
    }
  } catch (error) {
    if (!error || error.code !== "ENOENT") throw error;
  }
  return present;
}

async function linkPointsInside(linkPath, libraryDir) {
  try {
    const resolved = await realpath(linkPath);
    return isInside(resolved, libraryDir);
  } catch {
    return false;
  }
}

async function createLink(source, dest) {
  await symlink(source, dest, process.platform === "win32" ? "junction" : "dir");
}

function pathKey(value) {
  const resolved = path.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isInsideAny(child, roots) {
  return roots.some((root) => isInside(child, root));
}

/**
 * Discover the optional user-level skill directory (for example
 * ~/.agents/skills). Only links whose real target lives in one of the
 * configured libraries are considered managed.
 */
async function discoverExtra(extra) {
  if (!extra || !extra.enabled) return { extra: null, available: new Map(), present: new Map(), warnings: [] };
  const available = new Map();
  const warnings = [];
  for (const library of extra.libraries) {
    let discovered;
    try {
      discovered = await discoverSkills(library);
    } catch {
      continue;
    }
    for (const [id, dir] of discovered.skills) {
      if (!available.has(id)) available.set(id, { id, source: dir, library });
    }
    for (const duplicate of discovered.duplicates) {
      warnings.push(`用户级重复技能名 ${duplicate.name}：使用 ${duplicate.first}，忽略 ${duplicate.skipped}`);
    }
  }
  const present = new Map();
  let entries = [];
  try {
    entries = await readdir(extra.dir, { withFileTypes: true });
  } catch (error) {
    if (!error || error.code !== "ENOENT") throw error;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const linkPath = path.join(extra.dir, entry.name);
    let target = null;
    let managed = false;
    try {
      target = await realpath(linkPath);
      managed = entry.isSymbolicLink() && isInsideAny(target, extra.libraries);
    } catch {
      target = null;
    }
    present.set(entry.name, { name: entry.name, linkPath, target, managed });
  }
  return { extra, available, present, warnings };
}

async function removeLink(dest) {
  try {
    await rmdir(dest);
  } catch {
    await unlink(dest);
  }
}

/** Read-only state for the generic library backend. */
export async function loadLibraryState(config) {
  const resolved = await readLibraryConfig(config);
  const { skills, duplicates, categories } = await discoverSkills(resolved.libraryDir);
  const extraState = await discoverExtra(resolved.extra);
  const present = await readTargetNames(resolved.targetDir);
  const eligible = new Set(skills.keys());
  const selected = new Set([...present].filter((entry) => eligible.has(entry)));
  const extraSelected = new Set(
    [...extraState.present.values()].filter((entry) => entry.managed).map((entry) => entry.name),
  );
  const modes = [];
  let current = null;
  const warnings = [
    ...duplicates.map((entry) => `重复技能名 ${entry.name}：使用 ${entry.first}，忽略 ${entry.skipped}`),
    ...extraState.warnings,
  ];
  for (const [key, spec] of Object.entries(resolved.modes)) {
    const declared = spec && spec.all ? [...eligible] : (Array.isArray(spec && spec.skills) ? spec.skills : []);
    const wanted = declared.filter((skill) => eligible.has(skill));
    const unknown = declared.filter((skill) => !eligible.has(skill));
    const agentsDeclared = Array.isArray(spec.agentsSkills) ? spec.agentsSkills : null;
    const agentsWanted = agentsDeclared
      ? agentsDeclared.filter((skill) => extraState.available.has(skill) || extraState.present.get(skill)?.managed)
      : null;
    const workspaceActive = wanted.length > 0 ? sameSet(selected, new Set(wanted)) : selected.size === 0;
    const agentsActive = agentsWanted === null
      ? true
      : sameSet(extraSelected, new Set(agentsWanted));
    const active = workspaceActive && agentsActive;
    if (active && current === null) current = key;
    modes.push({
      key,
      label: (spec && typeof spec.label === "string" && spec.label) || key,
      count: wanted.length,
      selectedCount: wanted.filter((skill) => present.has(skill)).length,
      missing: wanted.filter((skill) => !present.has(skill)),
      unknown,
      active,
      all: Boolean(spec && spec.all),
      skills: declared,
      agentsSkills: agentsDeclared,
      prompt: (spec && typeof spec.prompt === "string" && spec.prompt) || "",
      agentsCount: agentsWanted === null ? null : agentsWanted.length,
    });
  }
  const groups = new Map();
  for (const [id, category] of categories) {
    if (!groups.has(category)) groups.set(category, []);
    groups.get(category).push(id);
  }
  const catalog = [...groups.entries()]
    .map(([category, ids]) => ({ category, skills: ids.sort((a, b) => a.localeCompare(b)) }))
    .sort((a, b) => a.category.localeCompare(b.category));
  return {
    backend: "library",
    editable: true,
    modesFile: resolved.file,
    library: resolved.libraryDir,
    dir: resolved.targetDir,
    platform: PLATFORM,
    total: eligible.size,
    selected: selected.size,
    current,
    modes,
    catalog,
    extra: extraState.extra
      ? {
          enabled: true,
          dir: extraState.extra.dir,
          libraries: extraState.extra.libraries,
          selected: extraSelected.size,
          skills: [...extraState.available.values()]
            .map((entry) => ({
              id: entry.id,
              category: path.relative(entry.library, path.dirname(entry.source)).split(path.sep).join(" / ") || "用户级",
              linked: extraState.present.has(entry.id) && extraState.present.get(entry.id).managed,
            }))
            .sort((a, b) => a.id.localeCompare(b.id)),
        }
      : { enabled: false, dir: null, libraries: [], selected: 0, skills: [] },
    warnings,
  };
}

/**
 * Work out everything a switch would do, without touching the filesystem.
 * `switchLibraryMode` executes the plan and `previewLibraryMode` reports it.
 */
async function buildLibraryPlan(config, mode) {
  if (typeof mode !== "string" || !/^[^\s/\\]{1,64}$/.test(mode)) {
    return { ok: false, status: 400, code: "invalid-mode", message: "模式名无效" };
  }
  const resolved = await readLibraryConfig(config);
  if (!Object.prototype.hasOwnProperty.call(resolved.modes, mode) || !resolved.modes[mode]) {
    return { ok: false, status: 400, code: "unknown-mode", message: `未知模式：${mode}` };
  }
  const spec = resolved.modes[mode];
  const { skills, duplicates } = await discoverSkills(resolved.libraryDir);
  const extraState = await discoverExtra(resolved.extra);
  const present = await readTargetNames(resolved.targetDir);
  const eligible = new Set(skills.keys());
  const declared = spec.all ? [...eligible] : (Array.isArray(spec.skills) ? spec.skills : []);
  const wanted = new Set(declared.filter((skill) => eligible.has(skill)));
  const warnings = duplicates.map(
    (entry) => `重复技能名 ${entry.name}：使用 ${entry.first}，忽略 ${entry.skipped}`,
  );
  warnings.push(...extraState.warnings);
  for (const skill of declared) {
    if (!eligible.has(skill)) warnings.push(`技能不存在，已跳过：${skill}`);
  }

  const creations = [];
  const removals = [];
  const unchanged = [];
  const blocked = [];

  for (const name of present) {
    if (wanted.has(name) || !eligible.has(name)) continue;
    const dest = path.join(resolved.targetDir, name);
    if (!(await linkPointsInside(dest, resolved.libraryDir))) {
      blocked.push(`${name}: 不是指向 library 的链接，保持原样`);
      continue;
    }
    removals.push({ name, dest });
  }
  for (const name of wanted) {
    if (present.has(name)) {
      const dest = path.join(resolved.targetDir, name);
      const source = skills.get(name);
      let resolvedLink = null;
      let resolvedSource = null;
      try {
        resolvedLink = await realpath(dest);
      } catch {
        resolvedLink = null;
      }
      try {
        resolvedSource = await realpath(source);
      } catch {
        resolvedSource = source;
      }
      const normalize = (value) => {
        const resolvedValue = path.resolve(value);
        return process.platform === "win32" ? resolvedValue.toLowerCase() : resolvedValue;
      };
      if (resolvedLink !== null && normalize(resolvedLink) === normalize(resolvedSource)) {
        unchanged.push(name);
        continue;
      }
      blocked.push(`${name}: 已有同名目录或链接，保持原样`);
      continue;
    }
    creations.push({ name, source: skills.get(name), dest: path.join(resolved.targetDir, name) });
  }
  creations.sort((a, b) => a.name.localeCompare(b.name));
  removals.sort((a, b) => a.name.localeCompare(b.name));
  unchanged.sort((a, b) => a.localeCompare(b));

  const extraCreations = [];
  const extraRemovals = [];
  const extraUnchanged = [];
  if (extraState.extra && Array.isArray(spec.agentsSkills)) {
    const wanted = new Set(spec.agentsSkills);
    for (const skill of wanted) {
      if (!extraState.available.has(skill)) warnings.push(`用户级技能不存在：${skill}`);
    }
    for (const entry of extraState.present.values()) {
      if (!entry.managed || wanted.has(entry.name) || !extraState.available.has(entry.name)) continue;
      extraRemovals.push({ name: entry.name, path: entry.linkPath });
    }
    for (const skill of wanted) {
      const available = extraState.available.get(skill);
      if (!available) continue;
      const existing = extraState.present.get(skill);
      if (existing) {
        if (!existing.managed) {
          blocked.push(`用户级 ${skill}：已有同名目录或外部链接，保持原样`);
          continue;
        }
        if (existing.target && pathKey(existing.target) === pathKey(available.source)) {
          extraUnchanged.push(skill);
          continue;
        }
        blocked.push(`用户级 ${skill}：链接指向别处，保持原样`);
        continue;
      }
      extraCreations.push({ name: skill, source: available.source, dest: path.join(extraState.extra.dir, skill) });
    }
    extraCreations.sort((a, b) => a.name.localeCompare(b.name));
    extraRemovals.sort((a, b) => a.name.localeCompare(b.name));
    extraUnchanged.sort((a, b) => a.localeCompare(b));
  }
  return {
    ok: true,
    resolved,
    spec,
    label: (spec && typeof spec.label === "string" && spec.label) || mode,
    mode,
    extraState,
    creations,
    removals,
    unchanged,
    extraCreations,
    extraRemovals,
    extraUnchanged,
    blocked,
    warnings,
  };
}

/** Read-only preview of what switching to `mode` would add, remove or leave alone. */
export async function previewLibraryMode(config, mode) {
  const plan = await buildLibraryPlan(config, mode);
  if (!plan.ok) return plan;
  return {
    ok: true,
    data: {
      mode: plan.mode,
      label: plan.label,
      add: plan.creations.map((item) => item.name),
      remove: plan.removals.map((item) => item.name),
      unchanged: plan.unchanged.slice(),
      extraAdd: plan.extraCreations.map((item) => item.name),
      extraRemove: plan.extraRemovals.map((item) => item.name),
      extraUnchanged: plan.extraUnchanged.slice(),
      blocked: plan.blocked.slice(),
      warnings: plan.warnings.slice(),
    },
  };
}

/** Apply one mode with Node-managed links; never touches unmanaged directories. */
export async function switchLibraryMode(config, mode) {
  const plan = await buildLibraryPlan(config, mode);
  if (!plan.ok) return plan;
  const { resolved, extraState } = plan;
  const blocked = plan.blocked.slice();
  const added = [];
  const removed = [];
  const extraAdded = [];
  const extraRemoved = [];

  if (plan.creations.length > 0) await mkdir(resolved.targetDir, { recursive: true });
  const output = [];
  for (const item of plan.removals) {
    try {
      await removeLink(item.dest);
      output.push(`- ${item.name}`);
      removed.push(item.name);
    } catch (error) {
      blocked.push(`${item.name}: 移除失败 ${String((error && error.message) || error)}`);
    }
  }
  for (const item of plan.creations) {
    try {
      await createLink(item.source, item.dest);
      output.push(`+ ${item.name}`);
      added.push(item.name);
    } catch (error) {
      blocked.push(`${item.name}: 创建失败 ${String((error && error.message) || error)}`);
    }
  }
  if (extraState.extra && plan.extraCreations.length > 0) {
    await mkdir(extraState.extra.dir, { recursive: true });
  }
  for (const item of plan.extraRemovals) {
    try {
      await removeLink(item.path);
      output.push(`- 用户级 ${item.name}`);
      extraRemoved.push(item.name);
    } catch (error) {
      blocked.push(`用户级 ${item.name}：移除失败 ${String((error && error.message) || error)}`);
    }
  }
  for (const item of plan.extraCreations) {
    try {
      await createLink(item.source, item.dest);
      output.push(`+ 用户级 ${item.name}`);
      extraAdded.push(item.name);
    } catch (error) {
      blocked.push(`用户级 ${item.name}：创建失败 ${String((error && error.message) || error)}`);
    }
  }
  const warnings = [...plan.warnings, ...blocked];
  const after = await loadLibraryState(config);
  return {
    ok: true,
    data: {
      ...after,
      output: output.join("\n"),
      warnings,
      reached: after.current === mode,
      changes: {
        added,
        removed,
        unchanged: plan.unchanged.slice(),
        extraAdded,
        extraRemoved,
        extraUnchanged: plan.extraUnchanged.slice(),
        blocked,
      },
    },
  };
}

function normalizeModes(modes) {
  if (!modes || typeof modes !== "object" || Array.isArray(modes)) {
    throw new Error("modes 必须是一个对象");
  }
  const entries = Object.entries(modes);
  if (entries.length === 0) throw new Error("至少保留一个模式");
  if (entries.length > 60) throw new Error("模式数量不能超过 60 个");
  const result = {};
  for (const [key, spec] of entries) {
    if (!/^[A-Za-z0-9\u4e00-\u9fff_-]{1,40}$/.test(key)) {
      throw new Error(`模式 key 不合法：${key}`);
    }
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
      throw new Error(`模式 ${key} 的定义无效`);
    }
    const label = typeof spec.label === "string" ? spec.label.trim() : "";
    if (!label || label.length > 60) throw new Error(`模式 ${key} 的名称需要 1–60 个字符`);
    const skills = Array.isArray(spec.skills)
      ? [...new Set(spec.skills.filter((skill) => typeof skill === "string" && skill && !skill.startsWith(".")))]
      : [];
    if (skills.length > 500) throw new Error(`模式 ${key} 的技能过多`);
    const entry = { label, skills };
    if (spec.all === true) entry.all = true;
    if (Array.isArray(spec.agentsSkills)) {
      entry.agentsSkills = [
        ...new Set(spec.agentsSkills.filter((skill) => typeof skill === "string" && skill && !skill.startsWith("."))),
      ];
      if (entry.agentsSkills.length > 500) throw new Error(`模式 ${key} 的用户级技能过多`);
    }
    if (typeof spec.prompt === "string" && spec.prompt.trim()) {
      if (spec.prompt.length > MAX_PROMPT_CHARS) {
        throw new Error(`模式 ${key} 的提示词超过 ${MAX_PROMPT_CHARS} 字符`);
      }
      entry.prompt = spec.prompt;
    }
    result[key] = entry;
  }
  return result;
}

/**
 * Persist edited mode definitions and re-apply the current mode so link changes
 * are reflected immediately. Only the library backend is writable.
 */
export async function saveLibraryModes(config, modes) {
  const resolved = await readLibraryConfig(config);
  const text = await readFile(resolved.file, "utf8");
  const data = JSON.parse(text);
  data.version = 2;
  data.modes = normalizeModes(modes);
  const temporary = `${resolved.file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(data, null, 2) + "\n", "utf8");
  await rename(temporary, resolved.file);
  let state = await loadLibraryState(config);
  if (state.current) {
    const applied = await switchLibraryMode(config, state.current);
    if (applied.ok) state = applied.data;
  }
  return state;
}

/* ------------------------------------------------------------------ */
/* First-run setup for the library backend                             */
/* ------------------------------------------------------------------ */

const SETUP_TEMPLATES = ["categories", "all-empty", "all-only"];

function defaultTargetDir(config, workspaceDir) {
  const fromConfig = config && typeof config.target === "string" ? config.target.trim() : "";
  if (fromConfig) return path.resolve(fromConfig);
  if (process.env.DSH_MODE_TARGET) return path.resolve(process.env.DSH_MODE_TARGET);
  const fromWorkspace = typeof workspaceDir === "string" ? workspaceDir.trim() : "";
  if (fromWorkspace) return path.resolve(fromWorkspace, ".dsh", "skills");
  return path.resolve(process.cwd(), ".dsh", "skills");
}

function slugModeKey(label, used) {
  const base = String(label || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28) || "group";
  let key = base;
  let index = 2;
  while (used.has(key)) key = `${base}-${index++}`;
  used.add(key);
  return key;
}

/** Common ancestor directory of several paths, or null when none exists. */
function commonAncestorPath(dirs) {
  if (!Array.isArray(dirs) || dirs.length === 0) return null;
  const split = (value) => path.resolve(value).split(path.sep).filter((part, index) => part !== "" || index === 0);
  const same = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
  let parts = split(dirs[0]);
  for (const dir of dirs.slice(1)) {
    const other = split(dir);
    let index = 0;
    while (index < parts.length && index < other.length && same(parts[index], other[index])) index++;
    if (index === 0) return null;
    parts = parts.slice(0, index);
  }
  const joined = parts.join(path.sep);
  return path.isAbsolute(joined) ? joined : `${joined}${path.sep}`;
}

async function realDirInfo(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return { isDir: true, hasSkill: entries.some((entry) => entry.isFile() && entry.name === "SKILL.md") };
  } catch {
    return { isDir: false, hasSkill: false };
  }
}

/**
 * Follow platform links inside a candidate directory (for example
 * ~/.dsh/skills whose entries are junctions into D:\skills-hub\skills) and
 * infer the real library root they point at. Read-only; never throws.
 */
async function deriveLibraryFromLinks(root) {
  const resolvedRoot = path.resolve(root);
  let realRoot;
  try {
    realRoot = await realpath(resolvedRoot);
  } catch {
    return null;
  }
  let start = resolvedRoot;
  if (pathKey(realRoot) !== pathKey(resolvedRoot)) {
    // The candidate directory itself is a link: its real target is the library.
    start = realRoot;
    const info = await realDirInfo(start);
    if (!info.isDir) return null;
    if (info.hasSkill) start = path.dirname(start);
  } else {
    let entries;
    try {
      entries = await readdir(start, { withFileTypes: true });
    } catch {
      return null;
    }
    const anchors = [];
    for (const entry of entries) {
      if (entry.name.startsWith(".") || !entry.isSymbolicLink()) continue;
      let real;
      try {
        real = await realpath(path.join(start, entry.name));
      } catch {
        continue;
      }
      const info = await realDirInfo(real);
      if (!info.isDir) continue;
      anchors.push(info.hasSkill ? path.dirname(real) : real);
    }
    if (anchors.length === 0) return null;
    const common = commonAncestorPath(anchors);
    if (!common) return null;
    start = common;
    const info = await realDirInfo(start);
    if (info.hasSkill) {
      const parent = path.dirname(start);
      if (parent !== start) start = parent;
    }
  }
  const discovered = await discoverSkills(start);
  return discovered.skills.size > 0 ? start : null;
}

/**
 * Describe a fresh library setup without writing anything: look for existing
 * skill directories in a few conventional places so the first run can be a
 * single click. Nothing outside the returned description is touched.
 */
export async function librarySetupState(config = {}, workspaceDir = "") {
  const targetDir = defaultTargetDir(config, workspaceDir);
  const explicit = (config && typeof config.library === "string" && config.library.trim()) || process.env.DSH_MODE_LIBRARY || "";
  const seen = new Set();
  const raw = [];
  const add = (dir, preferred) => {
    if (typeof dir !== "string" || !dir.trim()) return;
    const resolved = path.resolve(dir.trim());
    const key = pathKey(resolved);
    if (seen.has(key)) return;
    seen.add(key);
    raw.push({ dir: resolved, preferred });
  };
  add(explicit, true);
  add(path.join(os.homedir(), ".agents", "skills"), false);
  add(path.join(os.homedir(), ".dsh", "skills"), false);
  add(path.join(os.homedir(), ".dsh", "skills-library"), false);
  add(path.join(process.cwd(), "skills"), false);
  add(path.join(process.cwd(), ".dsh", "skills-library"), false);
  add(path.join(hubDir(config || {}), "skills"), false);
  const candidates = [];
  const candidateKeys = new Set();
  const consider = async (dir, meta = {}) => {
    const resolved = path.resolve(dir);
    const key = pathKey(resolved);
    if (candidateKeys.has(key)) {
      if (meta.derived) {
        const existing = candidates.find((entry) => pathKey(entry.library) === key);
        if (existing) existing.derived = true;
      }
      return;
    }
    if (!existsSync(resolved)) return;
    const same = key === pathKey(targetDir);
    const insideTarget = isInside(key, pathKey(targetDir));
    const targetInside = isInside(pathKey(targetDir), key);
    if (same || insideTarget || targetInside) return;
    let discovered;
    try {
      discovered = await discoverSkills(resolved);
    } catch {
      return;
    }
    if (discovered.skills.size === 0) return;
    const categories = [...new Set(discovered.categories.values())];
    const derived = Boolean(meta.derived);
    candidateKeys.add(key);
    candidates.push({
      library: resolved,
      count: discovered.skills.size,
      categories: categories.slice(0, 8),
      examples: [...discovered.skills.keys()].slice(0, 4),
      preferred: Boolean(meta.preferred),
      derived,
      score: discovered.skills.size + categories.length * 2,
    });
  };
  if (existsSync(targetDir)) {
    // A workspace that already links its skills points straight at the real library.
    const fromTarget = await deriveLibraryFromLinks(targetDir);
    if (fromTarget) await consider(fromTarget, { derived: true });
  }
  for (const item of raw) {
    if (!existsSync(item.dir)) continue;
    const derived = await deriveLibraryFromLinks(item.dir);
    const isAlias = Boolean(derived) && pathKey(derived) !== pathKey(item.dir);
    if (isAlias) {
      // The candidate is itself a link farm: offer the real library, not the alias.
      await consider(derived, { preferred: item.preferred, derived: true });
      continue;
    }
    await consider(item.dir, { preferred: item.preferred });
    if (derived) await consider(derived, { derived: true });
  }
  candidates.sort((a, b) =>
    Number(b.preferred) - Number(a.preferred)
    || b.score - a.score
    || b.count - a.count
    || a.library.localeCompare(b.library));
  const defaultLibrary = candidates.length > 0 ? candidates[0].library : "";
  return {
    backend: "library",
    editable: true,
    needsSetup: true,
    modesFile: modesFilePath(config),
    target: targetDir,
    targetSource: config && typeof config.target === "string" && config.target.trim()
      ? "config"
      : (process.env.DSH_MODE_TARGET ? "env" : (workspaceDir ? "workspace" : "cwd")),
    library: defaultLibrary,
    modes: [],
    catalog: [],
    total: 0,
    selected: 0,
    current: null,
    extra: { enabled: false, dir: null, libraries: [], selected: 0, skills: [] },
    warnings: [],
    setup: {
      candidates,
      templates: [...SETUP_TEMPLATES],
      defaultTemplate: "categories",
      target: targetDir,
      defaultLibrary,
      recommended: candidates.length > 0
        ? { library: defaultLibrary, target: targetDir, template: "categories" }
        : null,
    },
  };
}

/**
 * Create the library modes file for the first time. Refuses to overwrite an
 * existing file; the target directory is never created or modified here.
 */
export async function setupLibrary(config = {}, options = {}) {
  const file = modesFilePath(config);
  if (existsSync(file)) {
    const error = new Error(`模式配置已存在：${file}。不会覆盖，请直接在插件里编辑。`);
    error.code = "already-configured";
    throw error;
  }
  const libraryInput = options && typeof options.library === "string" ? options.library.trim() : "";
  const targetInput = options && typeof options.target === "string" ? options.target.trim() : "";
  if (!libraryInput) throw new Error("请填写技能库目录（里面是包含 SKILL.md 的技能文件夹）");
  if (!targetInput) throw new Error("请填写目标目录（通常是工作区的 .dsh/skills）");
  const libraryDir = path.resolve(libraryInput);
  const targetDir = path.resolve(targetInput);
  if (!existsSync(libraryDir)) throw new Error(`技能库目录不存在：${libraryDir}`);
  if (libraryDir === targetDir || isInside(pathKey(targetDir), pathKey(libraryDir))) {
    throw new Error("target 不能等于或位于 library 内部，否则切换会删掉技能库本身");
  }
  if (isInside(pathKey(libraryDir), pathKey(targetDir))) {
    throw new Error("技能库不能位于 target 内部，请换一个目录");
  }
  const { skills, categories } = await discoverSkills(libraryDir);
  if (skills.size === 0) throw new Error("技能库里没有找到包含 SKILL.md 的技能");
  const template = SETUP_TEMPLATES.includes(options.template) ? options.template : "categories";
  const modes = { all: { label: "全部技能", all: true } };
  if (template !== "all-only") {
    if (template === "categories") {
      const groups = new Map();
      for (const [id, category] of categories) {
        if (!groups.has(category)) groups.set(category, []);
        groups.get(category).push(id);
      }
      const used = new Set(["all", "empty"]);
      for (const category of [...groups.keys()].sort((a, b) => a.localeCompare(b))) {
        const key = slugModeKey(category, used);
        modes[key] = {
          label: String(category).slice(0, 60) || "未分类",
          skills: groups.get(category).slice().sort((a, b) => a.localeCompare(b)),
        };
      }
    }
    modes.empty = { label: "清空技能", skills: [] };
  }
  const data = { version: 2, library: libraryDir, target: targetDir, modes };
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(data, null, 2) + "\n", "utf8");
  await rename(temporary, file);
  return loadLibraryState(config);
}

/* ------------------------------------------------------------------ */
/* Backend selection                                                   */
/* ------------------------------------------------------------------ */

export function createBackend(config = {}) {
  const explicit = typeof config.backend === "string" ? config.backend : "auto";
  const hub = hubDir(config);
  const modesFile = modesFilePath(config);
  if (explicit === "library") return { kind: "library", config };
  if (explicit === "hub") return { kind: "hub", hub, python: pythonBin(config) };
  if (existsSync(modesFile)) return { kind: "library", config };
  if (existsSync(path.join(hub, "skillsync.py"))) return { kind: "hub", hub, python: pythonBin(config) };
  return { kind: "library", config };
}

/* ------------------------------------------------------------------ */
/* Bridge security                                                     */
/* ------------------------------------------------------------------ */

export function isLoopbackAddress(address) {
  return typeof address === "string" && (address === "::1" || address === "::ffff:127.0.0.1" || address.startsWith("127."));
}

function isLoopbackHostname(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1" || hostname.startsWith("127.");
}

/** Same-origin fence for the bridge routes (mirrors DSH's /api browser trust). */
export function hostAllowed(request) {
  const host = request && request.headers && request.headers.host;
  if (typeof host !== "string") return false;
  let hostUrl;
  try {
    hostUrl = new URL("http://" + host);
  } catch {
    return false;
  }
  if (request.headers["sec-fetch-site"] === "cross-site") return false;
  const origin = request.headers.origin;
  if (origin !== undefined) {
    try {
      if (new URL(origin).host !== hostUrl.host) return false;
    } catch {
      return false;
    }
  }
  if (!isLoopbackHostname(hostUrl.hostname)) return false;
  return isLoopbackAddress(request.socket && request.socket.remoteAddress);
}

/** Ask the connection service for the same admission decision the host uses. */
export function authRejection(request, connection) {
  if (connection === undefined || connection === null) return 503;
  const admit = connection.admit;
  if (typeof admit === "function") {
    try {
      const admission = admit.call(connection, request);
      if (admission && typeof admission === "object" && "rejection" in admission) return admission.rejection;
      if (admission && typeof admission === "object" && "peer" in admission) return undefined;
      return 503;
    } catch {
      return 503;
    }
  }
  const reject = connection.requestRejection;
  if (typeof reject !== "function") return 503;
  try {
    return reject.call(connection, request) ?? undefined;
  } catch {
    return 503;
  }
}

function writeJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
  });
  res.end(payload);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return undefined;
  }
}

export function apply(ctx, config = {}) {
  const backend = createBackend(config);
  let queue = Promise.resolve();
  let promptText = "";
  let invalidateSkills = null;
  let workspaceDir = "";

  // DSH knows the session's real working directory; use it for the first-run
  // target default when the plugin config does not pin one.
  if (typeof ctx.inject === "function") {
    ctx.inject(["workingDirectory"], (wctx) => {
      const readWorkspace = () => {
        try {
          const service = wctx.get("workingDirectory");
          const value = service && typeof service.defaultDirectory === "string" ? service.defaultDirectory.trim() : "";
          workspaceDir = value || "";
        } catch {
          workspaceDir = "";
        }
      };
      readWorkspace();
      if (typeof wctx.effect === "function") {
        wctx.effect(() => () => {
          workspaceDir = "";
        }, "dsh-mode: workspace default");
      }
    });
  }

  const rememberPrompt = (state) => {
    const current = Array.isArray(state.modes) ? state.modes.find((entry) => entry.key === state.current) : undefined;
    promptText = current && typeof current.prompt === "string" ? current.prompt : "";
  };
  const load = async () => {
    let state;
    if (backend.kind === "hub") state = await loadState(backend.hub);
    else if (!existsSync(modesFilePath(backend.config))) state = await librarySetupState(backend.config, workspaceDir);
    else state = await loadLibraryState(backend.config);
    rememberPrompt(state);
    return state;
  };
  const change = (mode) =>
    backend.kind === "hub" ? switchMode(backend.hub, backend.python, mode) : switchLibraryMode(backend.config, mode);
  const save = (modes) => saveLibraryModes(backend.config, modes);

  const historyFile = historyFilePath(config);
  const prefsFile = prefsFilePath(config);
  let historySeq = 0;
  let revision = 1;
  const waiters = new Set();
  const broadcast = () => {
    revision += 1;
    for (const wake of [...waiters]) wake();
  };
  const enqueue = (work) => {
    const task = queue.then(work);
    queue = task.catch(() => {});
    return task;
  };
  const recordHistory = async (entry) => {
    try {
      const history = await readHistory(historyFile);
      history.past.push({
        ...entry,
        id: `${Date.now().toString(36)}-${(++historySeq).toString(36)}`,
        time: Date.now(),
      });
      if (history.past.length > HISTORY_LIMIT) history.past.splice(0, history.past.length - HISTORY_LIMIT);
      history.future = [];
      await writeJsonFile(historyFile, history);
    } catch {
      // History is best-effort: it must never block a mode switch or a save.
    }
  };
  const modeLabel = (state, key) => {
    const found =
      state && Array.isArray(state.modes) ? state.modes.find((entry) => entry.key === key) : undefined;
    return (found && found.label) || key || "";
  };

  // Both switch and save record history inside the serial queue, after reading
  // the previous state, so concurrent calls cannot interleave their records.
  const serialSwitch = (mode) =>
    enqueue(async () => {
      let before = null;
      try {
        before = await load();
      } catch {
        before = null;
      }
      const result = await change(mode);
      if (result && result.ok) {
        const previous = before ? before.current : null;
        const next = result.data ? result.data.current : null;
        if (previous && previous !== next) {
          await recordHistory({
            kind: "switch",
            label: `切到「${modeLabel(result.data, next)}」`,
            before: previous || null,
            after: next || null,
          });
        }
        broadcast();
      }
      return result;
    });
  const serialSave = (modes) =>
    enqueue(async () => {
      let before = null;
      try {
        before = await load();
      } catch {
        before = null;
      }
      const state = await save(modes);
      if (before) {
        const beforeSnapshot = snapshotModes(before.modes);
        const afterSnapshot = snapshotModes(state.modes);
        if (JSON.stringify(beforeSnapshot) !== JSON.stringify(afterSnapshot)) {
          await recordHistory({
            kind: "save",
            label: describeModesChange(beforeSnapshot, afterSnapshot),
            before: beforeSnapshot,
            after: afterSnapshot,
          });
        }
      }
      broadcast();
      return state;
    });
  const serialStep = (direction) =>
    enqueue(async () => {
      const history = await readHistory(historyFile);
      const from = direction === "undo" ? history.past : history.future;
      const to = direction === "undo" ? history.future : history.past;
      if (from.length === 0) {
        const error = new Error(direction === "undo" ? "没有可撤销的操作" : "没有可重做的操作");
        error.code = "empty-history";
        throw error;
      }
      const entry = from[from.length - 1];
      let state;
      if (entry.kind === "save") {
        if (backend.kind !== "library") {
          const error = new Error("当前是 hub 后端；保存历史只适用于 library 后端");
          error.code = "read-only";
          throw error;
        }
        state = await save(direction === "undo" ? entry.before : entry.after);
      } else {
        const target = direction === "undo" ? entry.before : entry.after;
        if (typeof target !== "string" || !target) {
          const error = new Error("这条历史缺少可切回的模式");
          error.code = "missing-target";
          throw error;
        }
        const result = await change(target);
        if (!result || !result.ok) {
          const error = new Error((result && result.message) || "无法切回该模式");
          error.code = (result && result.code) || "switch-failed";
          error.status = (result && result.status) || 409;
          throw error;
        }
        state = result.data;
      }
      from.pop();
      to.push(entry);
      if (to.length > HISTORY_LIMIT) to.splice(0, to.length - HISTORY_LIMIT);
      await writeJsonFile(historyFile, history);
      rememberPrompt(state);
      refreshSkillCatalog();
      broadcast();
      return {
        state,
        history: publicHistory(history),
        entry: { id: entry.id, kind: entry.kind, label: entry.label, time: entry.time },
        direction,
      };
    });

  void load().catch(() => {});
  ctx.inject(["skills"], (sctx) => {
    sctx.effect(
      () =>
        sctx.get("skills").registerProvider((control) => {
          invalidateSkills = control.invalidate;
          return {
            name: "dsh-mode-switch-catalog",
            async list() {
              return { candidates: [], complete: true };
            },
            async get() {
              return undefined;
            },
          };
        }),
      "dsh-mode: catalog invalidation",
    );
  });
  const refreshSkillCatalog = () => {
    try {
      if (invalidateSkills) invalidateSkills();
    } catch {
      // Catalog invalidation is best-effort; the next session still picks the change up.
    }
  };
  ctx.inject(["systemPrompt"], (pctx) => {
    pctx.effect(
      () =>
        pctx.get("systemPrompt").section({
          name: "dsh-mode-switch.prompt",
          order: 900,
          text: () => promptText,
        }),
      "dsh-mode: system prompt",
    );
  });

  const guard = (req, res, getConnection) => {
    const rejection = authRejection(req, getConnection());
    if (rejection !== undefined) {
      const error = rejection === 401 || rejection === 403 ? "host authentication required" : "bridge admission unavailable";
      writeJson(res, typeof rejection === "number" ? rejection : 503, { ok: false, code: "admission", message: error });
      return false;
    }
    if (!hostAllowed(req)) {
      writeJson(res, 403, { ok: false, code: "forbidden", message: "requests must come from the local host" });
      return false;
    }
    if (req.method !== "POST") {
      writeJson(res, 405, { ok: false, code: "method", message: "method not allowed" });
      return false;
    }
    return true;
  };

  ctx.inject(["webServer"], (sctx) => {
    // DSH >= #8266 resolves `connection` through the authentication service.
    let connectionContext = sctx;
    if (typeof sctx.inject === "function") {
      sctx.inject(["connection.authentication"], (actx) => {
        connectionContext = actx;
        actx.effect(() => () => {
          if (connectionContext === actx) connectionContext = sctx;
        }, "dsh-mode: auth context");
      });
    }
    const getConnection = () => {
      try {
        return connectionContext.get("connection");
      } catch {
        return undefined;
      }
    };

    const routes = [
      {
        kind: "exact",
        path: `${ROUTE_PREFIX}/list`,
        handler: async (req, res) => {
          if (!guard(req, res, getConnection)) return;
          try {
            const state = await load();
            writeJson(res, 200, { ok: true, data: state });
          } catch (error) {
            writeJson(res, 500, { ok: false, code: "state-failed", message: String((error && error.message) || error) });
          }
        },
      },
      {
        kind: "exact",
        path: `${ROUTE_PREFIX}/preview`,
        handler: async (req, res) => {
          if (!guard(req, res, getConnection)) return;
          if (backend.kind !== "library") {
            writeJson(res, 400, {
              ok: false,
              code: "read-only",
              message: "当前是 hub 后端；切换预检只适用于 library 后端",
            });
            return;
          }
          const body = await readJsonBody(req);
          if (!body || typeof body !== "object" || typeof body.mode !== "string") {
            writeJson(res, 400, { ok: false, code: "bad-request", message: "请求体需要 { mode: string }" });
            return;
          }
          try {
            const task = queue.then(() => previewLibraryMode(backend.config, body.mode));
            queue = task.catch(() => {});
            const result = await task;
            if (!result.ok) {
              writeJson(res, result.status || 400, { ok: false, code: result.code, message: result.message });
              return;
            }
            writeJson(res, 200, { ok: true, data: result.data });
          } catch (error) {
            writeJson(res, 500, { ok: false, code: "preview-failed", message: String((error && error.message) || error) });
          }
        },
      },
      {
        kind: "exact",
        path: `${ROUTE_PREFIX}/switch`,
        handler: async (req, res) => {
          if (!guard(req, res, getConnection)) return;
          const body = await readJsonBody(req);
          if (!body || typeof body !== "object" || typeof body.mode !== "string") {
            writeJson(res, 400, { ok: false, code: "bad-request", message: "请求体需要 { mode: string }" });
            return;
          }
          try {
            const result = await serialSwitch(body.mode);
            if (result.ok) {
              rememberPrompt(result.data);
              refreshSkillCatalog();
              writeJson(res, 200, { ok: true, data: result.data });
            } else {
              writeJson(res, result.status || 500, { ok: false, code: result.code, message: result.message, output: result.output });
            }
          } catch (error) {
            writeJson(res, 500, { ok: false, code: "switch-failed", message: String((error && error.message) || error) });
          }
        },
      },
      {
        kind: "exact",
        path: `${ROUTE_PREFIX}/save`,
        handler: async (req, res) => {
          if (!guard(req, res, getConnection)) return;
          if (backend.kind !== "library") {
            writeJson(res, 400, {
              ok: false,
              code: "read-only",
              message: "当前是 hub 后端；请先创建 library 模式文件再编辑",
            });
            return;
          }
          const body = await readJsonBody(req);
          if (!body || typeof body !== "object" || !body.modes || typeof body.modes !== "object") {
            writeJson(res, 400, { ok: false, code: "bad-request", message: "请求体需要 { modes: object }" });
            return;
          }
          try {
            const state = await serialSave(body.modes);
            rememberPrompt(state);
            refreshSkillCatalog();
            writeJson(res, 200, { ok: true, data: state });
          } catch (error) {
            writeJson(res, 400, { ok: false, code: "save-failed", message: String((error && error.message) || error) });
          }
        },
      },
      {
        kind: "exact",
        path: `${ROUTE_PREFIX}/setup`,
        handler: async (req, res) => {
          if (!guard(req, res, getConnection)) return;
          if (backend.kind !== "library") {
            writeJson(res, 400, {
              ok: false,
              code: "read-only",
              message: "当前是 hub 后端；首次设置只适用于 library 后端",
            });
            return;
          }
          const body = await readJsonBody(req);
          if (!body || typeof body !== "object" || typeof body.library !== "string" || typeof body.target !== "string") {
            writeJson(res, 400, {
              ok: false,
              code: "bad-request",
              message: "请求体需要 { library: string, target: string, template?: string }",
            });
            return;
          }
          try {
            const task = queue.then(() => setupLibrary(backend.config, body));
            queue = task.catch(() => {});
            const state = await task;
            rememberPrompt(state);
            refreshSkillCatalog();
            broadcast();
            writeJson(res, 200, { ok: true, data: state });
          } catch (error) {
            const already = Boolean(error && error.code === "already-configured");
            writeJson(res, already ? 409 : 400, {
              ok: false,
              code: already ? "already-configured" : "setup-failed",
              message: String((error && error.message) || error),
            });
          }
        },
      },
      {
        kind: "exact",
        path: `${ROUTE_PREFIX}/history`,
        handler: async (req, res) => {
          if (!guard(req, res, getConnection)) return;
          try {
            const history = await readHistory(historyFile);
            writeJson(res, 200, { ok: true, data: publicHistory(history) });
          } catch (error) {
            writeJson(res, 500, { ok: false, code: "history-failed", message: String((error && error.message) || error) });
          }
        },
      },
      {
        kind: "exact",
        path: `${ROUTE_PREFIX}/history/step`,
        handler: async (req, res) => {
          if (!guard(req, res, getConnection)) return;
          const body = await readJsonBody(req);
          if (!body || typeof body !== "object" || (body.direction !== "undo" && body.direction !== "redo")) {
            writeJson(res, 400, { ok: false, code: "bad-request", message: "请求体需要 { direction: \"undo\" | \"redo\" }" });
            return;
          }
          try {
            const data = await serialStep(body.direction);
            writeJson(res, 200, { ok: true, data });
          } catch (error) {
            writeJson(res, (error && error.status) || 400, {
              ok: false,
              code: (error && error.code) || "history-step-failed",
              message: String((error && error.message) || error),
            });
          }
        },
      },
      {
        kind: "exact",
        path: `${ROUTE_PREFIX}/prefs`,
        handler: async (req, res) => {
          if (!guard(req, res, getConnection)) return;
          const body = await readJsonBody(req);
          if (!body || typeof body !== "object") {
            writeJson(res, 400, { ok: false, code: "bad-request", message: "请求体需要一个对象" });
            return;
          }
          try {
            if (Object.prototype.hasOwnProperty.call(body, "undoSeconds")) {
              const undoSeconds = validUndoSeconds(body.undoSeconds);
              if (undoSeconds === null) {
                writeJson(res, 400, {
                  ok: false,
                  code: "bad-request",
                  message: `撤销时长需要是 ${UNDO_MIN_SECONDS}–${UNDO_MAX_SECONDS} 之间的整数秒`,
                });
                return;
              }
              await enqueue(async () => {
                await writeJsonFile(prefsFile, { version: 1, undoSeconds });
                broadcast();
              });
              writeJson(res, 200, { ok: true, data: { undoSeconds, min: UNDO_MIN_SECONDS, max: UNDO_MAX_SECONDS } });
              return;
            }
            const prefs = await readPrefs(prefsFile);
            writeJson(res, 200, { ok: true, data: { ...prefs, min: UNDO_MIN_SECONDS, max: UNDO_MAX_SECONDS } });
          } catch (error) {
            writeJson(res, 500, { ok: false, code: "prefs-failed", message: String((error && error.message) || error) });
          }
        },
      },
      {
        kind: "exact",
        path: `${ROUTE_PREFIX}/events`,
        handler: async (req, res) => {
          if (!guard(req, res, getConnection)) return;
          const body = await readJsonBody(req);
          if (!body || typeof body !== "object") {
            writeJson(res, 400, { ok: false, code: "bad-request", message: "请求体需要 { since?: number, timeoutMs?: number }" });
            return;
          }
          const since = typeof body.since === "number" && Number.isFinite(body.since) ? body.since : null;
          const requested =
            typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs) ? Math.round(body.timeoutMs) : 15000;
          const waitMs = Math.min(25000, Math.max(0, requested));
          // Long-poll: hold the request while the caller is caught up, wake on
          // the next mutation (or when the client goes away / the plugin unloads).
          if (since === revision && waitMs > 0) {
            await new Promise((resolve) => {
              let settled = false;
              let timer = null;
              const wake = () => {
                if (settled) return;
                settled = true;
                waiters.delete(wake);
                if (timer) clearTimeout(timer);
                resolve();
              };
              timer = setTimeout(wake, waitMs);
              if (typeof timer.unref === "function") timer.unref();
              waiters.add(wake);
              res.once("close", wake);
            });
          }
          writeJson(res, 200, { ok: true, data: { version: revision, changed: since === null || since !== revision } });
        },
      },
    ];

    sctx.effect(() => {
      for (const route of routes) {
        sctx.effect(() => sctx.get("webServer").register(route), `dsh-mode: ${route.path}`);
      }
    }, "dsh-mode: routes");
    sctx.effect(() => () => {
      for (const wake of [...waiters]) wake();
    }, "dsh-mode: events");
  });
}
