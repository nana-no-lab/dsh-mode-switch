"use strict";

// UI regression: new mode, discard guard, save, save-undo.
const { act, tick, textOf, renderClient } = require("./harness.cjs");

(async () => {
  const initialState = {
    backend: "library",
    editable: true,
    current: "轻聊",
    selected: 2,
    total: 80,
    modes: [
      { key: "轻聊", label: "轻聊", count: 2, selectedCount: 2, missing: [], active: true, all: false, skills: ["a", "b"], agentsSkills: null, prompt: "", agentsCount: null },
      { key: "atb", label: "声学工具箱", count: 13, selectedCount: 2, missing: ["c"], active: false, all: false, skills: ["a", "c"], agentsSkills: null, prompt: "atb 提示", agentsCount: null },
    ],
    catalog: [{ category: "meta", skills: ["a", "b", "c"] }],
    extra: { enabled: true, dir: "C:/Users/x/.agents/skills", libraries: ["C:/Users/x/.bailian/skills"], selected: 1, skills: [{ id: "bailian-cli", category: "ai", linked: true }, { id: "other", category: "ai", linked: false }] },
  };
  let answer = true;
  const saved = [];
  const ui = await renderClient({
    initialState,
    confirm: () => answer,
    onRequest: async (name, body, ctx) => {
      if (name === "save") {
        saved.push(body);
        const next = { ...ctx.state, modes: ctx.state.modes.concat({ key: "新", label: "新技能模式", count: 0, selectedCount: 0, missing: [], active: false, all: false, skills: [], agentsSkills: null, prompt: "", agentsCount: null }) };
        ctx.state = next;
        return undefined;
      }
      if (name === "switch") return undefined;
      if (name === "preview") return { data: { mode: body.mode, label: body.mode, add: [], remove: [], unchanged: [], extraAdd: [], extraRemove: [], extraUnchanged: [], blocked: [], warnings: [] } };
      return undefined;
    },
  });
  const { ctx, buttons, byText, json } = ui;

  if (!json().includes("模式 · 轻聊")) throw new Error("pill missing: " + json());
  act(() => buttons()[0].props.onClick());
  if (!json().includes("技能模式 · 2/80")) throw new Error("panel missing: " + json());
  const newButton = buttons().find((node) => node.props.children === "＋ 新建");
  if (!newButton) throw new Error("new button missing: " + json());
  act(() => newButton.props.onClick());
  if (!json().includes("编辑模式")) throw new Error("editor missing: " + json());
  const checks = ui.root().findAll((node) => node.type === "input" && node.props.type === "checkbox");
  if (!checks.length) throw new Error("no skill checkboxes");
  act(() => checks[0].props.onChange());
  if (!json().includes("未保存")) throw new Error("dirty badge missing: " + json());
  answer = false;
  act(() => byText("返回").props.onClick());
  if (!json().includes("编辑模式")) throw new Error("discard guard failed: " + json());
  answer = true;
  act(() => byText("返回").props.onClick());
  if (json().includes("编辑模式")) throw new Error("back did not leave editor");
  if (!json().includes("技能模式 · 2/80")) throw new Error("switch list missing after back");
  act(() => buttons().find((node) => node.props.children === "＋ 新建").props.onClick());
  const checksAgain = ui.root().findAll((node) => node.type === "input" && node.props.type === "checkbox");
  act(() => checksAgain[0].props.onChange());
  const saveButton = byText("保存修改");
  if (!saveButton) throw new Error("save button missing");
  if (saveButton.props.disabled) throw new Error("save should be enabled after editing");
  act(() => saveButton.props.onClick());
  await act(async () => { await tick(20); });
  if (saved.length !== 1) throw new Error("save not called");
  const modeKeys = Object.keys(saved[0].modes);
  const added = modeKeys.find((key) => key.startsWith("mode-"));
  if (!added) throw new Error("new mode missing from payload: " + JSON.stringify(saved[0].modes));
  if (!saved[0].modes[added].skills.length) throw new Error("selected skill not submitted");
  if (!saved[0].modes["轻聊"].skills.includes("a")) throw new Error("existing mode changed");
  const undoButton = byText("撤销");
  if (!undoButton) throw new Error("undo affordance missing");
  act(() => undoButton.props.onClick());
  await act(async () => { await tick(20); });
  if (saved.length !== 2) throw new Error("undo did not save: " + saved.length);
  if (Object.keys(saved[1].modes).some((key) => key.startsWith("mode-"))) throw new Error("undo payload still contains added mode");
  if (ctx.calls.includes("switch")) throw new Error("saving/undoing modes must not switch the active mode: " + ctx.calls.join(","));
  ui.unmount();
  console.log(JSON.stringify({ calls: ctx.calls, added, newSkills: saved[0].modes[added].skills, modeCount: modeKeys.length, undoRestored: true }, null, 2));
})().catch((error) => { console.error(error); process.exit(1); });
