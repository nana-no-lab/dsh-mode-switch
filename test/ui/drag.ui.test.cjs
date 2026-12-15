"use strict";

// UI regression: dragging in the switch list and in the editor sidebar,
// creating a mode, sticky footer, label/count format.
const { act, tick, textOf, renderClient } = require("./harness.cjs");

(async () => {
  const initialState = {
    backend: "library",
    editable: true,
    current: "轻聊",
    selected: 2,
    total: 4,
    modes: [
      { key: "日常", label: "日常", count: 2, selectedCount: 0, missing: ["a", "b"], active: false, all: false, skills: ["a", "b"], agentsSkills: null, prompt: "", agentsCount: null },
      { key: "论文", label: "论文", count: 2, selectedCount: 0, missing: ["c", "d"], active: false, all: false, skills: ["c", "d"], agentsSkills: null, prompt: "", agentsCount: null },
      { key: "轻聊", label: "轻聊", count: 2, selectedCount: 2, missing: [], active: true, all: false, skills: ["a", "b"], agentsSkills: null, prompt: "", agentsCount: null },
    ],
    catalog: [{ category: "meta", skills: ["a", "b", "c", "d"] }],
    extra: { enabled: false, dir: "C:/Users/x/.agents/skills", libraries: [], selected: 0, skills: [] },
  };
  const savedPayloads = [];
  const ui = await renderClient({
    initialState,
    onRequest: async (name, body, ctx) => {
      if (name === "save") {
        savedPayloads.push(body);
        const previous = new Map(ctx.state.modes.map((entry) => [entry.key, entry]));
        const modes = Object.keys(body.modes).map((key) => {
          const spec = body.modes[key];
          const old = previous.get(key) || {};
          const skills = Array.isArray(spec.skills) ? spec.skills : [];
          return {
            key,
            label: spec.label,
            count: spec.all ? 4 : skills.length,
            selectedCount: skills.length,
            missing: [],
            active: key === ctx.state.current,
            all: Boolean(spec.all),
            skills,
            agentsSkills: Array.isArray(spec.agentsSkills) ? spec.agentsSkills : null,
            prompt: spec.prompt || "",
            agentsCount: null,
            ...(old.key === key && old.all ? { all: true } : {}),
          };
        });
        ctx.state = { ...ctx.state, modes, selected: (modes.find((entry) => entry.key === ctx.state.current) || { count: 0 }).count };
        return undefined;
      }
      if (name === "switch") {
        ctx.state = { ...ctx.state, current: body.mode, modes: ctx.state.modes.map((entry) => ({ ...entry, active: entry.key === body.mode })) };
        return undefined;
      }
      if (name === "preview") {
        return { data: { mode: body.mode, label: body.mode, add: [], remove: [], unchanged: [], extraAdd: [], extraRemove: [], extraUnchanged: [], blocked: [], warnings: [] } };
      }
      return undefined;
    },
  });
  const { ctx, renderer, root, buttons, byText, rows, rowFor, handleFor, dragEvent, overEvent, dropEvent } = ui;
  const rowOrder = () => rows().map((row) => {
    const text = textOf(row);
    return ["日常", "论文", "轻聊", "我的实验模式", "新技能模式"].find((label) => text.includes(label)) || text;
  });

  if (ui.json().includes("可用")) throw new Error("availability ratio must not be shown");
  act(() => buttons()[0].props.onClick());
  const initialJson = ui.json();
  if (!initialJson.includes("日常") || !initialJson.includes("个技能")) throw new Error("switch list labels missing");
  const handles = root().findAll((node) => node.props && node.props.role === "img" && node.props.draggable === true);
  if (handles.length !== 3) throw new Error("expected 3 drag handles in switch list, got " + handles.length);

  // 1. Reorder directly in the switch list: drag 论文 above 日常.
  act(() => handleFor("论文").props.onDragStart(dragEvent()));
  act(() => rowFor("日常").props.onDragOver(overEvent(0)));
  await act(async () => {
    rowFor("日常").props.onDrop(dropEvent());
    await tick();
  });
  if (!savedPayloads.length) throw new Error("switch-list reorder did not save");
  if (savedPayloads[0].modes && Object.keys(savedPayloads[0].modes).join(",") !== "论文,日常,轻聊") {
    throw new Error("wrong switched order: " + Object.keys(savedPayloads[0].modes).join(","));
  }
  if (ctx.calls.includes("switch")) throw new Error("drag must not trigger mode switch");
  if (rowOrder().join(",") !== "论文,日常,轻聊") throw new Error("UI did not reorder in switch list: " + rowOrder().join(","));

  // 2. Enter detail view. Footer is sticky and contains the action buttons.
  act(() => buttons().find((node) => node.props["aria-label"] === "编辑 论文").props.onClick());
  if (!ui.json().includes("编辑模式")) throw new Error("editor did not open");
  const footer = root().findAll((node) => node.props && node.props.style && node.props.style.position === "sticky")[0];
  if (!footer) throw new Error("sticky editor footer missing");
  if (!textOf(footer).includes("保存修改") || !textOf(footer).includes("取消")) throw new Error("sticky footer lacks action buttons: " + textOf(footer));

  // 3. Create a new mode and save: must stay in detail, new mode visible in the sidebar.
  act(() => byText("＋ 新建模式").props.onClick());
  if (!textOf(rowFor("新技能模式")).includes("新技能模式")) throw new Error("new draft row not visible in sidebar");
  if (rowOrder().join(",") !== "论文,日常,轻聊,新技能模式") throw new Error("new draft row order wrong: " + rowOrder().join(","));
  const nameInput = root().findAll((node) => node.type === "input" && node.props.value === "新技能模式" && node.props.type !== "checkbox")[0];
  if (!nameInput) throw new Error("name input not found");
  act(() => nameInput.props.onChange({ target: { value: "我的实验模式" } }));
  const checks = root().findAll((node) => node.type === "input" && node.props.type === "checkbox");
  act(() => checks[0].props.onChange());
  const saveNew = byText("保存修改");
  if (saveNew.props.disabled) throw new Error("save should be enabled for a new mode");
  await act(async () => {
    saveNew.props.onClick();
    await tick();
  });
  const afterNewSave = ui.json();
  if (!afterNewSave.includes("编辑模式")) throw new Error("saving a new mode exited detail view");
  if (!textOf(rowFor("我的实验模式")).includes("我的实验模式")) throw new Error("saved new mode missing from sidebar");
  if (!savedPayloads[1]) throw new Error("new mode not saved");
  const newKeys = Object.keys(savedPayloads[1].modes);
  if (newKeys.join(",") !== "论文,日常,轻聊," + newKeys[3] || !newKeys[3].startsWith("mode-")) {
    throw new Error("new mode should be appended last: " + newKeys.join(","));
  }
  if (savedPayloads[1].modes[newKeys[3]].label !== "我的实验模式") throw new Error("new label not persisted: " + JSON.stringify(savedPayloads[1].modes[newKeys[3]]));
  const afterNewSaveButton = byText("保存修改");
  if (!afterNewSaveButton || !afterNewSaveButton.props.disabled) throw new Error("save should be disabled after saving new mode");

  // 4. Reorder inside the editor sidebar: drag 轻聊 above 论文; save keeps the editor open.
  act(() => handleFor("轻聊").props.onDragStart(dragEvent()));
  act(() => rowFor("论文").props.onDragOver(overEvent(0)));
  await act(async () => {
    rowFor("论文").props.onDrop(dropEvent());
    await tick();
  });
  if (rowOrder().join(",") !== "轻聊,论文,日常,我的实验模式") throw new Error("editor drag order wrong: " + rowOrder().join(","));
  if (!ui.json().includes("未保存")) throw new Error("reorder did not mark editor dirty");
  const saveOrder = byText("保存修改");
  if (!saveOrder || saveOrder.props.disabled) throw new Error("save should be enabled after reordering");
  const saveCountBefore = savedPayloads.length;
  await act(async () => {
    saveOrder.props.onClick();
    await tick();
  });
  if (savedPayloads.length !== saveCountBefore + 1) throw new Error("editor reorder was not saved");
  const reorderedKeys = Object.keys(savedPayloads[savedPayloads.length - 1].modes);
  if (reorderedKeys.slice(0, 3).join(",") !== "轻聊,论文,日常") throw new Error("saved editor order wrong: " + reorderedKeys.join(","));
  if (!ui.json().includes("编辑模式")) throw new Error("saving existing mode exited detail view");
  if (rowOrder().join(",") !== "轻聊,论文,日常,我的实验模式") throw new Error("sidebar order wrong after save: " + rowOrder().join(","));

  const finalSidebar = rowOrder();
  ui.unmount();
  console.log(JSON.stringify({
    calls: ctx.calls,
    savedOrders: savedPayloads.map((payload) => Object.keys(payload.modes)),
    finalSidebar,
    stickyFooter: true,
  }, null, 2));
})().catch((error) => { console.error(error); process.exit(1); });
