import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, symlink, realpath, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { loadLibraryState, switchLibraryMode, saveLibraryModes, previewLibraryMode } from "../index.js";

const WRITE_MODES = (modes) => JSON.stringify({ version: 2, modes }, null, 2) + "\n";

async function makeSkill(root, id) {
  const dir = path.join(root, id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "SKILL.md"), `---\nname: ${id}\n---\n# ${id}\n`, "utf8");
  return dir;
}

async function makeFixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "dsh-mode-switch-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const library = path.join(root, "library");
  const target = path.join(root, "target");
  await makeSkill(library, "writing");
  await makeSkill(library, "a");
  await makeSkill(library, "b");
  const modes = {
    all: { label: "全部", all: true },
    writing: { label: "写作", skills: ["writing"] },
    coding: { label: "开发", skills: ["a", "b"] },
    empty: { label: "清空", skills: [] },
    ghost: { label: "含未知技能", skills: ["writing", "missing"] },
  };
  const modesFile = path.join(root, "modes.json");
  await writeFile(modesFile, JSON.stringify({ library, target, modes }, null, 2), "utf8");
  const config = { modesFile };
  return { root, library, target, modesFile, config, modes };
}

test("initial state treats an empty target as the empty mode", async (t) => {
  const { config } = await makeFixture(t);
  const state = await loadLibraryState(config);
  assert.equal(state.backend, "library");
  assert.equal(state.editable, true);
  assert.equal(state.total, 3);
  assert.equal(state.selected, 0);
  assert.equal(state.current, "empty");
  assert.deepEqual(state.modes.map((mode) => mode.key), ["all", "writing", "coding", "empty", "ghost"]);
  assert.deepEqual(state.modes.find((mode) => mode.key === "ghost").unknown, ["missing"]);
  assert.equal(state.modes.find((mode) => mode.key === "all").count, 3);
  // Counts describe the declared set, not availability.
  assert.equal(state.modes.find((mode) => mode.key === "coding").count, 2);
});

test("switching applies and removes only managed links", async (t) => {
  const { config, target, library } = await makeFixture(t);

  const writing = await switchLibraryMode(config, "writing");
  assert.equal(writing.ok, true);
  assert.equal(writing.data.reached, true);
  assert.equal(writing.data.current, "writing");
  assert.equal(writing.data.warnings.length, 0);
  const writingLink = path.join(target, "writing");
  assert.equal(await realpath(writingLink), await realpath(path.join(library, "writing")));
  assert.match(await readFile(path.join(writingLink, "SKILL.md"), "utf8"), /name: writing/);

  const again = await switchLibraryMode(config, "writing");
  assert.equal(again.data.reached, true);
  assert.equal(again.data.warnings.length, 0);

  const all = await switchLibraryMode(config, "all");
  assert.equal(all.data.reached, true);
  assert.equal(all.data.current, "all");
  assert.equal(all.data.selected, 3);
  for (const skill of ["writing", "a", "b"]) {
    assert.equal((await loadLibraryState(config)).modes.find((mode) => mode.key === "all").active, true);
    assert.ok(await stat(path.join(target, skill)));
  }

  const coding = await switchLibraryMode(config, "coding");
  assert.equal(coding.data.reached, true);
  await assert.rejects(stat(path.join(target, "writing")));
  assert.ok(await stat(path.join(target, "a")));
  assert.ok(await stat(path.join(target, "b")));
});

test("unmanaged directories and links outside the library are left untouched", async (t) => {
  const { config, target, root, library } = await makeFixture(t);
  await mkdir(target, { recursive: true });
  const foreignDir = path.join(target, "foreign");
  await makeSkill(target, "foreign");
  const external = await makeSkill(path.join(root, "external"), "a");
  const rogueLink = path.join(target, "a");
  await symlink(external, rogueLink, process.platform === "win32" ? "junction" : "dir");

  // Switching to a mode that wants "a" must not replace a link pointing outside.
  const first = await switchLibraryMode(config, "coding");
  assert.equal(first.ok, true);
  assert.ok(first.data.warnings.some((line) => line.includes("a:") && line.includes("保持原样")));
  assert.equal(await realpath(rogueLink), await realpath(external));

  // Switching to a mode that drops "a" must not remove a foreign link either.
  const second = await switchLibraryMode(config, "writing");
  assert.equal(second.ok, true);
  assert.ok(second.data.warnings.some((line) => line.includes("a:") && line.includes("保持原样")));
  assert.equal(await realpath(rogueLink), await realpath(external));
  assert.ok(await stat(foreignDir));
  assert.equal(await realpath(path.join(library, "writing")), await realpath(path.join(target, "writing")));
});

test("target cannot be the library or inside it", async (t) => {
  const { root, library, modesFile } = await makeFixture(t);
  const bad = path.join(library, "inside-target");
  await writeFile(modesFile, JSON.stringify({ library, target: bad, modes: { all: { label: "全部", all: true } } }), "utf8");
  await assert.rejects(loadLibraryState({ modesFile }), /target/);
  await assert.rejects(loadLibraryState({ modesFile: path.join(root, "missing.json") }), /模式配置不存在/);
});

test("saving keeps the caller's mode order and re-applies the current mode", async (t) => {
  const { config, modesFile, modes } = await makeFixture(t);
  await switchLibraryMode(config, "writing");

  const reordered = {
    writing: modes.writing,
    coding: modes.coding,
    all: modes.all,
    empty: modes.empty,
    ghost: modes.ghost,
  };
  const saved = await saveLibraryModes(config, reordered);
  assert.equal(saved.current, "writing");
  const persisted = JSON.parse(await readFile(modesFile, "utf8"));
  assert.deepEqual(Object.keys(persisted.modes), ["writing", "coding", "all", "empty", "ghost"]);
  assert.equal(persisted.version, 2);
  assert.deepEqual(saved.modes.map((mode) => mode.key), ["writing", "coding", "all", "empty", "ghost"]);
});

test("saving rejects invalid mode payloads", async (t) => {
  const { config } = await makeFixture(t);
  await assert.rejects(saveLibraryModes(config, {}), /至少保留一个模式/);
  await assert.rejects(saveLibraryModes(config, { "bad/key": { label: "坏", skills: [] } }), /key/);
  await assert.rejects(saveLibraryModes(config, { ok: { label: "", skills: [] } }), /名称/);
});

test("preview reports planned links, blocked entries and leaves the target untouched", async (t) => {
  const { config, modesFile, target, root } = await makeFixture(t);
  await mkdir(target, { recursive: true });
  const external = await makeSkill(path.join(root, "external"), "a");
  const rogueLink = path.join(target, "a");
  await symlink(external, rogueLink, process.platform === "win32" ? "junction" : "dir");
  const modesBefore = await readFile(modesFile, "utf8");

  // Preview lists what would really be linked: "b" only, because "a" is blocked.
  const first = await previewLibraryMode(config, "coding");
  assert.equal(first.ok, true);
  assert.deepEqual(first.data.add, ["b"]);
  assert.deepEqual(first.data.remove, []);
  assert.equal(first.data.blocked.length, 1);
  assert.match(first.data.blocked[0], /^a: .*保持原样/);
  assert.equal(await readFile(modesFile, "utf8"), modesBefore);
  assert.equal(await realpath(rogueLink), await realpath(external));
  await assert.rejects(stat(path.join(target, "b")));

  // Apply, then preview a different mode: managed "b" would be removed, the
  // foreign "a" link would be reported and left alone, "writing" would be added.
  await switchLibraryMode(config, "coding");
  const applied = await loadLibraryState(config);
  assert.equal(applied.current, "coding");
  const second = await previewLibraryMode(config, "writing");
  assert.equal(second.ok, true);
  assert.deepEqual(second.data.add, ["writing"]);
  assert.deepEqual(second.data.remove, ["b"]);
  assert.ok(second.data.blocked.some((line) => /^a: .*保持原样/.test(line)));
  assert.equal(await realpath(rogueLink), await realpath(external));
  assert.ok(await stat(path.join(target, "b")), "preview must not remove b");
  await assert.rejects(stat(path.join(target, "writing")));
  assert.equal((await loadLibraryState(config)).current, "coding");

  // Unknown modes are rejected without side effects.
  const bad = await previewLibraryMode(config, "no-such-mode");
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 400);
});
