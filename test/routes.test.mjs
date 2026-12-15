import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import path from "node:path";

import { apply } from "../index.js";

const ROUTES = "/api/dsh-mode/";

async function makeSkill(root, id) {
  const dir = path.join(root, id);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "SKILL.md"), `---\nname: ${id}\n---\n# ${id}\n`, "utf8");
  return dir;
}

async function makeFixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "dsh-mode-routes-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const library = path.join(root, "library");
  const target = path.join(root, "target");
  for (const id of ["a", "b", "c"]) await makeSkill(library, id);
  const modes = {
    alpha: { label: "模式甲", skills: ["a", "b"] },
    beta: { label: "模式乙", skills: ["b", "c"] },
    none: { label: "空模式", skills: [] },
  };
  const modesFile = path.join(root, "modes.json");
  const historyFile = path.join(root, "history.json");
  const prefsFile = path.join(root, "preferences.json");
  await writeFile(modesFile, JSON.stringify({ library, target, modes }, null, 2), "utf8");
  const config = { backend: "library", modesFile, historyFile, prefsFile };
  return { root, library, target, modesFile, historyFile, prefsFile, config };
}

/** Mount the plugin into a tiny in-memory host and capture its routes. */
function mount(config, workspaceDir = "") {
  const routes = new Map();
  const connection = { admit: () => ({ peer: "test" }) };
  const ctx = {
    inject(names, callback) {
      const first = names[0];
      if (first === "workingDirectory") {
        callback({
          get: () => ({ defaultDirectory: workspaceDir }),
          effect: (fn) => { fn(); return () => {}; },
        });
      } else if (first === "skills") {
        callback({
          effect: (fn) => { fn(); return () => {}; },
          get: () => ({ registerProvider: (fn) => fn({ invalidate() {} }) }),
        });
      } else if (first === "systemPrompt") {
        callback({
          effect: (fn) => { fn(); return () => {}; },
          get: () => ({ section: () => () => {} }),
        });
      } else if (first === "webServer") {
        const sctx = {
          effect: (fn) => { fn(); return () => {}; },
          get: (name) => (name === "connection" ? connection : { register: (route) => { routes.set(route.path, route); return () => {}; } }),
          inject: (innerNames, innerCallback) => {
            if (innerNames[0] === "connection.authentication") {
              innerCallback({
                effect: (fn) => { fn(); return () => {}; },
                get: () => connection,
              });
            }
          },
        };
        callback(sctx);
      }
    },
  };
  apply(ctx, config);
  return routes;
}

async function call(routes, name, body = {}) {
  const route = routes.get(ROUTES + name);
  assert.ok(route, `route ${name} should be registered`);
  const req = Readable.from([Buffer.from(JSON.stringify(body), "utf8")]);
  req.method = "POST";
  req.headers = { host: "127.0.0.1:52804", origin: "http://127.0.0.1:52804", "content-type": "application/json" };
  req.socket = { remoteAddress: "127.0.0.1" };
  let status = 0;
  let payload = "";
  const res = {
    writeHead(code) { status = code; },
    end(text) { payload = text; },
    once() {},
  };
  await route.handler(req, res);
  return { status, body: JSON.parse(payload || "{}") };
}

async function linkedSkills(target) {
  const entries = await readdir(target, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isSymbolicLink()).map((entry) => entry.name).sort();
}

test("switch history survives a fresh plugin instance and undo/redo restores links", async (t) => {
  const { config, target } = await makeFixture(t);
  const first = mount(config);
  const initial = await call(first, "list");
  assert.equal(initial.body.ok, true);
  const initialCurrent = initial.body.data.current;
  assert.equal(initialCurrent, "none");

  const switched = await call(first, "switch", { mode: "alpha" });
  assert.equal(switched.body.ok, true);
  assert.deepEqual(await linkedSkills(target), ["a", "b"]);

  const history = await call(first, "history");
  assert.equal(history.body.data.past.length, 1);
  assert.equal(history.body.data.past[0].kind, "switch");
  assert.equal(history.body.data.past[0].label, "切到「模式甲」");
  // Snapshots never leave the host.
  assert.equal("before" in history.body.data.past[0], false);
  assert.equal("after" in history.body.data.past[0], false);

  // A second instance reads the same history file: this is what another window
  // or a restarted DSH sees.
  const second = mount(config);
  const secondHistory = await call(second, "history");
  assert.equal(secondHistory.body.data.past.length, 1);

  const undone = await call(second, "history/step", { direction: "undo" });
  assert.equal(undone.body.ok, true);
  assert.equal(undone.body.data.state.current, initialCurrent);
  assert.equal(undone.body.data.entry.label, "切到「模式甲」");
  assert.equal(undone.body.data.history.past.length, 0);
  assert.equal(undone.body.data.history.future.length, 1);
  assert.deepEqual(await linkedSkills(target), []);

  // Undo is itself visible to the first instance, without a restart.
  const firstAfterUndo = await call(first, "list");
  assert.equal(firstAfterUndo.body.data.current, initialCurrent);
  const firstHistory = await call(first, "history");
  assert.equal(firstHistory.body.data.past.length, 0);
  assert.equal(firstHistory.body.data.future.length, 1);

  const redone = await call(first, "history/step", { direction: "redo" });
  assert.equal(redone.body.data.state.current, "alpha");
  assert.deepEqual(await linkedSkills(target), ["a", "b"]);
  assert.equal((await call(second, "list")).body.data.current, "alpha");

  const empty = await call(second, "history/step", { direction: "redo" });
  assert.equal(empty.status, 400);
  assert.equal(empty.body.code, "empty-history");
});

test("save history restores mode contents, not only the active selection", async (t) => {
  const { config, target } = await makeFixture(t);
  const routes = mount(config);
  await call(routes, "switch", { mode: "alpha" });
  const original = JSON.parse(await readFile(path.join(path.dirname(config.modesFile), "modes.json"), "utf8"));

  const before = { ...original, modes: { ...original.modes } };
  const after = {
    ...original,
    modes: {
      alpha: { label: "模式甲", skills: ["a", "b"] },
      beta: { label: "模式乙改名", skills: ["a", "c"] },
      none: { label: "空模式", skills: [] },
      gamma: { label: "新成员", skills: ["c"], prompt: "新提示" },
    },
  };
  const saved = await call(routes, "save", { modes: after.modes });
  assert.equal(saved.body.ok, true);
  let history = (await call(routes, "history")).body.data;
  assert.equal(history.past.length, 2);
  assert.equal(history.past[1].kind, "save");
  assert.equal(history.past[1].label, "保存：新增 1 个、修改 1 个");
  assert.equal("after" in history.past[1], false);
  assert.deepEqual(await linkedSkills(target), ["a", "b"]);

  const undone = await call(routes, "history/step", { direction: "undo" });
  assert.equal(undone.body.ok, true);
  assert.deepEqual(undone.body.data.state.modes.map((mode) => mode.key), ["alpha", "beta", "none"]);
  const onDisk = JSON.parse(await readFile(config.modesFile, "utf8"));
  assert.deepEqual(onDisk.modes, before.modes);
  history = undone.body.data.history;
  assert.equal(history.past.length, 1);
  assert.equal(history.future.length, 1);

  const redone = await call(routes, "history/step", { direction: "redo" });
  assert.deepEqual(redone.body.data.state.modes.map((mode) => mode.key), ["alpha", "beta", "none", "gamma"]);
  const afterDisk = JSON.parse(await readFile(config.modesFile, "utf8"));
  assert.deepEqual(afterDisk.modes, after.modes);
  assert.equal(afterDisk.modes.gamma.prompt, "新提示");
});

test("history keeps the last ten steps, a new change drops the redo stack", async (t) => {
  const { config } = await makeFixture(t);
  const routes = mount(config);
  for (let i = 0; i < 12; i += 1) {
    const target = i % 2 === 0 ? "alpha" : "beta";
    const result = await call(routes, "switch", { mode: target });
    assert.equal(result.body.ok, true);
  }
  let history = (await call(routes, "history")).body.data;
  assert.equal(history.past.length, 10);
  assert.equal(history.limit, 10);
  // Switching to the mode that is already active changes nothing.
  const current = history.past[history.past.length - 1].after === "alpha" ? "alpha" : "beta";
  const same = await call(routes, "switch", { mode: current });
  assert.equal(same.body.ok, true);
  assert.equal((await call(routes, "history")).body.data.past.length, 10);

  await call(routes, "history/step", { direction: "undo" });
  history = (await call(routes, "history")).body.data;
  assert.equal(history.past.length, 9);
  assert.equal(history.future.length, 1);
  await call(routes, "switch", { mode: "none" });
  history = (await call(routes, "history")).body.data;
  assert.equal(history.future.length, 0);
  assert.equal(history.past.length, 10);
});

test("preferences are validated, persisted and readable from a new instance", async (t) => {
  const { config, prefsFile } = await makeFixture(t);
  const routes = mount(config);
  const defaults = await call(routes, "prefs");
  assert.deepEqual(defaults.body.data, { undoSeconds: 10, min: 3, max: 120 });

  for (const bad of [2, 121, 1.5, "abc", null, true]) {
    const rejected = await call(routes, "prefs", { undoSeconds: bad });
    assert.equal(rejected.status, 400, `undoSeconds=${JSON.stringify(bad)} should be rejected`);
    assert.equal(rejected.body.code, "bad-request");
  }
  assert.equal((await call(routes, "prefs")).body.data.undoSeconds, 10);

  const saved = await call(routes, "prefs", { undoSeconds: "25" });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.data, { undoSeconds: 25, min: 3, max: 120 });
  assert.deepEqual(JSON.parse(await readFile(prefsFile, "utf8")), { version: 1, undoSeconds: 25 });
  assert.equal((await call(routes, "prefs")).body.data.undoSeconds, 25);

  const fresh = mount(config);
  assert.equal((await call(fresh, "prefs")).body.data.undoSeconds, 25);

  // Changes also wake event listeners and survive corrupt files.
  await writeFile(prefsFile, "{not json", "utf8");
  assert.equal((await call(fresh, "prefs")).body.data.undoSeconds, 10);
});

test("events long-poll wakes on a change from this or another instance", async (t) => {
  const { config } = await makeFixture(t);
  const first = mount(config);
  const second = mount(config);
  const initial = await call(first, "events", { since: null, timeoutMs: 0 });
  assert.equal(initial.status, 200);
  assert.equal(initial.body.data.changed, true);
  const version = initial.body.data.version;

  const caughtUp = await call(first, "events", { since: version, timeoutMs: 40 });
  assert.equal(caughtUp.body.data.changed, false);
  assert.equal(caughtUp.body.data.version, version);

  const started = Date.now();
  // Two windows are two long-poll requests on the same host instance.
  const pending = call(first, "events", { since: version, timeoutMs: 3000 });
  await new Promise((resolve) => setTimeout(resolve, 30));
  await call(first, "switch", { mode: "alpha" });
  const woken = await pending;
  assert.equal(woken.body.data.changed, true);
  assert.ok(woken.body.data.version > version, "version should advance after a switch");
  assert.ok(Date.now() - started < 2500, "long-poll should wake before its timeout");

  // Preference changes are changes too.
  const beforePrefs = woken.body.data.version;
  const pendingPrefs = call(first, "events", { since: beforePrefs, timeoutMs: 3000 });
  await new Promise((resolve) => setTimeout(resolve, 30));
  await call(first, "prefs", { undoSeconds: 30 });
  const wokenPrefs = await pendingPrefs;
  assert.equal(wokenPrefs.body.data.changed, true);
  assert.ok(wokenPrefs.body.data.version > beforePrefs);
});

test("first-run setup uses the workspace default target and recommends a discovered library", async (t) => {
  const { root, library, target, config } = await makeFixture(t);
  const { rm: remove } = await import("node:fs/promises");
  // Simulate a brand-new workspace: no modes file yet, empty target.
  await remove(config.modesFile);
  const workspace = path.join(root, "fresh-workspace");
  const freshConfig = { ...config, library };
  const routes = mount(freshConfig, workspace);

  const state = (await call(routes, "list")).body.data;
  assert.equal(state.needsSetup, true);
  const targetDir = path.join(workspace, ".dsh", "skills");
  assert.equal(state.setup.target, targetDir);
  assert.equal(state.setup.defaultLibrary, library);
  assert.equal(state.library, library);
  assert.equal(state.targetSource, "workspace");
  assert.deepEqual(state.setup.recommended, { library, target: targetDir, template: "categories" });

  // The explicit override accepted by the setup form works end to end.
  const created = await call(routes, "setup", { library, target: targetDir, template: "categories" });
  assert.equal(created.body.ok, true, JSON.stringify(created.body));
  assert.ok(created.body.data.modes.length > 0);
  // Setup only writes the config; it does not touch the target on its own.
  assert.deepEqual(await linkedSkills(targetDir), []);
  const after = (await call(routes, "list")).body.data;
  assert.ok(!after.needsSetup);
  assert.deepEqual(after.modes.map((mode) => mode.key), created.body.data.modes.map((mode) => mode.key));

  // The generated "all" mode can be applied right away.
  const all = await call(routes, "switch", { mode: "all" });
  assert.equal(all.body.ok, true, JSON.stringify(all.body));
  assert.equal(all.body.data.current, "all");
  assert.deepEqual(await linkedSkills(targetDir), ["a", "b", "c"]);

  // Leave no junctions behind for the temp-dir cleanup on Windows.
  const cleared = await call(routes, "switch", { mode: "empty" });
  assert.equal(cleared.body.ok, true, JSON.stringify(cleared.body));
  assert.deepEqual(await linkedSkills(targetDir), []);
});
