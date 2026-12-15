"use strict";

/**
 * Minimal renderer harness for the dock switcher. It loads the real client.js
 * into a react-test-renderer tree and replaces fetch with an in-memory host, so
 * nothing here touches DSH, the real modes.json or the real skill links.
 *
 * Needs the devDependencies (react, react-dom, react-test-renderer); run
 * `npm install` once in the plugin directory before `npm run test:ui`.
 */

const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

const repoRoot = path.resolve(__dirname, "..", "..");
const req = createRequire(path.join(repoRoot, "package.json"));

let React;
let TestRenderer;
try {
  React = req("react");
  TestRenderer = req("react-test-renderer");
} catch (error) {
  throw new Error(
    "UI 测试缺少依赖：请在插件目录运行 npm install（需要 react、react-dom、react-test-renderer）。原始错误：" + error.message,
  );
}
const { act } = TestRenderer;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const tick = (ms = 25) => new Promise((resolve) => setTimeout(resolve, ms));

const clone = (value) => JSON.parse(JSON.stringify(value));
const HISTORY_LIMIT = 10;

/** Same shape the host persists: only the authored fields, in the given order. */
function snapshotModes(modes) {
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

function publicHistory(ctx) {
  const summary = (entry) => ({ id: entry.id, kind: entry.kind, label: entry.label, time: entry.time });
  return { past: ctx.history.past.map(summary), future: ctx.history.future.map(summary), limit: HISTORY_LIMIT };
}

function textOf(node) {
  if (node == null) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node.children) return textOf(node.children);
  if (node.props && node.props.children !== undefined) return textOf(node.props.children);
  return "";
}

/**
 * Render the plugin component.
 * `onRequest(name, body, ctx)` may return:
 *   - undefined/null: answer { ok: true, data: ctx.state };
 *   - { data }: answer 200 with that data;
 *   - { status, body }: answer with that HTTP status (>= 400 means a failure).
 * Handlers can mutate `ctx.state` before returning to emulate the host.
 */
async function renderClient({ initialState, onRequest, confirm = () => true, width = 1200, height = 800 }) {
  const ctx = { state: initialState, calls: [], saved: [], history: { past: [], future: [] }, prefs: 10, version: 0, seq: 0 };
  globalThis.window = {
    __ModuleLoader__: { load(definition) { globalThis.__modeDefinition = definition; } },
    addEventListener() {},
    removeEventListener() {},
    innerWidth: width,
    innerHeight: height,
    confirm: (...args) => confirm(...args),
  };
  globalThis.document = {
    baseURI: "http://127.0.0.1:60376/",
    addEventListener() {},
    removeEventListener() {},
  };
  // Emulates the host's server-side history/preferences/event endpoints so the UI
  // tests exercise the same request flow as the real client.
  const record = (entry) => {
    ctx.history.past.push(entry);
    if (ctx.history.past.length > HISTORY_LIMIT) ctx.history.past.splice(0, ctx.history.past.length - HISTORY_LIMIT);
    ctx.history.future = [];
  };
  const stepHistory = async (direction) => {
    const from = direction === "undo" ? ctx.history.past : ctx.history.future;
    const to = direction === "undo" ? ctx.history.future : ctx.history.past;
    if (from.length === 0) {
      return { status: 400, body: { error: direction === "undo" ? "没有可撤销的操作" : "没有可重做的操作" } };
    }
    const entry = from[from.length - 1];
    try {
      if (entry.kind === "save") {
        // Replayed steps go through the same host route, so they also count as a call.
        ctx.calls.push("save");
        const handled = onRequest ? await onRequest("save", { modes: clone(direction === "undo" ? entry.before : entry.after) }, ctx) : null;
        if (handled && handled.status >= 400) return handled;
      } else {
        const mode = direction === "undo" ? entry.before : entry.after;
        ctx.calls.push("switch");
        const handled = onRequest ? await onRequest("switch", { mode }, ctx) : null;
        if (handled && handled.status >= 400) return handled;
      }
    } catch (error) {
      return { status: 400, body: { error: (error && error.message) || "history step failed" } };
    }
    from.pop();
    to.push(entry);
    ctx.version += 1;
    const { id, kind, label, time } = entry;
    return { data: { state: ctx.state, history: publicHistory(ctx), entry: { id, kind, label, time }, direction } };
  };
  const route = async (name, body) => {
    const prevState = ctx.state;
    const prevModes = JSON.stringify(snapshotModes(prevState && prevState.modes));
    const prevCurrent = (prevState && prevState.current) || null;
    let handled = onRequest ? await onRequest(name, body, ctx) : null;
    if (handled == null) {
      if (name === "history") handled = { data: publicHistory(ctx) };
      else if (name === "prefs") {
        if (typeof body.undoSeconds === "number") ctx.prefs = Math.min(120, Math.max(3, body.undoSeconds));
        handled = { data: { undoSeconds: ctx.prefs, min: 3, max: 120 } };
      } else if (name === "events") handled = { data: { version: ctx.version, changed: ctx.version !== body.since } };
      else if (name === "step" || name === "history/step") handled = await stepHistory(body.direction);
    }
    if (handled && typeof handled.status === "number" && handled.status >= 400) return handled;
    if (name === "save" || name === "switch") {
      // Test handlers usually mutate ctx.state in place; only real changes enter history.
      const nextModes = JSON.stringify(snapshotModes(ctx.state && ctx.state.modes));
      if (name === "save" && nextModes !== prevModes) {
        record({ id: `h${++ctx.seq}`, kind: "save", label: "保存模式", time: Date.now(), before: JSON.parse(prevModes), after: JSON.parse(nextModes) });
      }
      if (name === "switch" && ctx.state && ctx.state.current && ctx.state.current !== prevCurrent) {
        const next = (ctx.state.modes || []).find((entry) => entry.key === ctx.state.current);
        if (prevCurrent) record({ id: `h${++ctx.seq}`, kind: "switch", label: `切到「${(next && next.label) || ctx.state.current}」`, time: Date.now(), before: prevCurrent, after: ctx.state.current });
      }
      ctx.version += 1;
    }
    return handled;
  };
  globalThis.fetch = async (url, options) => {
    const name = String(url).split("/").pop();
    ctx.calls.push(name);
    const body = options && options.body ? JSON.parse(options.body) : {};
    const handled = await route(name, body);
    if (handled && typeof handled.status === "number" && handled.status >= 400) {
      return {
        ok: false,
        status: handled.status,
        json: async () => ({ ok: false, ...(handled.body || {}) }),
      };
    }
    const data = handled && Object.prototype.hasOwnProperty.call(handled, "data") ? handled.data : ctx.state;
    return { ok: true, status: 200, json: async () => ({ ok: true, data }) };
  };

  const code = fs.readFileSync(path.join(repoRoot, "client.js"), "utf8");
  new Function("window", "document", "fetch", "require", code)(
    globalThis.window, globalThis.document, globalThis.fetch, req,
  );
  const definition = globalThis.__modeDefinition;
  if (!definition) throw new Error("client.js 没有通过 __ModuleLoader__ 注册模块");
  let Component;
  const api = definition.factory(req);
  api.apply({
    slots: {
      inject: (_name, callback) => callback(),
      register: (_options, component) => { Component = component; },
    },
  });
  if (!Component) throw new Error("client.js 没有注册 dock 组件");

  let renderer;
  act(() => { renderer = TestRenderer.create(React.createElement(Component)); });
  await act(async () => { await tick(); });

  const root = () => renderer.root;
  const buttons = () => root().findAll((node) => node.type === "button");
  const byText = (label) => buttons().find((node) => textOf(node) === label);
  const byLabel = (label) => buttons().find((node) => node.props["aria-label"] === label);
  const rows = () => root().findAll((node) => typeof node.type === "string" && typeof node.props.onDrop === "function");
  const rowFor = (label) => {
    const list = rows();
    const found = list.find((node) => textOf(node).includes(label));
    if (!found) throw new Error("row not found: " + label + " in " + list.map(textOf).join(" | "));
    return found;
  };
  const handleFor = (label) => {
    const row = rowFor(label);
    const handle = row.findAll((node) => node.props && node.props.role === "img" && node.props.draggable === true)[0];
    if (!handle) throw new Error("drag handle not found in row " + label);
    return handle;
  };
  const dragEvent = () => ({ dataTransfer: { setData() {}, effectAllowed: "" }, preventDefault() {} });
  const overEvent = (clientY = 0) => ({
    preventDefault() {},
    dataTransfer: { dropEffect: "" },
    clientY,
    currentTarget: { getBoundingClientRect: () => ({ top: 0, height: 40 }) },
  });
  const dropEvent = () => ({ preventDefault() {} });
  const json = () => JSON.stringify(renderer.toJSON());
  const unmount = () => { act(() => renderer.unmount()); };

  return {
    ctx, renderer, root, buttons, byText, byLabel, rows, rowFor, handleFor,
    dragEvent, overEvent, dropEvent, json, tick, unmount,
  };
}

module.exports = { React, TestRenderer, act, tick, textOf, renderClient };
