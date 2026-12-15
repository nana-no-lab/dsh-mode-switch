"use strict";

// UI regression: switch undo, duplicate mode, keyboard reorder, switch preflight.
const { act, tick, textOf, renderClient } = require("./harness.cjs");

(async () => {
  const mk = (key) => ({ key, label: key, count: 1, selectedCount: 0, missing: [], active: key === "轻聊", all: false, skills: ["a"], agentsSkills: null, prompt: "", agentsCount: null });
  const initialState = {
    backend: "library", editable: true, current: "轻聊", selected: 1, total: 2,
    modes: [mk("论文"), mk("日常"), mk("轻聊")],
    catalog: [{ category: "meta", skills: ["a", "b"] }],
    extra: { enabled: false, dir: "C:/Users/x/.agents/skills", libraries: [], selected: 0, skills: [] },
  };
  let blockedPreview = null; // non-null emulates a host preview that reports blocked entries
  const saved = [];
  const ui = await renderClient({
    initialState,
    onRequest: async (name, body, ctx) => {
      if (name === "preview") {
        return {
          data: {
            mode: body.mode, label: body.mode, add: blockedPreview ? ["b"] : [], remove: [],
            unchanged: [], extraAdd: [], extraRemove: [], extraUnchanged: [],
            blocked: blockedPreview || [], warnings: [],
          },
        };
      }
      if (name === "switch") {
        ctx.state = { ...ctx.state, current: body.mode, modes: ctx.state.modes.map((entry) => ({ ...entry, active: entry.key === body.mode })) };
        return undefined;
      }
      if (name === "save") {
        saved.push(body);
        const old = new Map(ctx.state.modes.map((entry) => [entry.key, entry]));
        ctx.state = { ...ctx.state, modes: Object.keys(body.modes).map((key) => {
          const spec = body.modes[key];
          const previous = old.get(key);
          return { ...(previous || mk(key)), key, label: spec.label, skills: spec.skills, active: key === ctx.state.current, prompt: spec.prompt || "" };
        }) };
        return undefined;
      }
      return undefined;
    },
  });
  const { ctx, renderer, buttons, byText, byLabel } = ui;
  const rows = () => ui.rows();
  const rowNames = () => rows().map((row) => textOf(row).replace("⋮⋮", "").replace(/↑|↓/g, "").replace(/\d+$/, "").trim());

  // 1. Switch to 论文, then undo back to 轻聊 from the note.
  act(() => buttons()[0].props.onClick());
  act(() => buttons().find((node) => node.props.role === "menuitemradio" && textOf(node).includes("论文")).props.onClick());
  await act(async () => { await tick(); });
  if (ctx.state.current !== "论文") throw new Error("switch to 论文 failed");
  const undo = byText("撤销");
  if (!undo) throw new Error("switch undo missing in note");
  await act(async () => { undo.props.onClick(); await tick(); });
  if (ctx.state.current !== "轻聊") throw new Error("switch undo did not restore 轻聊: " + ctx.state.current);
  if (ctx.calls.filter((n) => n === "switch").length !== 2) throw new Error("expected two switch calls: " + ctx.calls.join(","));

  // 2. Switch/undo closed the panel; reopen it, edit 论文 and duplicate it.
  await act(async () => { byLabel("切换或编辑技能模式").props.onClick(); await tick(); });
  if (!byLabel("编辑 论文")) throw new Error("panel did not reopen after undo");
  act(() => byLabel("编辑 论文").props.onClick());
  if (!ui.json().includes("编辑模式")) throw new Error("editor did not open");
  const copyButton = byText("复制模式");
  if (!copyButton) throw new Error("copy button missing");
  act(() => copyButton.props.onClick());
  const namesAfterCopy = rowNames();
  if (namesAfterCopy.join(",") !== "论文,日常,轻聊,论文 副本") throw new Error("copy not visible in sidebar: " + namesAfterCopy.join(","));
  const saveCopy = byText("保存修改");
  if (!saveCopy || saveCopy.props.disabled) throw new Error("save should be enabled after copying");
  await act(async () => { saveCopy.props.onClick(); await tick(); });
  const copyKeys = Object.keys(saved[saved.length - 1].modes);
  const copyEntry = saved[saved.length - 1].modes[copyKeys[copyKeys.length - 1]];
  if (!copyEntry || copyEntry.label !== "论文 副本" || copyEntry.skills.join(",") !== "a") throw new Error("copy payload wrong: " + JSON.stringify(copyEntry));
  if (!ui.json().includes("编辑模式")) throw new Error("saving copy exited editor");

  // 3. Arrow reorder: selected copy moves up one slot, saves with the same order.
  const up = byLabel("上移 论文 副本");
  if (!up) throw new Error("up arrow missing for selected copy");
  const before = rowNames();
  act(() => up.props.onClick());
  const after = rowNames();
  if (after.join(",") !== "论文,日常,论文 副本,轻聊") throw new Error("up arrow order wrong: " + after.join(",") + " (was " + before.join(",") + ")");
  const saveMove = byText("保存修改");
  if (!saveMove || saveMove.props.disabled) throw new Error("save should be enabled after arrow reorder");
  await act(async () => { saveMove.props.onClick(); await tick(); });
  const movedKeys = Object.keys(saved[saved.length - 1].modes);
  if (movedKeys.slice(0, 4).join(",") !== "论文,日常," + copyKeys[copyKeys.length - 1] + ",轻聊") throw new Error("saved arrow order wrong: " + movedKeys.join(","));

  // 4. Switch preflight: blocked entries ask first; cancel keeps the current mode, confirm switches.
  act(() => byText("返回").props.onClick());
  if (ui.json().includes("编辑模式")) throw new Error("back did not leave the editor");
  blockedPreview = ["a: 已有同名目录或链接，保持原样"];
  const switchesBefore = ctx.calls.filter((n) => n === "switch").length;
  act(() => buttons().find((node) => node.props.role === "menuitemradio" && textOf(node).includes("日常")).props.onClick());
  await act(async () => { await tick(); });
  if (!ui.json().includes("切换前确认")) throw new Error("confirm box missing for blocked preview");
  if (!ui.json().includes("保持原样")) throw new Error("blocked reason missing in confirm box");
  if (ctx.state.current !== "轻聊") throw new Error("blocked preview switched without confirmation");
  if (ctx.calls.filter((n) => n === "switch").length !== switchesBefore) throw new Error("switch was called before confirmation");
  act(() => byText("取消").props.onClick());
  if (ui.json().includes("切换前确认")) throw new Error("cancel did not close the confirm box");
  if (ctx.state.current !== "轻聊") throw new Error("cancel changed the current mode");
  act(() => buttons().find((node) => node.props.role === "menuitemradio" && textOf(node).includes("日常")).props.onClick());
  await act(async () => { await tick(); });
  const confirmButton = byText("仍然切换");
  if (!confirmButton) throw new Error("confirm button missing");
  await act(async () => { confirmButton.props.onClick(); await tick(); });
  if (ctx.state.current !== "日常") throw new Error("confirm did not switch: " + ctx.state.current);
  if (ctx.calls.filter((n) => n === "preview").length < 3) throw new Error("preview was not called before each switch: " + ctx.calls.join(","));
  if (ctx.calls.filter((n) => n === "switch").length !== switchesBefore + 1) throw new Error("confirm should switch exactly once");

  ui.unmount();
  console.log(JSON.stringify({ calls: ctx.calls, switchUndo: true, copied: copyEntry.label, arrowOrder: after, savedOrders: saved.map((p) => Object.keys(p.modes)), blockedPreviewConfirmed: true }, null, 2));
})().catch((error) => { console.error(error); process.exit(1); });
