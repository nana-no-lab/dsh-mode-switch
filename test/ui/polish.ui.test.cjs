"use strict";

// UI regression for the "finish the product" round: undo duration setting,
// history tool across switches, narrow-screen editor and first-run recommendation.
const { act, tick, textOf, renderClient } = require("./harness.cjs");
const assert = require("node:assert/strict");

(async () => {
  const mk = (key) => ({ key, label: key, count: 1, selectedCount: 0, missing: [], active: key === "轻聊", all: false, skills: ["a"], agentsSkills: null, prompt: "", agentsCount: null });
  const initialState = {
    backend: "library", editable: true, current: "轻聊", selected: 1, total: 2,
    modes: [mk("论文"), mk("日常"), mk("轻聊")],
    catalog: [{ category: "meta", skills: ["a", "b"] }],
    extra: { enabled: false, dir: "C:/Users/x/.agents/skills", libraries: [], selected: 0, skills: [] },
  };
  const saved = [];
  // 360px wide window: below the editor's narrow breakpoint.
  const ui = await renderClient({
    initialState,
    width: 360,
    height: 640,
    onRequest: async (name, body, ctx) => {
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
      if (name === "switch") {
        ctx.state = { ...ctx.state, current: body.mode, modes: ctx.state.modes.map((entry) => ({ ...entry, active: entry.key === body.mode })) };
        return undefined;
      }
      return undefined;
    },
  });
  const { ctx, buttons, byText, byLabel } = ui;
  const inputs = (label) => ui.root().findAll((node) => node.type === "input" && node.props["aria-label"] === label);
  const selects = (label) => ui.root().findAll((node) => node.type === "select" && node.props["aria-label"] === label);
  const historyPanel = () => ui.root().findAll((node) => node.props && node.props["aria-label"] === "操作历史")[0];

  // 1. Open the dock and the settings tool; save a 25 second undo duration.
  act(() => byLabel("切换或编辑技能模式").props.onClick());
  const settingsButton = byText("设置");
  assert(settingsButton, "settings button missing");
  assert(settingsButton.props.style.minHeight === 40, "narrow toolbar buttons should have a 40px touch target");
  act(() => settingsButton.props.onClick());
  const undoInput = inputs("撤销时长（秒）")[0];
  assert(undoInput, "undo duration input missing");
  assert.equal(undoInput.props.value, "10");
  assert(undoInput.props.style.fontSize === 16, "narrow inputs should use 16px text to avoid iOS zoom");
  act(() => undoInput.props.onChange({ target: { value: "2" } }));
  assert(byText("保存设置").props.disabled === true, "out-of-range duration should disable save");
  act(() => undoInput.props.onChange({ target: { value: "abc" } }));
  assert(byText("保存设置").props.disabled === true, "non-numeric duration should disable save");
  act(() => undoInput.props.onChange({ target: { value: "25" } }));
  const saveSettings = byText("保存设置");
  assert(saveSettings.props.disabled === false, "valid duration should enable save");
  await act(async () => { saveSettings.props.onClick(); await tick(); });
  assert(ctx.prefs === 25, "prefs request did not reach the host: " + ctx.prefs);
  assert(ui.json().includes("已保存：撤销按钮保留 25 秒"), "settings save note missing");

  // 2. Switch mode, then use the history tool to undo and redo it.
  act(() => buttons().find((node) => node.props.role === "menuitemradio" && textOf(node).includes("论文")).props.onClick());
  await act(async () => { await tick(); });
  assert(ctx.state.current === "论文", "switch did not happen: " + ctx.state.current);
  // A completed switch closes the picker; reopen the dock to reach its tools.
  if (!buttons().some((node) => textOf(node).startsWith("历史"))) {
    act(() => byLabel("切换或编辑技能模式").props.onClick());
    await act(async () => { await tick(); });
  }
  const historyButton = buttons().find((node) => textOf(node).startsWith("历史"));
  assert(historyButton, "history button missing");
  assert(textOf(historyButton).includes("历史 (1)"), "history counter should show one step: " + textOf(historyButton));
  act(() => historyButton.props.onClick());
  let panel = historyPanel();
  assert(panel, "history panel missing");
  assert(ui.json().includes("操作历史（跨窗口保留）"), "history panel should mention cross-window persistence");
  let panelText = textOf(panel);
  assert(panelText.includes("切到「论文」"), "history entry label missing: " + panelText);
  assert(panelText.includes("刷新页面后仍会保留"), "history hint should explain persistence");
  let undoInPanel = panel.findAll((node) => node.type === "button" && textOf(node) === "撤销一步")[0];
  assert(undoInPanel, "undo button missing inside history panel");
  await act(async () => { undoInPanel.props.onClick(); await tick(); });
  assert(ctx.state.current === "轻聊", "history undo did not restore 轻聊: " + ctx.state.current);
  panel = historyPanel();
  assert(panel, "history panel closed after undo");
  panelText = textOf(panel);
  assert(!panelText.includes("切到「论文」"), "the undone entry should leave the past list: " + panelText);
  const redoInPanel = panel.findAll((node) => node.type === "button" && textOf(node) === "重做一步")[0];
  assert(redoInPanel && !redoInPanel.props.disabled, "redo button should be enabled after undo");
  await act(async () => { redoInPanel.props.onClick(); await tick(); });
  assert(ctx.state.current === "论文", "history redo did not restore 论文: " + ctx.state.current);

  // 3. Narrow editor: no sidebar rows, a select plus arrow buttons instead.
  if (!byLabel("编辑 论文")) {
    act(() => byLabel("切换或编辑技能模式").props.onClick());
    await act(async () => { await tick(); });
  }
  const editButton = byLabel("编辑 论文");
  assert(editButton, "editor entry missing after reopening the dock");
  act(() => editButton.props.onClick());
  assert(ui.json().includes("编辑模式"), "editor did not open on a narrow window");
  assert(ui.rows().length === 0, "narrow editor should not render the wide sidebar rows");
  const select = selects("选择要编辑的模式")[0];
  assert(select, "narrow mode select missing");
  assert.equal(select.props.value, "论文");
  const options = select.findAll((node) => node.type === "option").map((node) => textOf(node));
  assert(options.length === 3 && options[0].includes("论文") && options[0].includes("编辑中"), "mode options wrong: " + options.join(" | "));
  const up = byLabel("上移当前模式");
  const down = byLabel("下移当前模式");
  assert(up && down, "narrow reorder buttons missing");
  assert(up.props.style.minHeight === 40 && down.props.style.minHeight === 40, "narrow reorder buttons should be touch sized");
  act(() => select.props.onChange({ target: { value: "轻聊" } }));
  const selectAfter = selects("选择要编辑的模式")[0];
  assert.equal(selectAfter.props.value, "轻聊");
  act(() => byLabel("上移当前模式").props.onClick());
  const saveButton = byText("保存修改");
  assert(saveButton && !saveButton.props.disabled, "save should be enabled after moving on narrow screen");
  await act(async () => { saveButton.props.onClick(); await tick(); });
  const lastOrder = Object.keys(saved[saved.length - 1].modes);
  assert(lastOrder.join(",") === "论文,轻聊,日常", "narrow arrow reorder did not save: " + lastOrder.join(","));
  assert(ui.json().includes("编辑模式"), "saving on narrow screen should stay in the editor");
  ui.unmount();

  // 4. First-run screen in a narrow window recommends the discovered library.
  const setupBodies = [];
  const setupInitial = {
    backend: "library", editable: true, needsSetup: true, target: "C:/ws/.dsh/skills", library: "C:/real-skills",
    modes: [], current: null, modesFile: "C:/Users/x/.dsh/mode-switch/modes.json",
    setup: {
      target: "C:/ws/.dsh/skills",
      defaultLibrary: "C:/real-skills",
      defaultTemplate: "categories",
      recommended: { library: "C:/real-skills", target: "C:/ws/.dsh/skills", template: "categories" },
      candidates: [
        { library: "C:/real-skills", count: 3, categories: ["meta"], examples: ["a"], preferred: false, derived: true, score: 10 },
      ],
      templates: ["categories", "all-only"],
    },
    catalog: [], extra: { enabled: false, dir: null, libraries: [], selected: 0, skills: [] },
  };
  const setupUi = await renderClient({
    initialState: setupInitial,
    width: 360,
    height: 640,
    onRequest: async (name, body, c) => {
      if (name === "setup") {
        setupBodies.push(body);
        c.state = {
          ...c.state, needsSetup: false, current: "all", selected: 0, total: 3,
          setup: undefined,
          modes: [{ key: "all", label: "全部技能", count: 3, selectedCount: 0, missing: [], active: true, all: true, skills: ["a"], agentsSkills: null, prompt: "", agentsCount: null }],
        };
        return undefined;
      }
      return undefined;
    },
  });
  act(() => setupUi.byLabel("切换或编辑技能模式").props.onClick());
  const recommended = setupUi.byLabel("一键使用推荐配置");
  assert(recommended, "recommended setup button missing");
  assert(recommended.props.style.minHeight === 40, "recommended setup button should be touch sized on narrow screens");
  const setupJson = setupUi.json();
  assert(setupJson.includes("由链接推导"), "derived candidate marker missing");
  assert(setupJson.includes("已发现现成配置"), "recommended explanation missing");
  await act(async () => { recommended.props.onClick(); await setupUi.tick(); });
  assert(setupBodies.length === 1, "setup was not requested once");
  assert.deepEqual(setupBodies[0], { library: "C:/real-skills", target: "C:/ws/.dsh/skills", template: "categories" });
  assert(setupUi.json().includes("已创建模式配置 · 1 个模式"), "setup completion note missing");
  assert(setupUi.json().includes("全部技能"), "setup result was not applied to the dock");
  setupUi.unmount();

  console.log(JSON.stringify({ narrowSettingsSaved: ctx.prefs, historyUndoRedo: true, narrowOrder: lastOrder, setupBodies }, null, 2));
})().catch((error) => { console.error(error); process.exit(1); });
