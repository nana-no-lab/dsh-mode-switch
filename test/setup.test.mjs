import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, stat, rm, symlink, realpath } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { librarySetupState, setupLibrary, loadLibraryState } from "../index.js";

async function makeSkill(root, relative) {
  const dir = path.join(root, relative);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "SKILL.md"), `---\nname: ${path.basename(dir)}\n---\n`, "utf8");
  return dir;
}

async function makeFixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "dsh-mode-setup-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const library = path.join(root, "library");
  const target = path.join(root, "workspace", ".dsh", "skills");
  await makeSkill(library, path.join("writing", "writing"));
  await makeSkill(library, path.join("coding", "a"));
  await makeSkill(library, path.join("coding", "b"));
  const modesFile = path.join(root, "config", "modes.json");
  return { root, library, target, modesFile };
}

test("setup state discovers an explicit library and never proposes the target", async (t) => {
  const { library, target, modesFile } = await makeFixture(t);
  const state = await librarySetupState({ modesFile, library, target });
  assert.equal(state.needsSetup, true);
  assert.equal(state.editable, true);
  assert.equal(state.target, target);
  assert.equal(state.setup.defaultLibrary, library);
  assert.deepEqual(state.setup.templates, ["categories", "all-empty", "all-only"]);
  const found = state.setup.candidates.find((entry) => path.resolve(entry.library) === path.resolve(library));
  assert.ok(found, "explicit library should be listed");
  assert.equal(found.count, 3);
  assert.deepEqual(found.categories.slice().sort(), ["coding", "writing"]);
  for (const candidate of state.setup.candidates) {
    const relative = path.relative(candidate.library, target);
    assert.ok(relative === "" || relative.startsWith("..") || path.isAbsolute(relative), "target must not be inside a candidate");
    const reverse = path.relative(target, candidate.library);
    assert.ok(reverse === "" || reverse.startsWith("..") || path.isAbsolute(reverse), "a candidate must not be inside the target");
  }
  assert.equal(existsSync(modesFile), false);
});

test("setup creates category modes and applies the safety rules", async (t) => {
  const { root, library, target, modesFile } = await makeFixture(t);
  await assert.rejects(
    setupLibrary({ modesFile }, { library, target: library }),
    /不能等于或位于 library 内部/,
  );
  await assert.rejects(
    setupLibrary({ modesFile }, { library, target: path.join(library, "nested") }),
    /不能等于或位于 library 内部/,
  );
  const emptyLib = path.join(root, "empty-library");
  await mkdir(emptyLib, { recursive: true });
  await assert.rejects(setupLibrary({ modesFile }, { library: emptyLib, target }), /没有找到包含 SKILL\.md 的技能/);
  await assert.rejects(setupLibrary({ modesFile }, { library: path.join(root, "missing"), target }), /不存在/);
  assert.equal(existsSync(modesFile), false, "failed setup must not create a config");

  const state = await setupLibrary({ modesFile }, { library, target, template: "categories" });
  assert.equal(state.needsSetup, undefined);
  assert.equal(state.total, 3);
  assert.equal(state.modes.map((mode) => mode.key).join(","), "all,coding,writing,empty");
  assert.equal(state.modes[0].all, true);
  assert.deepEqual(state.modes[1].skills.slice().sort(), ["a", "b"]);
  assert.deepEqual(state.modes[2].skills, ["writing"]);
  assert.deepEqual(state.modes[3].skills, []);
  assert.equal(existsSync(target), false, "setup only writes the config file");
  const nestedRoot = await mkdtemp(path.join(tmpdir(), "dsh-mode-setup-nested-"));
  t.after(() => rm(nestedRoot, { recursive: true, force: true }));
  const nestedTarget = path.join(nestedRoot, "target");
  const nestedLibrary = await makeSkill(nestedTarget, path.join("lib", "inside"));
  await assert.rejects(
    setupLibrary({ modesFile: path.join(nestedRoot, "modes.json") }, { library: nestedLibrary, target: nestedTarget }),
    /技能库不能位于 target 内部/,
  );
  const persisted = JSON.parse(await readFile(modesFile, "utf8"));
  assert.equal(persisted.version, 2);
  assert.equal(persisted.library, library);
  assert.equal(persisted.target, target);
  const before = await readFile(modesFile, "utf8");
  await assert.rejects(setupLibrary({ modesFile }, { library, target }), /模式配置已存在/);
  assert.equal(await readFile(modesFile, "utf8"), before, "existing config must not be overwritten");
  const again = await loadLibraryState({ modesFile });
  assert.equal(again.modes.length, 4);
});

test("setup templates limit the generated modes", async (t) => {
  const { library, target, modesFile } = await makeFixture(t);
  const allEmpty = await setupLibrary({ modesFile }, { library, target, template: "all-empty" });
  assert.equal(allEmpty.modes.map((mode) => mode.key).join(","), "all,empty");
  await rm(modesFile);
  const allOnly = await setupLibrary({ modesFile }, { library, target, template: "all-only" });
  assert.equal(allOnly.modes.map((mode) => mode.key).join(","), "all");
  await rm(modesFile);
  const fallback = await setupLibrary({ modesFile }, { library, target, template: "unknown" });
  assert.equal(fallback.modes.map((mode) => mode.key).join(","), "all,coding,writing,empty");
  assert.ok(await stat(modesFile));
});

test("setup target defaults to the given workspace unless a target is pinned", async (t) => {
  const { root, library, target, modesFile } = await makeFixture(t);
  const workspace = path.join(root, "my-workspace");
  const unpinned = await librarySetupState({ modesFile, library }, workspace);
  assert.equal(unpinned.needsSetup, true);
  assert.equal(unpinned.targetSource, "workspace");
  assert.equal(unpinned.target, path.resolve(workspace, ".dsh", "skills"));
  assert.equal(unpinned.setup.target, unpinned.target);

  const pinned = await librarySetupState({ modesFile, library, target }, workspace);
  assert.equal(pinned.targetSource, "config");
  assert.equal(pinned.target, target);

  const fallback = await librarySetupState({ modesFile, library });
  assert.equal(fallback.targetSource, "cwd");
  assert.equal(fallback.target, path.resolve(process.cwd(), ".dsh", "skills"));
});

test("setup follows links in a candidate and offers the real library, not the alias", async (t) => {
  const { root, library, target } = await makeFixture(t);
  const modesFile = path.join(root, "setup-links", "modes.json");
  const alias = path.join(root, "alias-skills");
  await mkdir(alias, { recursive: true });
  const kind = process.platform === "win32" ? "junction" : "dir";
  for (const relative of [path.join("writing", "writing"), path.join("coding", "a"), path.join("coding", "b")]) {
    const name = path.basename(relative);
    await symlink(path.join(library, relative), path.join(alias, name), kind);
  }
  const state = await librarySetupState({ modesFile, target, library: alias });
  assert.equal(state.needsSetup, true);
  const realLibrary = await realpath(library);
  const realAlias = await realpath(alias);
  const listed = state.setup.candidates.map((entry) => entry.library);
  const realListed = await Promise.all(listed.map((dir) => realpath(dir)));
  assert.ok(realListed.includes(realLibrary), "real library should be offered");
  assert.ok(!realListed.includes(realAlias), "the alias link farm must not be offered as the library");
  assert.equal(await realpath(state.setup.defaultLibrary), realLibrary);
  assert.equal(state.setup.candidates.find((entry) => entry.derived).count, 3);
});
