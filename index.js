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

async function applyExtraMode(extraState, spec) {
  const warnings = [];
  const output = [];
  if (!extraState.extra || !Array.isArray(spec.agentsSkills)) {
    return { warnings, output, changed: false };
  }
  const wanted = new Set(spec.agentsSkills);
  for (const skill of wanted) {
    if (!extraState.available.has(skill)) warnings.push(`用户级技能不存在：${skill}`);
  }
  for (const entry of extraState.present.values()) {
    if (!entry.managed || wanted.has(entry.name) || !extraState.available.has(entry.name)) continue;
    try {
      await removeLink(entry.linkPath);
      output.push(`- 用户级 ${entry.name}`);
    } catch (error) {
      warnings.push(`用户级 ${entry.name}：移除失败 ${String((error && error.message) || error)}`);
    }
  }
  for (const skill of wanted) {
    const available = extraState.available.get(skill);
    if (!available) continue;
    const existing = extraState.present.get(skill);
    if (existing) {
      if (!existing.managed) {
        warnings.push(`用户级 ${skill}：已有同名目录或外部链接，保持原样`);
        continue;
      }
      if (existing.target && pathKey(existing.target) === pathKey(available.source)) continue;
      warnings.push(`用户级 ${skill}：链接指向别处，保持原样`);
      continue;
    }
    try {
      await mkdir(extraState.extra.dir, { recursive: true });
      await createLink(available.source, path.join(extraState.extra.dir, skill));
      output.push(`+ 用户级 ${skill}`);
    } catch (error) {
      warnings.push(`用户级 ${skill}：创建失败 ${String((error && error.message) || error)}`);
    }
  }
  return { warnings, output, changed: true };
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

/** Apply one mode with Node-managed links; never touches unmanaged directories. */
export async function switchLibraryMode(config, mode) {
  if (typeof mode !== "string" || !/^[^\s/\\]{1,64}$/.test(mode)) {
    return { ok: false, status: 400, code: "invalid-mode", message: "模式名无效" };
  }
  const resolved = await readLibraryConfig(config);
  const before = await loadLibraryState(config);
  const spec = resolved.modes[mode];
  if (!spec) {
    return { ok: false, status: 400, code: "unknown-mode", message: `未知模式：${mode}` };
  }
  const { skills, duplicates } = await discoverSkills(resolved.libraryDir);
  const extraState = await discoverExtra(resolved.extra);
  const present = await readTargetNames(resolved.targetDir);
  const eligible = new Set(skills.keys());
  const declared = spec.all ? [...eligible] : (Array.isArray(spec.skills) ? spec.skills : []);
  const wanted = new Set(declared.filter((skill) => eligible.has(skill)));
  const warnings = duplicates.map(
    (entry) => `重复技能名 ${entry.name}：使用 ${entry.first}，忽略 ${entry.skipped}`,
  );
  for (const skill of declared) {
    if (!eligible.has(skill)) warnings.push(`技能不存在，已跳过：${skill}`);
  }

  const creations = [];
  const removals = [];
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
      if (resolvedLink !== null && normalize(resolvedLink) === normalize(resolvedSource)) continue;
      blocked.push(`${name}: 已有同名目录或链接，保持原样`);
      continue;
    }
    creations.push({ name, source: skills.get(name), dest: path.join(resolved.targetDir, name) });
  }

  if (creations.length > 0) await mkdir(resolved.targetDir, { recursive: true });
  const output = [];
  for (const item of removals) {
    try {
      await removeLink(item.dest);
      output.push(`- ${item.name}`);
    } catch (error) {
      blocked.push(`${item.name}: 移除失败 ${String((error && error.message) || error)}`);
    }
  }
  for (const item of creations) {
    try {
      await createLink(item.source, item.dest);
      output.push(`+ ${item.name}`);
    } catch (error) {
      blocked.push(`${item.name}: 创建失败 ${String((error && error.message) || error)}`);
    }
  }
  const extraResult = await applyExtraMode(extraState, spec);
  output.push(...extraResult.output);
  warnings.push(...extraResult.warnings);
  warnings.push(...blocked);
  const after = await loadLibraryState(config);
  return {
    ok: true,
    data: {
      ...after,
      output: output.join("\n"),
      warnings,
      reached: after.current === mode,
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

  const rememberPrompt = (state) => {
    const current = Array.isArray(state.modes) ? state.modes.find((entry) => entry.key === state.current) : undefined;
    promptText = current && typeof current.prompt === "string" ? current.prompt : "";
  };
  const load = async () => {
    const state = backend.kind === "hub" ? await loadState(backend.hub) : await loadLibraryState(backend.config);
    rememberPrompt(state);
    return state;
  };
  const change = (mode) =>
    backend.kind === "hub" ? switchMode(backend.hub, backend.python, mode) : switchLibraryMode(backend.config, mode);
  const save = (modes) => saveLibraryModes(backend.config, modes);

  const serialSwitch = (mode) => {
    const task = queue.then(() => change(mode));
    queue = task.catch(() => {});
    return task;
  };
  const serialSave = (modes) => {
    const task = queue.then(() => save(modes));
    queue = task.catch(() => {});
    return task;
  };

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
    ];

    sctx.effect(() => {
      for (const route of routes) {
        sctx.effect(() => sctx.get("webServer").register(route), `dsh-mode: ${route.path}`);
      }
    }, "dsh-mode: routes");
  });
}
