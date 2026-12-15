window.__ModuleLoader__.load({
  id: "dsh-mode-switch",
  factory(require) {
    const React = require("react");
    const ReactDOM = (() => {
      try {
        return require("react-dom");
      } catch {
        return null;
      }
    })();
    const h = React.createElement;
    const { useCallback, useEffect, useRef, useState } = React;

    const ENDPOINT = "api/dsh-mode";
    const EMPTY_STATE = { modes: [], catalog: [], extra: { enabled: false, skills: [] }, selected: 0, total: 0 };

    function endpointUrl(name) {
      try {
        return new URL(`${ENDPOINT}/${name}`, document.baseURI).toString();
      } catch {
        return `/${ENDPOINT}/${name}`;
      }
    }

    async function postJson(name, body) {
      let response;
      try {
        response = await fetch(endpointUrl(name), {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body || {}),
        });
      } catch {
        throw new Error("无法连接 DeepSeek Harness 宿主");
      }
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (!payload || payload.ok !== true) {
        const message = (payload && (payload.message || payload.error)) || `请求失败（HTTP ${response.status}）`;
        const error = new Error(message);
        error.payload = payload;
        throw error;
      }
      return payload.data;
    }

    const css = {
      wrap: {
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        fontFamily: "inherit",
      },
      button: (hovered, busy) => ({
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        height: 26,
        padding: "0 10px",
        borderRadius: 999,
        border: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.28))",
        background: hovered ? "var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12))" : "transparent",
        color: "var(--dsw-alias-label-secondary, inherit)",
        fontFamily: "inherit",
        fontSize: 12,
        lineHeight: "18px",
        whiteSpace: "nowrap",
        cursor: busy ? "default" : "pointer",
        opacity: busy ? 0.6 : 1,
        transition: "background-color 120ms ease",
      }),
      caret: { fontSize: 9, opacity: 0.7, transform: "translateY(-1px)" },
      note: {
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        marginLeft: 8,
        maxWidth: 420,
        overflow: "hidden",
        textOverflow: "ellipsis",
        fontSize: 12,
        lineHeight: "18px",
        color: "var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))",
        whiteSpace: "nowrap",
      },
      noteUndo: {
        flex: "0 0 auto",
        padding: "0 4px",
        border: "none",
        background: "transparent",
        color: "var(--dsw-alias-state-business-primary, #4d6bfe)",
        fontFamily: "inherit",
        fontSize: 12,
        lineHeight: "18px",
        cursor: "pointer",
        textDecoration: "underline",
        textUnderlineOffset: 2,
      },
      panel: {
        position: "fixed",
        zIndex: 2147483000,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        borderRadius: "var(--dsw-radius-md, 12px)",
        border: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.28))",
        background: "var(--dsw-alias-bg-layer-1, Canvas)",
        color: "var(--dsw-alias-label-primary, CanvasText)",
        boxShadow: "0 12px 36px rgba(0, 0, 0, 0.2)",
        fontFamily: "inherit",
      },
      head: {
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "10px 12px",
        borderBottom: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.2))",
        flex: "0 0 auto",
      },
      headTitle: {
        flex: "1 1 auto",
        minWidth: 0,
        fontSize: 12,
        fontWeight: 600,
        lineHeight: "18px",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      },
      smallButton: (primary) => ({
        height: 26,
        padding: "0 10px",
        borderRadius: 7,
        border: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.28))",
        background: primary
          ? "var(--dsw-alias-state-business-primary, #4d6bfe)"
          : "transparent",
        color: primary ? "#fff" : "var(--dsw-alias-label-secondary, inherit)",
        fontFamily: "inherit",
        fontSize: 12,
        lineHeight: "22px",
        cursor: "pointer",
        whiteSpace: "nowrap",
      }),
      body: {
        display: "flex",
        minHeight: 0,
        flex: "1 1 auto",
      },
      sidebar: {
        width: 150,
        flex: "0 0 auto",
        padding: 6,
        borderRight: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.16))",
        overflowY: "auto",
        boxSizing: "border-box",
      },
      main: {
        flex: "1 1 auto",
        minWidth: 0,
        minHeight: 0,
        overflowY: "auto",
        padding: 12,
        boxSizing: "border-box",
      },
      modeRow: (active, selected, hovered) => ({
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        padding: "5px 6px 5px 9px",
        marginBottom: 2,
        boxSizing: "border-box",
        borderRadius: 8,
        border: selected
          ? "1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 45%, transparent)"
          : "1px solid transparent",
        background: selected
          ? "color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 10%, transparent)"
          : hovered
            ? "var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.1))"
            : "transparent",
        color: active
          ? "var(--dsw-alias-state-business-primary, var(--dsw-alias-label-primary, inherit))"
          : "var(--dsw-alias-label-primary, inherit)",
        fontFamily: "inherit",
        fontSize: 12,
        lineHeight: "18px",
        textAlign: "left",
        cursor: "pointer",
      }),
      modeMain: {
        display: "flex",
        alignItems: "center",
        gap: 8,
        flex: "1 1 auto",
        minWidth: 0,
        minHeight: 26,
        padding: 0,
        border: "none",
        background: "transparent",
        color: "inherit",
        font: "inherit",
        textAlign: "left",
        cursor: "pointer",
      },
      editIcon: (hovered, disabled) => ({
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flex: "0 0 auto",
        width: 26,
        height: 26,
        padding: 0,
        border: "none",
        borderRadius: 6,
        background: hovered ? "var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12))" : "transparent",
        color: "var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.4 : hovered ? 1 : 0.62,
      }),
      currentBadge: {
        flex: "0 0 auto",
        padding: "1px 6px",
        borderRadius: 999,
        fontSize: 10,
        lineHeight: "15px",
        fontWeight: 600,
        color: "var(--dsw-alias-state-business-primary, #4d6bfe)",
        background: "color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 11%, transparent)",
      },
      lead: {
        padding: "2px 4px 8px",
        fontSize: 11,
        lineHeight: "16px",
        color: "var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))",
      },
      footnote: {
        padding: "9px 4px 0",
        marginTop: 4,
        borderTop: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.14))",
        fontSize: 11,
        lineHeight: "16px",
        color: "var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))",
      },
      dirtyBadge: {
        flex: "0 0 auto",
        padding: "1px 6px",
        borderRadius: 999,
        fontSize: 10,
        lineHeight: "15px",
        fontWeight: 600,
        color: "var(--dsw-alias-state-warning-primary, #9a6700)",
        background: "color-mix(in srgb, var(--dsw-alias-state-warning-primary, #9a6700) 10%, transparent)",
      },
      textButton: {
        flex: "0 0 auto",
        padding: "0 3px",
        border: "none",
        background: "transparent",
        color: "var(--dsw-alias-state-business-primary, #4d6bfe)",
        fontFamily: "inherit",
        fontSize: 11,
        lineHeight: "20px",
        cursor: "pointer",
      },
      touchButton: {
        flex: "0 0 auto",
        minHeight: 40,
        minWidth: 40,
        padding: "0 12px",
        borderRadius: 8,
        border: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.3))",
        background: "transparent",
        color: "inherit",
        fontFamily: "inherit",
        fontSize: 14,
        lineHeight: "38px",
        cursor: "pointer",
      },
      chips: { display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 },
      chip: {
        maxWidth: "100%",
        padding: "1px 7px",
        borderRadius: 999,
        border: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.25))",
        background: "transparent",
        color: "var(--dsw-alias-label-secondary, inherit)",
        fontFamily: "inherit",
        fontSize: 10,
        lineHeight: "17px",
        cursor: "pointer",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      },
      sectionToggle: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        width: "100%",
        padding: "4px 0",
        marginBottom: 2,
        border: "none",
        background: "transparent",
        color: "var(--dsw-alias-label-secondary, inherit)",
        fontFamily: "inherit",
        fontSize: 12,
        lineHeight: "18px",
        fontWeight: 600,
        textAlign: "left",
        cursor: "pointer",
      },
      promptPreview: {
        margin: "2px 0 4px",
        padding: "7px 9px",
        borderRadius: 7,
        background: "color-mix(in srgb, var(--dsw-alias-label-primary, #888) 4%, transparent)",
        color: "var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))",
        fontSize: 11,
        lineHeight: "17px",
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
      },
      dot: (active) => ({
        width: 6,
        height: 6,
        flex: "0 0 auto",
        borderRadius: 999,
        background: active ? "currentColor" : "transparent",
        border: active ? "none" : "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.4))",
      }),
      modeLabel: { flex: "1 1 auto", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 500 },
      count: {
        flex: "0 0 auto",
        fontSize: 11,
        lineHeight: "16px",
        color: "var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))",
        fontVariantNumeric: "tabular-nums",
        whiteSpace: "nowrap",
      },
      error: {
        margin: "6px 10px 0",
        padding: "6px 8px",
        borderRadius: 7,
        fontSize: 11,
        lineHeight: "16px",
        color: "var(--dsw-alias-state-error-primary, #c0392b)",
        background: "color-mix(in srgb, currentColor 7%, transparent)",
        wordBreak: "break-word",
        flex: "0 0 auto",
      },
      field: { marginBottom: 10 },
      label: {
        display: "block",
        marginBottom: 4,
        fontSize: 12,
        lineHeight: "17px",
        fontWeight: 600,
        color: "var(--dsw-alias-label-secondary, inherit)",
      },
      input: {
        width: "100%",
        boxSizing: "border-box",
        height: 30,
        padding: "0 9px",
        borderRadius: 7,
        border: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.3))",
        background: "transparent",
        color: "inherit",
        fontFamily: "inherit",
        fontSize: 12,
        outline: "none",
      },
      textarea: {
        width: "100%",
        boxSizing: "border-box",
        minHeight: 74,
        resize: "vertical",
        padding: "6px 8px",
        borderRadius: 6,
        border: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.3))",
        background: "transparent",
        color: "inherit",
        fontFamily: "inherit",
        fontSize: 12,
        lineHeight: "18px",
        outline: "none",
      },
      hint: {
        marginTop: 4,
        fontSize: 11,
        lineHeight: "16px",
        color: "var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))",
      },
      group: { marginBottom: 8 },
      groupTitle: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        marginBottom: 3,
        fontSize: 11,
        lineHeight: "16px",
        fontWeight: 600,
        color: "var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))",
      },
      checks: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", columnGap: 10, rowGap: 2 },
      check: {
        display: "flex",
        alignItems: "center",
        gap: 6,
        minWidth: 0,
        padding: "2px 0",
        fontSize: 12,
        lineHeight: "18px",
        cursor: "pointer",
      },
      checkText: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
      warning: {
        margin: "4px 0 8px",
        padding: "7px 9px",
        borderRadius: 7,
        fontSize: 11,
        lineHeight: "16px",
        color: "var(--dsw-alias-state-warning-primary, #9a6700)",
        background: "color-mix(in srgb, currentColor 7%, transparent)",
      },
      footer: {
        position: "sticky",
        bottom: 0,
        zIndex: 2,
        display: "flex",
        alignItems: "center",
        gap: 6,
        margin: "8px -12px -12px",
        padding: "8px 12px 10px",
        borderTop: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.2))",
        background: "var(--dsw-alias-bg-layer-1, Canvas)",
        boxShadow: "0 -6px 12px -8px rgba(0,0,0,.12)",
      },
      toolbar: {
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 4,
        marginTop: 6,
        paddingTop: 6,
        borderTop: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.14))",
      },
      toolBox: {
        marginBottom: 8,
        padding: "8px 9px",
        borderRadius: 8,
        border: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.22))",
        background: "color-mix(in srgb, var(--dsw-alias-label-primary, #888) 3%, transparent)",
      },
      toolHead: {
        marginBottom: 6,
        fontSize: 11,
        lineHeight: "16px",
        fontWeight: 600,
        color: "var(--dsw-alias-label-secondary, inherit)",
      },
      confirmBox: {
        marginBottom: 8,
        padding: "9px 10px",
        borderRadius: 8,
        border: "1px solid color-mix(in srgb, var(--dsw-alias-state-warning-primary, #c98a1b) 55%, transparent)",
        background: "color-mix(in srgb, var(--dsw-alias-state-warning-primary, #c98a1b) 7%, transparent)",
      },
      previewLine: {
        marginBottom: 4,
        fontSize: 11,
        lineHeight: "17px",
        wordBreak: "break-word",
      },
      historyRow: {
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "2px 0",
        fontSize: 11,
        lineHeight: "16px",
        color: "var(--dsw-alias-label-secondary, inherit)",
      },
      setupTitle: {
        marginBottom: 4,
        fontSize: 13,
        lineHeight: "19px",
        fontWeight: 600,
      },
      setupChoice: {
        display: "flex",
        alignItems: "flex-start",
        gap: 6,
        marginBottom: 5,
        fontSize: 11,
        lineHeight: "16px",
        cursor: "pointer",
      },
      spacer: { flex: "1 1 auto" },
    };

    function ModeIcon() {
      return h(
        "svg",
        {
          width: 13,
          height: 13,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.9,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": true,
          style: { flex: "0 0 auto", display: "block" },
        },
        h("path", { d: "M4 7h8M16 7h4" }),
        h("path", { d: "M4 17h4M12 17h8" }),
        h("path", { d: "M4 12h16" }),
        h("circle", { cx: 14, cy: 7, r: 2 }),
        h("circle", { cx: 10, cy: 17, r: 2 }),
      );
    }

    function PencilIcon() {
      return h(
        "svg",
        {
          width: 13,
          height: 13,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.8,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": true,
          style: { display: "block", pointerEvents: "none" },
        },
        h("path", { d: "M4 20h4L19 9l-4-4L4 16v4Z" }),
        h("path", { d: "m13.5 6.5 4 4" }),
      );
    }

    function DragHandle({ onDragStart, onDragEnd, disabled }) {
      return h(
        "span",
        {
          draggable: !disabled,
          onDragStart: disabled ? undefined : onDragStart,
          onDragEnd: disabled ? undefined : onDragEnd,
          title: disabled ? undefined : "拖动调整顺序",
          "aria-label": disabled ? undefined : "拖动调整顺序",
          role: disabled ? undefined : "img",
          style: {
            flex: "0 0 auto",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: 12,
            fontSize: 11,
            lineHeight: "16px",
            letterSpacing: -1,
            color: "var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit))",
            cursor: disabled ? "default" : "grab",
            userSelect: "none",
            touchAction: "none",
            opacity: disabled ? 0.3 : 0.65,
          },
        },
        "⋮⋮",
      );
    }

    function CopyOfMode(mode, isNew) {
      return {
        key: mode.key,
        label: mode.label,
        skills: Array.isArray(mode.skills) ? [...mode.skills] : [],
        agentsManaged: Array.isArray(mode.agentsSkills),
        agentsSkills: Array.isArray(mode.agentsSkills) ? [...mode.agentsSkills] : [],
        prompt: typeof mode.prompt === "string" ? mode.prompt : "",
        all: Boolean(mode.all),
        isNew: Boolean(isNew),
      };
    }

    function sortedCopy(list) {
      return Array.isArray(list) ? [...list].sort() : [];
    }

    /** Stable snapshot of everything a draft can change, used for dirty checks. */
    function fingerprint(mode) {
      return JSON.stringify({
        label: String(mode.label || "").trim(),
        all: Boolean(mode.all),
        skills: sortedCopy(mode.skills),
        agentsManaged: Boolean(mode.agentsManaged),
        agentsSkills: mode.agentsManaged ? sortedCopy(mode.agentsSkills) : [],
        prompt: String(mode.prompt || "").trim(),
      });
    }

    function sameModeSpec(entry, spec) {
      const sameList = (a, b) => {
        const left = sortedCopy(a);
        const right = sortedCopy(b);
        return left.length === right.length && left.every((value, index) => value === right[index]);
      };
      const leftAgents = Array.isArray(entry.agentsSkills) ? entry.agentsSkills : [];
      const rightAgents = Array.isArray(spec.agentsSkills) ? spec.agentsSkills : [];
      return (
        entry.label === spec.label &&
        Boolean(entry.all) === Boolean(spec.all) &&
        sameList(entry.skills, spec.skills) &&
        sameList(leftAgents, rightAgents) &&
        String(entry.prompt || "").trim() === String(spec.prompt || "").trim()
      );
    }

    function summarizeModeChanges(before, nextModes) {
      const previous = Array.isArray(before) ? before : [];
      const oldByKey = new Map(previous.map((entry) => [entry.key, entry]));
      let added = 0;
      let changed = 0;
      let removed = 0;
      for (const [key, spec] of Object.entries(nextModes || {})) {
        const old = oldByKey.get(key);
        if (!old) added += 1;
        else if (!sameModeSpec(old, spec)) changed += 1;
      }
      for (const old of previous) {
        if (!Object.prototype.hasOwnProperty.call(nextModes || {}, old.key)) removed += 1;
      }
      const oldOrder = previous
        .map((entry) => entry.key)
        .filter((key) => Object.prototype.hasOwnProperty.call(nextModes || {}, key));
      const nextOrder = Object.keys(nextModes || {}).filter((key) => oldByKey.has(key));
      const reordered = oldOrder.some((key, index) => key !== nextOrder[index]);
      const parts = [];
      if (added > 0) parts.push(`新增 ${added} 个模式`);
      if (changed > 0) parts.push(`修改 ${changed} 个模式`);
      if (removed > 0) parts.push(`删除 ${removed} 个模式`);
      if (reordered) parts.push("调整了模式顺序");
      return parts.join("，");
    }

    const NOTE_MS = 10000;
    const NOTE_SECONDS_MIN = 3;
    const NOTE_SECONDS_MAX = 120;
    const HISTORY_LIMIT = 10;
    const MODE_KEY_PATTERN = /^[A-Za-z0-9\u4e00-\u9fff_-]{1,40}$/;

    /** Plain serialisable snapshot of mode definitions (no machine paths). */
    function snapshotModes(list) {
      const result = {};
      for (const entry of Array.isArray(list) ? list : []) {
        const item = { label: entry.label, skills: Array.isArray(entry.skills) ? [...entry.skills] : [] };
        if (entry.all) item.all = true;
        if (Array.isArray(entry.agentsSkills)) item.agentsSkills = [...entry.agentsSkills];
        if (entry.prompt) item.prompt = entry.prompt;
        result[entry.key] = item;
      }
      return result;
    }

    function buildExport(state) {
      return {
        format: "dsh-mode-switch/modes",
        version: 1,
        exportedAt: new Date().toISOString(),
        modes: snapshotModes(state && state.modes),
      };
    }

    /** Parse a shareable JSON payload (export format or a plain modes map). */
    function parseImport(text) {
      let raw;
      try {
        raw = JSON.parse(String(text || ""));
      } catch {
        throw new Error("导入内容不是有效的 JSON");
      }
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("导入内容需要是 JSON 对象");
      const wrapped = raw.modes && typeof raw.modes === "object" && !Array.isArray(raw.modes) && typeof raw.modes.label !== "string";
      const source = wrapped ? raw.modes : raw;
      const entries = Object.entries(source);
      if (entries.length === 0) throw new Error("导入内容里没有模式");
      if (entries.length > 60) throw new Error("导入的模式不能超过 60 个");
      const result = {};
      for (const [key, spec] of entries) {
        if (!MODE_KEY_PATTERN.test(key)) throw new Error(`导入的模式 key 不合法：${key}`);
        if (!spec || typeof spec !== "object" || Array.isArray(spec)) throw new Error(`导入的模式 ${key} 定义无效`);
        const label = typeof spec.label === "string" ? spec.label.trim() : "";
        if (!label || label.length > 60) throw new Error(`导入的模式 ${key} 名称需要 1–60 个字符`);
        if (spec.skills !== undefined && !Array.isArray(spec.skills)) throw new Error(`导入的模式 ${key} 的 skills 需要是数组`);
        const skills = [...new Set((spec.skills || []).filter((skill) => typeof skill === "string" && skill && !skill.startsWith(".")))];
        if (skills.length > 500) throw new Error(`导入的模式 ${key} 的技能过多`);
        const entry = { label, skills };
        if (spec.all === true) entry.all = true;
        if (spec.agentsSkills !== undefined) {
          if (!Array.isArray(spec.agentsSkills)) throw new Error(`导入的模式 ${key} 的 agentsSkills 需要是数组`);
          entry.agentsSkills = [
            ...new Set(spec.agentsSkills.filter((skill) => typeof skill === "string" && skill && !skill.startsWith("."))),
          ];
          if (entry.agentsSkills.length > 500) throw new Error(`导入的模式 ${key} 的用户级技能过多`);
        }
        if (typeof spec.prompt === "string" && spec.prompt.trim()) {
          if (spec.prompt.length > 8000) throw new Error(`导入的模式 ${key} 的提示词超过 8000 字符`);
          entry.prompt = spec.prompt;
        }
        result[key] = entry;
      }
      return result;
    }

    function clockTime(time) {
      try {
        return new Date(time).toLocaleTimeString("zh-CN", { hour12: false });
      } catch {
        return "";
      }
    }

    function ModeSwitch() {
      const [state, setState] = useState(null);
      const [open, setOpen] = useState(false);
      const [view, setView] = useState("switch");
      const [draft, setDraft] = useState(null);
      const [filter, setFilter] = useState("");
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState(null);
      const [note, setNote] = useState(null);
      const [hoverButton, setHoverButton] = useState(false);
      const [hoverMode, setHoverMode] = useState(null);
      const [confirmDelete, setConfirmDelete] = useState(false);
      const [promptOpen, setPromptOpen] = useState(false);
      const [baseline, setBaseline] = useState(null);
      const [order, setOrder] = useState([]);
      const [dragKey, setDragKey] = useState(null);
      const [dropHint, setDropHint] = useState(null);
      const [panelSide, setPanelSide] = useState({ left: 12, bottom: 12, width: 300, maxHeight: 520 });
      const [focusKey, setFocusKey] = useState(null);
      const [modeQuery, setModeQuery] = useState("");
      const [tool, setTool] = useState(null);
      const [importText, setImportText] = useState("");
      const [toolError, setToolError] = useState(null);
      const [historyUI, setHistoryUI] = useState({ past: [], future: [], limit: HISTORY_LIMIT });
      const [narrow, setNarrow] = useState(false);
      const [setupForm, setSetupForm] = useState(null);
      const [pendingSwitch, setPendingSwitch] = useState(null);
      const [prefs, setPrefs] = useState({ undoSeconds: 10, min: NOTE_SECONDS_MIN, max: NOTE_SECONDS_MAX });
      const [prefsDraft, setPrefsDraft] = useState("10");
      // Touch targets: only enlarged on narrow screens so the desktop density stays unchanged.
      const tap = (style) => (narrow ? { ...style, minHeight: 40, minWidth: 40, padding: "0 10px", fontSize: 14, lineHeight: "38px" } : style);
      const inputStyle = { ...css.input, ...(narrow ? { height: 38, fontSize: 16, padding: "0 10px" } : null) };
      const wrapRef = useRef(null);
      const buttonRef = useRef(null);
      const panelRef = useRef(null);
      const noteTimer = useRef(null);
      const noteMsRef = useRef(NOTE_MS);
      const versionRef = useRef(0);
      const dragEndedAt = useRef(0);
      const historyBusyRef = useRef(false);
      const effectiveFocusRef = useRef(null);
      const stepHistoryRef = useRef(null);
      const wasOpenRef = useRef(false);
      const restoreFocusRef = useRef(true);

      const serverKeys = ((state && state.modes) || []).map((entry) => entry.key);
      const draftIsNew = Boolean(draft && draft.isNew);
      const orderKeys = (() => {
        const keys = [];
        const seen = new Set();
        for (const key of order) {
          if (draftIsNew && key === draft.key) {
            if (!seen.has(key)) { keys.push(key); seen.add(key); }
            continue;
          }
          if (serverKeys.includes(key) && !seen.has(key)) { keys.push(key); seen.add(key); }
        }
        for (const key of serverKeys) {
          if (!seen.has(key)) { keys.push(key); seen.add(key); }
        }
        if (draftIsNew && !seen.has(draft.key)) keys.push(draft.key);
        return keys;
      })();
      const orderDirty = Boolean(
        view === "edit" &&
        orderKeys.filter((key) => serverKeys.includes(key)).some((key, index) => key !== serverKeys[index]),
      );
      const dirty = Boolean(
        view === "edit" &&
        draft &&
        (draft.isNew || baseline === null || baseline !== fingerprint(draft) || orderDirty),
      );

      const confirmDiscard = useCallback(() => {
        if (!dirty) return true;
        if (typeof window !== "undefined" && typeof window.confirm === "function") {
          return window.confirm("当前模式有未保存的修改，确定放弃吗？");
        }
        return true;
      }, [dirty]);

      const resetDraft = useCallback(() => {
        setView("switch");
        setDraft(null);
        setBaseline(null);
        setOrder([]);
        setDragKey(null);
        setDropHint(null);
        setConfirmDelete(false);
        setPromptOpen(false);
        setError(null);
        setFocusKey(null);
        setTool(null);
        setImportText("");
        setToolError(null);
        setPendingSwitch(null);
      }, []);

      const showNote = useCallback((text, undo = null) => {
        setNote({ text, undo });
        if (noteTimer.current) clearTimeout(noteTimer.current);
        noteTimer.current = setTimeout(() => setNote(null), noteMsRef.current);
      }, []);

      useEffect(() => () => {
        if (noteTimer.current) clearTimeout(noteTimer.current);
      }, []);

      const syncHistoryUI = useCallback((history) => {
        if (!history || !Array.isArray(history.past)) return;
        setHistoryUI({
          past: history.past.slice(),
          future: Array.isArray(history.future) ? history.future.slice() : [],
          limit: typeof history.limit === "number" ? history.limit : HISTORY_LIMIT,
        });
      }, []);

      // History lives on the host now: the panel, the note's undo button and
      // every open window read the same past/future stacks.
      const refreshHistory = useCallback(async () => {
        try {
          const history = await postJson("history", {});
          syncHistoryUI(history);
        } catch {
          // An older host without /history simply shows no history.
        }
      }, [syncHistoryUI]);

      const stepHistory = useCallback(async (direction) => {
        if (busy || historyBusyRef.current) return false;
        historyBusyRef.current = true;
        setBusy(true);
        try {
          const data = await postJson("history/step", { direction });
          const entry = (data && data.entry) || { label: "" };
          setState(data.state);
          syncHistoryUI(data.history);
          setError(null);
          setOrder(((data.state && data.state.modes) || []).map((item) => item.key));
          setView("switch");
          setDraft(null);
          setBaseline(null);
          setPromptOpen(false);
          setConfirmDelete(false);
          setDragKey(null);
          setDropHint(null);
          setFocusKey(null);
          setToolError(null);
          setPendingSwitch(null);
          showNote(direction === "undo" ? `已撤销：${entry.label}` : `已重做：${entry.label}`);
          return true;
        } catch (e) {
          const message = (e && e.message) || (direction === "undo" ? "撤销失败" : "重做失败");
          setError(message);
          showNote(`${direction === "undo" ? "撤销" : "重做"}失败：${message}`);
          return false;
        } finally {
          historyBusyRef.current = false;
          setBusy(false);
        }
      }, [busy, showNote, syncHistoryUI]);
      stepHistoryRef.current = stepHistory;

      const refresh = useCallback(async () => {
        try {
          const data = await postJson("list", {});
          setState(data);
          setError(null);
        } catch (e) {
          setError((e && e.message) || "读取模式失败");
        }
      }, []);

      useEffect(() => {
        refresh();
        refreshHistory();
        postJson("prefs", {})
          .then((data) => {
            if (data && typeof data.undoSeconds === "number" && data.undoSeconds > 0) {
              noteMsRef.current = data.undoSeconds * 1000;
              setPrefs({
                undoSeconds: data.undoSeconds,
                min: typeof data.min === "number" ? data.min : NOTE_SECONDS_MIN,
                max: typeof data.max === "number" ? data.max : NOTE_SECONDS_MAX,
              });
              setPrefsDraft(String(data.undoSeconds));
            }
          })
          .catch(() => {});
        // Fallbacks for hosts without /events: focus and a slow interval.
        const timer = setInterval(() => { refresh(); refreshHistory(); }, 15000);
        const onFocus = () => { refresh(); refreshHistory(); };
        window.addEventListener("focus", onFocus);
        return () => {
          clearInterval(timer);
          window.removeEventListener("focus", onFocus);
        };
      }, [refresh, refreshHistory]);

      // Event-driven refresh: a long-poll on /events wakes as soon as any
      // window (or another process) changes modes, preferences or history.
      useEffect(() => {
        let cancelled = false;
        let timer = null;
        const poll = async () => {
          try {
            const data = await postJson("events", { since: versionRef.current, timeoutMs: 12000 });
            if (cancelled) return;
            if (data && typeof data.version === "number") versionRef.current = data.version;
            if (data && data.changed) {
              refresh();
              refreshHistory();
            }
          } catch {
            // Older hosts or an in-flight restart: keep the focus/interval fallback.
          }
          if (!cancelled) timer = setTimeout(poll, 600);
        };
        poll();
        return () => {
          cancelled = true;
          if (timer) clearTimeout(timer);
        };
      }, [refresh, refreshHistory]);

      const positionPanel = useCallback(() => {
        const vv = typeof window !== "undefined" && window.visualViewport ? window.visualViewport : null;
        const viewport = vv && typeof vv.width === "number" && vv.width > 0
          ? vv.width
          : (typeof window.innerWidth === "number" ? window.innerWidth : 1024);
        const viewportHeight = vv && typeof vv.height === "number" && vv.height > 0
          ? vv.height
          : (typeof window.innerHeight === "number" ? window.innerHeight : 800);
        const small = viewport < 560;
        setNarrow(small);
        if (small) {
          // Phones: a bottom sheet spanning the visible viewport, so it follows
          // the on-screen keyboard instead of being pushed out of view.
          setPanelSide({
            left: 6,
            bottom: 8,
            width: Math.max(220, viewport - 12),
            maxHeight: Math.max(160, Math.min(viewportHeight - 16, Math.round(viewportHeight * 0.9))),
          });
          return;
        }
        const el = buttonRef.current || wrapRef.current;
        if (!el || typeof el.getBoundingClientRect !== "function") return;
        const rect = el.getBoundingClientRect();
        const preferred = small ? viewport - 16 : view === "edit" ? 620 : 300;
        const width = Math.min(viewport - 8, Math.max(small ? 200 : 260, Math.min(preferred, viewport - 16)));
        const rightAlignedLeft = rect.right - width;
        const rawLeft = rightAlignedLeft >= 8 ? rightAlignedLeft : rect.left;
        const left = Math.max(8, Math.min(rawLeft, viewport - width - 8));
        const bottom = Math.max(8, viewportHeight - rect.top + 8);
        const maxHeight = Math.max(220, Math.min(small ? viewportHeight - 16 : 600, rect.top - (small ? 8 : 16), viewportHeight - 24));
        setPanelSide({ left: Math.round(left), bottom: Math.round(bottom), width, maxHeight });
      }, [view]);

      useEffect(() => {
        if (!open) return undefined;
        positionPanel();
        const onPointerDown = (event) => {
          const root = wrapRef.current;
          if (typeof Node === "undefined" || !(event.target instanceof Node)) return;
          const inside = (root && root.contains(event.target)) || (panelRef.current && panelRef.current.contains(event.target));
          if (!inside) {
            if (view === "edit" && draft && !confirmDiscard()) return;
            restoreFocusRef.current = false;
            setOpen(false);
            if (view === "edit") resetDraft();
          }
        };
        const onKeyDown = (event) => {
          if (event.key === "Escape") {
            if (view === "edit" && draft) {
              if (!confirmDiscard()) return;
              resetDraft();
            } else {
              setOpen(false);
            }
          }
        };
        document.addEventListener("pointerdown", onPointerDown, true);
        document.addEventListener("keydown", onKeyDown);
        window.addEventListener("resize", positionPanel);
        window.addEventListener("scroll", positionPanel, true);
        if (window.visualViewport && typeof window.visualViewport.addEventListener === "function") {
          window.visualViewport.addEventListener("resize", positionPanel);
          window.visualViewport.addEventListener("scroll", positionPanel);
        }
        return () => {
          document.removeEventListener("pointerdown", onPointerDown, true);
          document.removeEventListener("keydown", onKeyDown);
          window.removeEventListener("resize", positionPanel);
          window.removeEventListener("scroll", positionPanel, true);
          if (window.visualViewport && typeof window.visualViewport.removeEventListener === "function") {
            window.visualViewport.removeEventListener("resize", positionPanel);
            window.visualViewport.removeEventListener("scroll", positionPanel);
          }
        };
      }, [open, positionPanel, view, draft, confirmDiscard, resetDraft]);

      const toggle = useCallback(() => {
        if (open) {
          if (view === "edit" && draft && !confirmDiscard()) return;
          setPendingSwitch(null);
          setOpen(false);
          if (view === "edit") resetDraft();
          return;
        }
        refresh();
        resetDraft();
        setModeQuery("");
        setPendingSwitch(null);
        setOpen(true);
      }, [open, view, draft, confirmDiscard, resetDraft, refresh]);

      const performSwitch = useCallback(async (mode) => {
        if (busy || Date.now() - dragEndedAt.current < 350) return;
        const modes = (state && state.modes) || [];
        const picked = modes.find((entry) => entry.key === mode);
        if (picked && picked.active) {
          setOpen(false);
          return;
        }
        const previous = modes.find((entry) => entry.active) || null;
        setBusy(true);
        setPendingSwitch(null);
        setOpen(false);
        const label = (picked && picked.label) || mode;
        try {
          const data = await postJson("switch", { mode });
          setState(data);
          setError(null);
          refreshHistory();
          const text = Array.isArray(data.warnings) && data.warnings.length > 0
            ? `已切到「${label}」 · ${data.warnings.length} 项保留原样`
            : `已切到「${label}」 · 下一轮模型调用生效`;
          const canUndo = Boolean(previous && previous.key !== mode);
          showNote(text, canUndo ? () => stepHistoryRef.current && stepHistoryRef.current("undo") : null);
        } catch (e) {
          const message = (e && e.message) || "切换失败";
          setError(message);
          showNote(`切换失败：${message}`);
        } finally {
          setBusy(false);
        }
      }, [busy, state, showNote, refreshHistory]);

      const choose = useCallback(async (mode) => {
        if (busy || Date.now() - dragEndedAt.current < 350) return;
        const modes = (state && state.modes) || [];
        const picked = modes.find((entry) => entry.key === mode);
        if (picked && picked.active) {
          setOpen(false);
          return;
        }
        if (state && state.editable && state.backend === "library") {
          setBusy(true);
          let preview = null;
          try {
            preview = await postJson("preview", { mode });
          } catch {
            // An older host without /preview falls through to the guarded switch.
            preview = null;
          }
          if (preview && Array.isArray(preview.blocked) && preview.blocked.length > 0) {
            setBusy(false);
            setTool(null);
            setError(null);
            setPendingSwitch({ mode, label: (picked && picked.label) || mode, preview });
            return;
          }
        }
        await performSwitch(mode);
      }, [busy, state, performSwitch]);

      const startEdit = useCallback((mode) => {
        if (busy) return;
        if (view === "edit" && draft && draft.key === mode.key) return;
        if (!confirmDiscard()) return;
        const next = CopyOfMode(mode, false);
        setView("edit");
        setConfirmDelete(false);
        setFilter("");
        setPromptOpen(Boolean(next.prompt));
        setError(null);
        setOrder(((state && state.modes) || []).map((entry) => entry.key));
        setDragKey(null);
        setDropHint(null);
        setDraft(next);
        setBaseline(fingerprint(next));
      }, [busy, view, draft, confirmDiscard, state]);

      const startNew = useCallback(() => {
        if (busy) return;
        if (!confirmDiscard()) return;
        const next = {
          key: `mode-${Date.now().toString(36)}`,
          label: "新技能模式",
          skills: [],
          agentsManaged: false,
          agentsSkills: [],
          prompt: "",
          all: false,
          isNew: true,
        };
        setView("edit");
        setConfirmDelete(false);
        setFilter("");
        setPromptOpen(false);
        setError(null);
        setOrder([...((state && state.modes) || []).map((entry) => entry.key), next.key]);
        setDragKey(null);
        setDropHint(null);
        setDraft(next);
        setBaseline(fingerprint(next));
      }, [busy, confirmDiscard, state]);

      const updateDraft = useCallback((patch) => {
        setDraft((current) => (current ? { ...current, ...patch } : current));
        setConfirmDelete(false);
        setError(null);
      }, []);

      const toggleSkill = useCallback((skill) => {
        setDraft((current) => {
          if (!current) return current;
          const selected = new Set(current.skills);
          if (selected.has(skill)) selected.delete(skill);
          else selected.add(skill);
          return { ...current, skills: [...selected] };
        });
        setError(null);
      }, []);

      const toggleAgentSkill = useCallback((skill) => {
        setDraft((current) => {
          if (!current) return current;
          const selected = new Set(current.agentsSkills);
          if (selected.has(skill)) selected.delete(skill);
          else selected.add(skill);
          return { ...current, agentsSkills: [...selected] };
        });
        setError(null);
      }, []);

      const modesObject = useCallback((extraMode, orderedKeys) => {
        const source = (state && state.modes) || [];
        const byKey = new Map(source.map((mode) => [mode.key, mode]));
        const keys = [];
        const preferred = Array.isArray(orderedKeys) && orderedKeys.length > 0
          ? orderedKeys
          : source.map((mode) => mode.key);
        for (const key of preferred) {
          if (extraMode && key === extraMode.key) {
            if (!keys.includes(key)) keys.push(key);
            continue;
          }
          if (byKey.has(key) && !keys.includes(key)) keys.push(key);
        }
        if (extraMode && !keys.includes(extraMode.key)) keys.push(extraMode.key);
        const result = {};
        for (const key of keys) {
          if (extraMode && key === extraMode.key) {
            const entry = { label: extraMode.label, skills: extraMode.skills };
            if (extraMode.all) entry.all = true;
            if (extraMode.agentsManaged) entry.agentsSkills = extraMode.agentsSkills;
            if (extraMode.prompt && extraMode.prompt.trim()) entry.prompt = extraMode.prompt;
            result[key] = entry;
            continue;
          }
          const mode = byKey.get(key);
          if (!mode) continue;
          const entry = { label: mode.label, skills: mode.skills || [] };
          if (mode.all) entry.all = true;
          if (Array.isArray(mode.agentsSkills)) entry.agentsSkills = mode.agentsSkills;
          if (mode.prompt) entry.prompt = mode.prompt;
          result[key] = entry;
        }
        return result;
      }, [state]);

      const persist = useCallback(async (modes, options = {}) => {
        const keepEditingKey = options.keepEditingKey || null;
        setBusy(true);
        const summary = summarizeModeChanges(state && state.modes, modes);
        try {
          const data = await postJson("save", { modes });
          setState(data);
          setError(null);
          setOrder(((data && data.modes) || []).map((entry) => entry.key));
          setDragKey(null);
          setDropHint(null);
          refreshHistory();
          const saved = keepEditingKey
            ? ((data && data.modes) || []).find((entry) => entry.key === keepEditingKey)
            : null;
          if (saved) {
            // Stay in the detail view after saving so the user can see the
            // mode appear (or stay in place) in the sidebar and keep editing.
            const nextDraft = CopyOfMode(saved, false);
            setView("edit");
            setDraft(nextDraft);
            setBaseline(fingerprint(nextDraft));
            setConfirmDelete(false);
          } else {
            setView("switch");
            setDraft(null);
            setBaseline(null);
            setPromptOpen(false);
            setConfirmDelete(false);
          }
          showNote(
            summary ? `已保存：${summary}` : "已保存 · 修改已生效",
            summary ? () => stepHistoryRef.current && stepHistoryRef.current("undo") : null,
          );
          return true;
        } catch (e) {
          setError((e && e.message) || "保存失败");
          return false;
        } finally {
          setBusy(false);
        }
      }, [showNote, state, refreshHistory]);

      const saveDraft = useCallback(async () => {
        if (!draft || busy || !dirty) return;
        if (!draft.label.trim()) {
          setError("模式名称不能为空");
          return;
        }
        await persist(modesObject(draft, orderKeys), { keepEditingKey: draft.key });
      }, [draft, busy, dirty, persist, modesObject, orderKeys]);

      const deleteDraft = useCallback(async () => {
        if (!draft) return;
        if (draft.isNew) {
          resetDraft();
          return;
        }
        if (!confirmDelete) {
          setConfirmDelete(true);
          return;
        }
        const next = modesObject(null);
        delete next[draft.key];
        if (Object.keys(next).length === 0) {
          setError("至少保留一个模式");
          return;
        }
        await persist(next);
      }, [draft, confirmDelete, persist, modesObject, resetDraft]);

      const duplicateDraft = useCallback(() => {
        if (!draft || busy || draft.isNew) return;
        let key = `mode-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        while (((state && state.modes) || []).some((entry) => entry.key === key) || key === draft.key) {
          key = `mode-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        }
        const next = {
          key,
          label: `${draft.label} 副本`.slice(0, 60),
          skills: [...draft.skills],
          agentsManaged: draft.agentsManaged,
          agentsSkills: [...draft.agentsSkills],
          prompt: draft.prompt,
          all: draft.all,
          isNew: true,
        };
        setOrder([...orderKeys, next.key]);
        setDraft(next);
        setBaseline(fingerprint(next));
        setConfirmDelete(false);
        setPromptOpen(Boolean(next.prompt));
        setError(null);
      }, [draft, busy, state, orderKeys]);

      const endDrag = useCallback(() => {
        dragEndedAt.current = Date.now();
        setDragKey(null);
        setDropHint(null);
      }, []);

      const startDrag = useCallback((event, key) => {
        if (busy || !state || !state.editable) {
          if (event && typeof event.preventDefault === "function") event.preventDefault();
          return;
        }
        setDragKey(key);
        setDropHint(null);
        try {
          if (event && event.dataTransfer) {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", key);
          }
        } catch {
          // Some embedded webviews do not expose a writable dataTransfer.
        }
      }, [busy, state]);

      const dragOverRow = useCallback((event, key) => {
        if (!dragKey || dragKey === key || busy) return;
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        try {
          if (event && event.dataTransfer) event.dataTransfer.dropEffect = "move";
        } catch {
          // Ignore restricted dataTransfer objects; the drag state still works.
        }
        let after = false;
        const target = event && event.currentTarget;
        if (target && typeof target.getBoundingClientRect === "function" && typeof event.clientY === "number") {
          const rect = target.getBoundingClientRect();
          after = event.clientY > rect.top + rect.height / 2;
        }
        setDropHint((current) => (
          current && current.key === key && current.after === after ? current : { key, after }
        ));
      }, [dragKey, busy]);

      const finishReorder = useCallback(async (targetKey, after) => {
        const fromKey = dragKey;
        setDragKey(null);
        setDropHint(null);
        if (!fromKey || fromKey === targetKey) return;
        const nextKeys = orderKeys.slice();
        const fromIndex = nextKeys.indexOf(fromKey);
        if (fromIndex < 0) return;
        nextKeys.splice(fromIndex, 1);
        const targetIndex = nextKeys.indexOf(targetKey);
        if (targetIndex < 0) return;
        nextKeys.splice(targetIndex + (after ? 1 : 0), 0, fromKey);
        if (view === "edit") {
          setOrder(nextKeys);
          return;
        }
        if (!state || !state.editable) return;
        if (nextKeys.length !== serverKeys.length || nextKeys.some((key) => !serverKeys.includes(key))) return;
        setOrder(nextKeys);
        await persist(modesObject(null, nextKeys));
      }, [dragKey, orderKeys, view, state, serverKeys, modesObject, persist]);

      const dropOnRow = useCallback((event, key) => {
        if (!dragKey) return;
        if (event && typeof event.preventDefault === "function") event.preventDefault();
        const hint = dropHint && dropHint.key === key ? dropHint : { key, after: false };
        finishReorder(key, hint.after);
      }, [dragKey, dropHint, finishReorder]);

      const moveModeBy = useCallback((key, delta) => {
        if (view !== "edit" || busy) return;
        const from = orderKeys.indexOf(key);
        const to = from + delta;
        if (from < 0 || to < 0 || to >= orderKeys.length) return;
        const next = orderKeys.slice();
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item);
        setOrder(next);
        setDragKey(null);
        setDropHint(null);
      }, [view, busy, orderKeys]);

      const modes = (state && state.modes) || [];
      const modesByKey = new Map(modes.map((entry) => [entry.key, entry]));
      const orderedModes = orderKeys
        .map((key) => {
          if (draft && draft.isNew && key === draft.key) {
            return {
              key: draft.key,
              label: draft.label.trim() || "未命名模式",
              count: draft.all ? ((state && state.total) || 0) : draft.skills.length,
              active: false,
              unknown: [],
            };
          }
          return modesByKey.get(key);
        })
        .filter(Boolean);

      // First-run form: keep user edits while the list is polled, reset it
      // whenever a real configuration state arrives.
      useEffect(() => {
        if (!state) return;
        if (!state.needsSetup) {
          setSetupForm((current) => (current === null ? current : null));
          return;
        }
        const setup = state.setup || {};
        setSetupForm((current) => current || {
          library: setup.defaultLibrary || state.library || "",
          target: setup.target || state.target || "",
          template: setup.defaultTemplate || "categories",
        });
      }, [state]);

      const modeNeedle = modeQuery.trim().toLowerCase();
      const visibleModes = modeNeedle
        ? orderedModes.filter((entry) =>
            `${entry.label} ${entry.key} ${Array.isArray(entry.skills) ? entry.skills.join(" ") : ""}`
              .toLowerCase()
              .includes(modeNeedle))
        : orderedModes;
      const effectiveFocusKey = (() => {
        const keys = visibleModes.map((entry) => entry.key);
        if (keys.length === 0) return null;
        if (focusKey && keys.includes(focusKey)) return focusKey;
        if (state && state.current && keys.includes(state.current)) return state.current;
        return keys[0];
      })();
      effectiveFocusRef.current = effectiveFocusKey;

      // Return focus to the dock trigger when the panel closes.
      useEffect(() => {
        if (open) {
          wasOpenRef.current = true;
          return undefined;
        }
        if (wasOpenRef.current) {
          wasOpenRef.current = false;
          if (restoreFocusRef.current) {
            const button = buttonRef.current;
            if (button && typeof button.focus === "function") button.focus();
          }
          restoreFocusRef.current = true;
        }
        return undefined;
      }, [open]);

      // Move focus into the dialog when it opens (rows in the picker, the
      // dialog itself in the editor).
      useEffect(() => {
        if (!open) return undefined;
        const timer = setTimeout(() => {
          const panel = panelRef.current;
          if (!panel) return;
          if (view === "switch") {
            const wanted = effectiveFocusRef.current;
            if (wanted && typeof panel.querySelectorAll === "function") {
              const rows = Array.prototype.slice.call(panel.querySelectorAll("[data-mode-key]"));
              const el = rows.find((row) => row.getAttribute("data-mode-key") === wanted);
              if (el && typeof el.focus === "function") el.focus();
            }
          } else if (typeof panel.focus === "function") {
            panel.focus();
          }
        }, 40);
        return () => clearTimeout(timer);
      }, [open, view]);

      const focusRow = (key) => {
        const panel = panelRef.current;
        if (!panel || typeof panel.querySelectorAll !== "function") return;
        const rows = Array.prototype.slice.call(panel.querySelectorAll("[data-mode-key]"));
        const el = rows.find((row) => row.getAttribute("data-mode-key") === key);
        if (el && typeof el.focus === "function") el.focus();
      };

      const onPanelKeyDown = (event) => {
        const key = event && event.key;
        if (!key) return;
        if (key === "Tab") {
          const panel = panelRef.current;
          if (!panel || typeof panel.querySelectorAll !== "function" || typeof document === "undefined") return;
          const selector = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]';
          const nodes = Array.prototype.slice.call(panel.querySelectorAll(selector))
            .filter((el) => el && typeof el.focus === "function");
          if (nodes.length === 0) return;
          const first = nodes[0];
          const last = nodes[nodes.length - 1];
          const active = document.activeElement;
          const inside = nodes.includes(active);
          if (event.shiftKey && (active === first || !inside)) {
            if (typeof event.preventDefault === "function") event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && (active === last || !inside)) {
            if (typeof event.preventDefault === "function") event.preventDefault();
            first.focus();
          }
          return;
        }
        if (view !== "switch") return;
        const keys = visibleModes.map((entry) => entry.key);
        if (keys.length === 0) return;
        const index = Math.max(0, keys.indexOf(effectiveFocusKey));
        let next = null;
        if (key === "ArrowDown") next = keys[(index + 1) % keys.length];
        else if (key === "ArrowUp") next = keys[(index - 1 + keys.length) % keys.length];
        else if (key === "Home") next = keys[0];
        else if (key === "End") next = keys[keys.length - 1];
        if (next === null) return;
        if (typeof event.preventDefault === "function") event.preventDefault();
        setFocusKey(next);
        focusRow(next);
      };

      const exportJson = () => JSON.stringify(buildExport(state), null, 2);

      const copyExport = async () => {
        const text = exportJson();
        try {
          if (typeof navigator === "undefined" || !navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
            throw new Error("clipboard unavailable");
          }
          await navigator.clipboard.writeText(text);
          showNote("已复制导出的 JSON");
        } catch {
          showNote("复制失败，请手动选中文本框内容复制");
        }
      };

      const downloadExport = () => {
        try {
          const blob = new Blob([exportJson()], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = "dsh-mode-switch-modes.json";
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          showNote("已开始下载模式 JSON");
        } catch {
          showNote("下载失败，请手动复制文本框内容");
        }
      };

      const applyImport = async (how) => {
        if (busy) return;
        let imported;
        try {
          imported = parseImport(importText);
          setToolError(null);
        } catch (e) {
          setToolError((e && e.message) || "导入内容无效");
          return;
        }
        const currentModes = snapshotModes(state && state.modes);
        let next;
        if (how === "replace") {
          next = imported;
        } else {
          next = {};
          for (const key of Object.keys(currentModes)) next[key] = imported[key] || currentModes[key];
          for (const key of Object.keys(imported)) if (!Object.prototype.hasOwnProperty.call(next, key)) next[key] = imported[key];
        }
        const ok = await persist(next);
        if (ok) {
          setTool(null);
          setImportText("");
          setToolError(null);
          setModeQuery("");
        }
      };

      const patchSetup = (patch) => {
        setSetupForm((current) => {
          const base = current || {
            library: (state && state.setup && state.setup.defaultLibrary) || "",
            target: (state && state.setup && state.setup.target) || (state && state.target) || "",
            template: (state && state.setup && state.setup.defaultTemplate) || "categories",
          };
          return { ...base, ...patch };
        });
      };

      const submitSetup = async (override) => {
        if (busy) return;
        const setup = (state && state.setup) || {};
        const form = setupForm || {
          library: setup.defaultLibrary || "",
          target: setup.target || (state && state.target) || "",
          template: setup.defaultTemplate || "categories",
        };
        const fields = override && typeof override === "object" ? { ...form, ...override } : form;
        const library = String(fields.library || "").trim();
        const target = String(fields.target || "").trim();
        if (!library) {
          setError("请先选择或填写技能库目录");
          return;
        }
        if (!target) {
          setError("请填写目标目录");
          return;
        }
        setBusy(true);
        setError(null);
        try {
          const data = await postJson("setup", { library, target, template: fields.template || "categories" });
          setState(data);
          setOrder(((data && data.modes) || []).map((entry) => entry.key));
          setFocusKey(null);
          setTool(null);
          showNote(`已创建模式配置 · ${((data && data.modes) || []).length} 个模式`);
        } catch (e) {
          const message = (e && e.message) || "创建配置失败";
          setError(message);
          showNote(`创建配置失败：${message}`);
        } finally {
          setBusy(false);
        }
      };

      const renderSetup = () => {
        const setup = (state && state.setup) || {};
        const candidates = setup.candidates || [];
        const form = setupForm || {
          library: setup.defaultLibrary || "",
          target: setup.target || (state && state.target) || "",
          template: setup.defaultTemplate || "categories",
        };
        const templates = [
          { id: "categories", label: "按分类生成模式", hint: "全部技能 + 每个分类一个模式 + 清空技能（推荐）" },
          { id: "all-empty", label: "全部技能 + 清空技能", hint: "两个模式，自己再细分" },
          { id: "all-only", label: "仅全部技能", hint: "先创建一个可用的模式" },
        ];
        const recommended = setup.recommended
          || (setup.defaultLibrary
            ? { library: setup.defaultLibrary, target: setup.target || form.target, template: setup.defaultTemplate || "categories" }
            : null);
        return h(
          "div",
          null,
          h("div", { style: css.setupTitle }, "首次使用：把技能库接进来"),
          h("div", { style: { ...css.hint, marginBottom: 8 } },
            `只会创建模式配置（${(state && state.modesFile) || "~/.dsh/mode-switch/modes.json"}），不会移动、复制或删除任何技能文件。之后切换模式才会建立/移除受管链接。`),
          recommended
            ? h(
                "div",
                { style: { ...css.hint, marginBottom: 8, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 } },
                h(
                  "span",
                  { style: { flex: "1 1 180px", minWidth: 0 } },
                  `已发现现成配置：技能库 ${recommended.library}；目标 ${recommended.target}；模板：按分类生成模式。`,
                ),
                h("button", {
                  type: "button",
                  style: tap(css.smallButton(true)),
                  onClick: () => submitSetup({ library: recommended.library, target: recommended.target, template: recommended.template || "categories" }),
                  disabled: busy,
                  "aria-label": "一键使用推荐配置",
                }, busy ? "创建中…" : "一键使用推荐配置"),
              )
            : null,
          candidates.length > 0
            ? h(
                "div",
                { style: css.field },
                h("div", { style: css.label }, "自动发现：选择技能库"),
                candidates.map((candidate) =>
                  h(
                    "label",
                    { key: candidate.library, style: narrow ? { ...css.setupChoice, minHeight: 36, alignItems: "center", fontSize: 14 } : css.setupChoice, "data-setup-candidate": candidate.library },
                    h("input", {
                      type: "radio",
                      name: "setup-library",
                      checked: form.library === candidate.library,
                      onChange: () => patchSetup({ library: candidate.library }),
                    }),
                    h(
                      "span",
                      { style: { minWidth: 0, flex: "1 1 auto", wordBreak: "break-all" } },
                      h("span", { style: { fontWeight: 600 } }, candidate.library),
                      h("span", { style: css.hint },
                        ` · ${candidate.count} 个技能${candidate.derived ? " · 由链接推导" : ""}${candidate.categories && candidate.categories.length ? ` · ${candidate.categories.slice(0, 3).join("、")}${candidate.categories.length > 3 ? "…" : ""}` : ""}`),
                    ),
                  )),
              )
            : h("div", { style: css.warning }, "没有自动发现现成的技能库。请把一个包含 SKILL.md 的目录（或它的上一级）填到下面。"),
          h(
            "div",
            { style: css.field },
            h("label", { style: css.label, htmlFor: "dsh-mode-setup-library" }, "技能库目录（真源）"),
            h("input", {
              id: "dsh-mode-setup-library",
              style: inputStyle,
              value: form.library,
              onChange: (event) => patchSetup({ library: event.target.value }),
              placeholder: "例如：D:\\my-skills",
            }),
          ),
          h(
            "div",
            { style: css.field },
            h("label", { style: css.label, htmlFor: "dsh-mode-setup-target" }, "目标目录（工作区里 DSH 读取技能的位置）"),
            h("input", {
              id: "dsh-mode-setup-target",
              style: inputStyle,
              value: form.target,
              onChange: (event) => patchSetup({ target: event.target.value }),
              placeholder: "例如：D:\\workspace\\.dsh\\skills",
            }),
            state && state.targetSource === "workspace"
              ? h("div", { style: css.hint }, "已按当前工作区自动填入；如果不对，可以直接修改。")
              : state && state.targetSource === "cwd"
                ? h("div", { style: css.hint }, "未取得工作区信息，先填了当前进程目录；如果不对，请改成工作区的 .dsh\\skills。")
                : null,
          ),
          h(
            "div",
            { style: css.field },
            h("div", { style: css.label }, "初始模式模板"),
            templates.map((tpl) =>
              h(
                "label",
                { key: tpl.id, style: narrow ? { ...css.setupChoice, minHeight: 36, alignItems: "center", fontSize: 14 } : css.setupChoice },
                h("input", {
                  type: "radio",
                  name: "setup-template",
                  checked: form.template === tpl.id,
                  onChange: () => patchSetup({ template: tpl.id }),
                }),
                h("span", null,
                  h("span", { style: { fontWeight: 600 } }, tpl.label),
                  h("span", { style: css.hint }, ` · ${tpl.hint}`)),
              )),
          ),
          h(
            "button",
            {
              type: "button",
              style: tap(css.smallButton(true)),
              onClick: submitSetup,
              disabled: busy || !String(form.library || "").trim() || !String(form.target || "").trim(),
            },
            busy ? "创建中…" : "创建模式配置",
          ),
        );
      };

      const renderTool = () => {
        if (tool === "history") {
          return h(
            "div",
            { style: css.toolBox, role: "region", "aria-label": "操作历史" },
            h("div", { style: css.toolHead }, "操作历史（跨窗口保留）"),
            h(
              "div",
              { style: { display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 } },
              h("button", {
                type: "button",
                style: tap(css.smallButton(false)),
                onClick: () => stepHistory("undo"),
                disabled: busy || historyUI.past.length === 0,
              }, "撤销一步"),
              h("button", {
                type: "button",
                style: tap(css.smallButton(false)),
                onClick: () => stepHistory("redo"),
                disabled: busy || historyUI.future.length === 0,
              }, "重做一步"),
            ),
            historyUI.past.length === 0
              ? h("div", { style: css.hint }, "还没有操作。切换模式、保存修改、拖动排序都会记录在这里。")
              : historyUI.past.slice().reverse().slice(0, 6).map((entry) =>
                  h(
                    "div",
                    { key: entry.id, style: css.historyRow },
                    h("span", { style: { flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, entry.label),
                    h("span", { style: { flex: "0 0 auto", opacity: 0.65 } }, clockTime(entry.time)),
                  )),
            h("div", { style: css.hint }, `最多保留 ${historyUI.limit || HISTORY_LIMIT} 步；切换和保存操作都能在这里撤销或重做，刷新页面后仍会保留。`),
          );
        }
        if (tool === "settings") {
          const seconds = Number(prefsDraft);
          const validSeconds = Number.isInteger(seconds) && seconds >= prefs.min && seconds <= prefs.max;
          return h(
            "div",
            { style: css.toolBox, role: "region", "aria-label": "撤销设置" },
            h("div", { style: css.toolHead }, "撤销设置"),
            h("div", { style: { ...css.hint, marginBottom: 6 } }, `提示条上的撤销按钮保留多久（${prefs.min}–${prefs.max} 秒）；历史记录本身最多保留 ${HISTORY_LIMIT} 步。`),
            h(
              "div",
              { style: css.field },
              h("label", { style: css.label, htmlFor: "dsh-mode-undo-seconds" }, "撤销按钮保留时长（秒）"),
              h("input", {
                id: "dsh-mode-undo-seconds",
                type: "number",
                min: prefs.min,
                max: prefs.max,
                step: 1,
                style: { ...inputStyle, width: 120 },
                value: prefsDraft,
                "aria-label": "撤销时长（秒）",
                onChange: (event) => setPrefsDraft(event.target.value),
              }),
            ),
            toolError ? h("div", { style: css.warning }, toolError) : null,
            h(
              "div",
              { style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" } },
              h("button", {
                type: "button",
                style: tap(css.smallButton(true)),
                disabled: busy || !validSeconds || seconds === prefs.undoSeconds,
                onClick: async () => {
                  if (busy || !validSeconds) return;
                  setToolError(null);
                  try {
                    const data = await postJson("prefs", { undoSeconds: seconds });
                    const saved = data && typeof data.undoSeconds === "number" ? data.undoSeconds : seconds;
                    noteMsRef.current = saved * 1000;
                    setPrefs({ undoSeconds: saved, min: prefs.min, max: prefs.max });
                    setPrefsDraft(String(saved));
                    showNote(`已保存：撤销按钮保留 ${saved} 秒`);
                  } catch (e) {
                    setToolError((e && e.message) || "保存设置失败");
                  }
                },
              }, "保存设置"),
              h("span", { style: css.spacer }),
              h("button", { type: "button", style: tap(css.smallButton(false)), onClick: () => setTool(null) }, "关闭"),
            ),
            h("div", { style: css.hint }, "设置保存在当前用户目录，所有窗口共享；修改后只影响之后出现的提示条。"),
          );
        }
        if (tool === "export") {
          return h(
            "div",
            { style: css.toolBox, role: "region", "aria-label": "导出模式" },
            h("div", { style: css.toolHead }, "导出模式（可分享，不含本机路径）"),
            h("textarea", {
              style: narrow ? { ...css.textarea, fontSize: 16, minHeight: 84 } : css.textarea,
              readOnly: true,
              value: exportJson(),
              "aria-label": "导出的模式 JSON",
              onFocus: (event) => {
                if (event && event.target && typeof event.target.select === "function") event.target.select();
              },
            }),
            h(
              "div",
              { style: { display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 } },
              h("button", { type: "button", style: tap(css.smallButton(true)), onClick: copyExport }, "复制"),
              h("button", { type: "button", style: tap(css.smallButton(false)), onClick: downloadExport }, "下载 JSON"),
              h("span", { style: css.spacer }),
              h("button", { type: "button", style: tap(css.smallButton(false)), onClick: () => setTool(null) }, "关闭"),
            ),
          );
        }
        if (tool === "import") {
          return h(
            "div",
            { style: css.toolBox, role: "region", "aria-label": "导入模式" },
            h("div", { style: css.toolHead }, "导入模式（粘贴导出的 JSON 或 modes 对象）"),
            h("textarea", {
              style: narrow ? { ...css.textarea, fontSize: 16, minHeight: 84 } : css.textarea,
              value: importText,
              onChange: (event) => {
                setImportText(event.target.value);
                setToolError(null);
              },
              placeholder: "在此粘贴模式 JSON…",
              "aria-label": "导入的模式 JSON",
            }),
            toolError ? h("div", { style: css.warning }, toolError) : null,
            h(
              "div",
              { style: { display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 } },
              h("button", {
                type: "button",
                style: tap(css.smallButton(true)),
                onClick: () => applyImport("merge"),
                disabled: busy || !importText.trim(),
              }, "合并导入"),
              h("button", {
                type: "button",
                style: tap(css.smallButton(false)),
                onClick: () => applyImport("replace"),
                disabled: busy || !importText.trim(),
              }, "替换全部"),
              h("span", { style: css.spacer }),
              h("button", { type: "button", style: tap(css.smallButton(false)), onClick: () => setTool(null) }, "关闭"),
            ),
            h("div", { style: css.hint }, "合并：同名 key 覆盖，其余保留；替换：用导入内容替换当前全部模式。导入后仍可在历史里撤销。"),
          );
        }
        return null;
      };

      const canManage = Boolean(state && state.editable);
      const current = state ? modes.find((entry) => entry.key === state.current) : null;
      const label = busy ? "处理中…" : state ? (current ? current.label : "自定义") : "…";
      const title = state
        ? `当前模式：${current ? current.label : "自定义"}（已启用 ${state.selected}/${state.total} 个受管技能）`
        : error || "技能模式";
      // A mode's count is its full declared set. "missing" only means "not
      // currently linked because another mode is active", so never present
      // it as an availability ratio.
      const countLabel = (entry) => `${entry.count} 个技能`;

      const filteredGroups = () => {
        const groups = (state && state.catalog) || [];
        const needle = filter.trim().toLowerCase();
        if (!draft) return [];
        return groups
          .map((group) => ({
            category: group.category,
            skills: group.skills.filter((skill) => !needle || skill.toLowerCase().includes(needle)),
          }))
          .filter((group) => group.skills.length > 0);
      };

      const renderSwitch = () => {
        if (state && state.needsSetup) return renderSetup();
        return h(
          React.Fragment,
          null,
          modes.length > 0
            ? h("input", {
                style: { ...inputStyle, height: narrow ? 38 : 28, marginBottom: 6 },
                value: modeQuery,
                onChange: (event) => {
                  setModeQuery(event.target.value);
                  setFocusKey(null);
                },
                placeholder: "搜索模式…",
                "aria-label": "搜索模式",
              })
            : null,
          pendingSwitch
            ? h(
                "div",
                { style: css.confirmBox, role: "alertdialog", "aria-label": "切换前确认" },
                h("div", { style: css.toolHead }, `切换到「${pendingSwitch.label}」前需要确认`),
                pendingSwitch.preview.blocked.map((line, index) =>
                  h("div", { key: index, style: css.previewLine }, `· ${line}`)),
                pendingSwitch.preview.add && pendingSwitch.preview.add.length > 0
                  ? h("div", { style: { ...css.hint, marginBottom: 4 } }, `仍会链接：${pendingSwitch.preview.add.slice(0, 8).join("、")}${pendingSwitch.preview.add.length > 8 ? " …" : ""}`)
                  : null,
                h("div", { style: { ...css.hint, marginBottom: 6 } }, "上面这些位置会保持原样，不会被删除或覆盖。"),
                h(
                  "div",
                  { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
                  h("button", {
                    type: "button",
                    style: tap(css.smallButton(true)),
                    onClick: () => performSwitch(pendingSwitch.mode),
                    disabled: busy,
                  }, busy ? "切换中…" : "仍然切换"),
                  h("button", {
                    type: "button",
                    style: tap(css.smallButton(false)),
                    onClick: () => setPendingSwitch(null),
                    disabled: busy,
                  }, "取消"),
                ),
              )
            : null,
          tool ? renderTool() : null,
          modes.length === 0
            ? h("div", { style: css.error }, state ? "modes.json 里没有模式" : "正在读取…")
            : visibleModes.length === 0
              ? h("div", { style: css.hint }, "没有匹配的模式")
              : visibleModes.map((entry) =>
                h(
                  "div",
                  {
                    key: entry.key,
                    style: {
                      ...css.modeRow(entry.active, entry.active, hoverMode === entry.key),
                      opacity: dragKey === entry.key ? 0.5 : 1,
                      ...(dropHint && dropHint.key === entry.key
                        ? {
                            boxShadow: dropHint.after
                              ? "inset 0 -2px 0 var(--dsw-alias-state-business-primary, #4d6bfe)"
                              : "inset 0 2px 0 var(--dsw-alias-state-business-primary, #4d6bfe)",
                          }
                        : null),
                    },
                    onMouseEnter: () => setHoverMode(entry.key),
                    onMouseLeave: () => setHoverMode(null),
                    onDragOver: canManage ? (event) => dragOverRow(event, entry.key) : undefined,
                    onDrop: canManage ? (event) => dropOnRow(event, entry.key) : undefined,
                  },
                  canManage
                    ? h(DragHandle, {
                        disabled: busy,
                        onDragStart: (event) => startDrag(event, entry.key),
                        onDragEnd: endDrag,
                      })
                    : null,
                  h(
                    "button",
                    {
                      type: "button",
                      role: "menuitemradio",
                      "aria-checked": entry.active,
                      "data-mode-key": entry.key,
                      tabIndex: effectiveFocusKey === entry.key ? 0 : -1,
                      onFocus: () => setFocusKey(entry.key),
                      disabled: busy,
                      onClick: () => choose(entry.key),
                      style: css.modeMain,
                      title: entry.unknown && entry.unknown.length > 0
                        ? `包含 ${entry.count} 个技能；另有 ${entry.unknown.length} 项未在当前技能库找到：${entry.unknown.slice(0, 6).join("、")}`
                        : `${entry.count} 个受管技能`,
                    },
                    h("span", { style: css.dot(entry.active), "aria-hidden": true }),
                    h("span", { style: css.modeLabel }, entry.label),
                    h("span", { style: css.spacer }),
                    entry.active ? h("span", { style: css.currentBadge }, "当前") : null,
                    h(
                      "span",
                      {
                        style: css.count,
                        title: `${entry.count} 个受管技能`,
                      },
                      countLabel(entry),
                    ),
                  ),
                  state && state.editable
                    ? h(
                        "button",
                        {
                          type: "button",
                          style: css.editIcon(hoverMode === entry.key, busy),
                          onClick: () => startEdit(entry),
                          disabled: busy,
                          title: `编辑「${entry.label}」`,
                          "aria-label": `编辑 ${entry.label}`,
                        },
                        h(PencilIcon),
                      )
                    : null,
                ),
              ),
          state && state.editable && !state.needsSetup
            ? h(
                "div",
                { style: css.toolbar },
                h("button", {
                  type: "button",
                  style: tap(css.textButton),
                  onClick: () => setTool((current) => (current === "history" ? null : "history")),
                  "aria-expanded": tool === "history",
                }, `历史${historyUI.past.length > 0 ? ` (${historyUI.past.length})` : ""}`),
                h("button", {
                  type: "button",
                  style: tap(css.textButton),
                  onClick: () => {
                    setTool((current) => (current === "import" ? null : "import"));
                    setToolError(null);
                  },
                  "aria-expanded": tool === "import",
                }, "导入"),
                h("button", {
                  type: "button",
                  style: tap(css.textButton),
                  onClick: () => {
                    setTool((current) => (current === "export" ? null : "export"));
                    setToolError(null);
                  },
                  "aria-expanded": tool === "export",
                }, "导出"),
                h("button", {
                  type: "button",
                  style: tap(css.textButton),
                  onClick: () => {
                    setTool((current) => (current === "settings" ? null : "settings"));
                    setToolError(null);
                  },
                  "aria-expanded": tool === "settings",
                }, "设置"),
              )
            : null,
          h(
            "div",
            { style: css.footnote },
            "仅管理技能库；内置/插件技能不受影响。",
          ),
        );
      };

      const renderEditor = () => {
        if (!draft) return null;
        const groups = filteredGroups();
        const agentsEnabled = Boolean(state && state.extra && state.extra.enabled);
        const catalogGroups = (state && state.catalog) || [];
        const allKnownSkills = catalogGroups.flatMap((group) => group.skills);
        const unknownSelected = draft.skills.filter((skill) => !allKnownSkills.includes(skill));
        const selectedPreview = draft.skills.slice(0, 12);
        const selectVisible = () => {
          const visible = groups.flatMap((group) => group.skills);
          updateDraft({ skills: [...new Set([...draft.skills, ...visible])] });
        };
        return h(
          React.Fragment,
          null,
          h(
            "div",
            { style: css.field },
            h("label", { style: css.label }, "模式名称"),
            h("input", {
              style: inputStyle,
              value: draft.label,
              maxLength: 60,
              onChange: (event) => updateDraft({ label: event.target.value }),
              placeholder: "例如：论文写作",
            }),
            h("div", { style: css.hint }, draft.isNew ? "保存后自动生成内部标识。" : `内部标识：${draft.key}（不可修改）`),
          ),
          h(
            "div",
            { style: css.field },
            h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" } },
              h("label", { style: { ...css.label, flex: "1 1 auto", marginBottom: 0 } }, `受管技能（已选 ${draft.skills.length}/${(state && state.total) || 0}）`),
              !draft.all && allKnownSkills.length > 0
                ? h("button", { type: "button", style: tap(css.textButton), onClick: selectVisible, title: filter.trim() ? "选择当前筛选出的技能" : "选择全部受管技能" }, filter.trim() ? "全选筛选" : "全选")
                : null,
              !draft.all && draft.skills.length > 0
                ? h("button", { type: "button", style: tap(css.textButton), onClick: () => updateDraft({ skills: [] }) }, "清空")
                : null,
            ),
            !draft.all
              ? h("input", {
                  style: { ...inputStyle, height: narrow ? 38 : 28, marginTop: 6 },
                  value: filter,
                  onChange: (event) => setFilter(event.target.value),
                  placeholder: "筛选技能…",
                  "aria-label": "筛选技能",
                })
              : null,
            !draft.all && selectedPreview.length > 0
              ? h(
                  "div",
                  { style: { ...css.chips, marginTop: 8 } },
                  selectedPreview.map((skill) =>
                    h(
                      "button",
                      {
                        key: skill,
                        type: "button",
                        style: css.chip,
                        onClick: () => toggleSkill(skill),
                        title: `移除 ${skill}`,
                      },
                      `${skill} ×`,
                    ),
                  ),
                  draft.skills.length > selectedPreview.length
                    ? h("span", { style: { ...css.hint, marginTop: 2 } }, `+${draft.skills.length - selectedPreview.length}`)
                    : null,
                )
              : null,
            unknownSelected.length > 0
              ? h("div", { style: css.warning },
                  `以下已选技能不在当前技能库中，切换时会被跳过：${unknownSelected.slice(0, 8).join("、")}${unknownSelected.length > 8 ? " …" : ""}`)
              : null,
            draft.all
              ? h("div", { style: css.warning }, "这是「全部技能」模式，会自动包含技能库中的所有技能。想挑选技能，请新建一个模式。")
              : groups.length === 0
                ? h("div", { style: css.hint }, filter.trim() ? "没有匹配的技能" : "技能库为空，仍可保存名称与提示词。")
                : groups.map((group) =>
                    h(
                      "div",
                      { key: group.category, style: css.group },
                      h("div", { style: css.groupTitle }, `${group.category} · ${group.skills.length}`),
                      h(
                        "div",
                        { style: { ...css.checks, ...(narrow ? { gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))" } : null) } },
                        group.skills.map((skill) =>
                          h(
                            "label",
                            { key: skill, style: narrow ? { ...css.check, minHeight: 36, fontSize: 14 } : css.check, title: skill },
                            h("input", {
                              type: "checkbox",
                              checked: draft.skills.includes(skill),
                              onChange: () => toggleSkill(skill),
                            }),
                            h("span", { style: css.checkText }, skill),
                          ),
                        ),
                      ),
                    ),
                  ),
          ),
          agentsEnabled
            ? h(
                "div",
                { style: css.field },
                h(
                  "label",
                  { style: { ...css.label, display: "flex", alignItems: "center", gap: 6 } },
                  h("input", {
                    type: "checkbox",
                    checked: draft.agentsManaged,
                    onChange: (event) => updateDraft({ agentsManaged: event.target.checked }),
                  }),
                  "同时管理用户级技能（.agents\\skills）",
                ),
                h("div", { style: css.warning },
                  "会同步修改 .agents\\skills；其他编辑器也会受影响。"),
                draft.agentsManaged
                  ? h(
                      "div",
                      { style: { ...css.checks, ...(narrow ? { gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))" } : null) } },
                      ((state && state.extra && state.extra.skills) || []).map((skill) =>
                        h(
                          "label",
                          { key: skill.id, style: narrow ? { ...css.check, minHeight: 36, fontSize: 14 } : css.check, title: `${skill.id}${skill.linked ? "（已链接）" : ""}` },
                          h("input", {
                            type: "checkbox",
                            checked: draft.agentsSkills.includes(skill.id),
                            onChange: () => toggleAgentSkill(skill.id),
                          }),
                          h("span", { style: css.checkText }, skill.id),
                        ),
                      ),
                    )
                  : null,
              )
            : null,
          h(
            "div",
            { style: css.field },
            h(
              "button",
              {
                type: "button",
                style: css.sectionToggle,
                onClick: () => setPromptOpen((wasOpen) => !wasOpen),
                "aria-expanded": promptOpen,
              },
              h("span", { style: { flex: "1 1 auto" } }, "模式提示词（可选）"),
              h("span", { style: { fontSize: 11, fontWeight: 400, color: "var(--dsw-alias-label-tertiary, inherit)" } },
                promptOpen ? "收起" : draft.prompt ? "已填写 · 展开" : "展开"),
            ),
            promptOpen
              ? h(
                  React.Fragment,
                  null,
                  h("textarea", {
                    style: narrow ? { ...css.textarea, fontSize: 16, minHeight: 84 } : css.textarea,
                    value: draft.prompt,
                    maxLength: 8000,
                    onChange: (event) => updateDraft({ prompt: event.target.value }),
                    placeholder: "切到这个模式时，给模型追加的工作方式说明…",
                  }),
                  h("div", { style: css.hint }, "从下一轮模型调用开始注入，不改写已经生成的历史消息。"),
                )
              : draft.prompt
                ? h("div", { style: css.promptPreview }, draft.prompt.length > 120 ? `${draft.prompt.slice(0, 120)}…` : draft.prompt)
                : null,
          ),
          h(
            "div",
            { style: { ...css.footer, flexWrap: "wrap", rowGap: 6 } },
            !draft.isNew
              ? h(
                  "button",
                  {
                    type: "button",
                    style: { ...tap(css.smallButton(false)), color: confirmDelete ? "var(--dsw-alias-state-error-primary, #c0392b)" : undefined },
                    onClick: deleteDraft,
                    disabled: busy,
                  },
                  confirmDelete ? "确认删除" : "删除模式",
                )
              : null,
            !draft.isNew
              ? h(
                  "button",
                  {
                    type: "button",
                    style: tap(css.smallButton(false)),
                    onClick: duplicateDraft,
                    disabled: busy,
                    title: "基于当前内容新建一个模式副本",
                  },
                  "复制模式",
                )
              : null,
            h("span", { style: css.spacer }),
            h(
              "button",
              {
                type: "button",
                style: tap(css.smallButton(false)),
                onClick: () => {
                  if (busy) return;
                  if (!confirmDiscard()) return;
                  resetDraft();
                },
                disabled: busy,
              },
              "取消",
            ),
            h(
              "button",
              {
                type: "button",
                style: {
                  ...tap(css.smallButton(true)),
                  opacity: busy || !dirty ? 0.5 : 1,
                  cursor: busy || !dirty ? "default" : "pointer",
                },
                onClick: saveDraft,
                disabled: busy || !dirty,
                title: dirty ? "保存后立即重新应用当前模式" : "没有需要保存的修改",
              },
              busy ? "保存中…" : "保存修改",
            ),
          ),
        );
      };

      const pickDraftKey = (key) => {
        if (!draft || key === draft.key) return;
        const entry = orderedModes.find((item) => item.key === key);
        if (entry) startEdit(entry);
      };

      const panel = open
        ? h(
            "div",
            {
              ref: panelRef,
              style: {
                ...css.panel,
                width: panelSide.width,
                maxHeight: panelSide.maxHeight,
                left: panelSide.left,
                bottom: panelSide.bottom,
                right: "auto",
                top: "auto",
                outline: "none",
              },
              role: "dialog",
              "aria-label": "技能模式",
              tabIndex: -1,
              onKeyDown: onPanelKeyDown,
            },
            h(
              "div",
              { style: { ...css.head, ...(narrow ? { padding: "8px 10px", gap: 6 } : null) } },
              h("span", { style: css.headTitle },
                view === "edit"
                  ? "编辑模式"
                  : state && state.needsSetup
                    ? "首次设置 · 技能模式"
                    : `技能模式 · ${state ? state.selected : "?"}/${state ? state.total : "?"}`),
              view === "edit" && dirty ? h("span", { style: css.dirtyBadge }, "未保存") : null,
              view === "switch" && state && state.editable && !state.needsSetup
                ? h("button", { type: "button", style: tap(css.smallButton(false)), onClick: startNew }, "＋ 新建")
                : null,
              view === "edit"
                ? h("button", {
                    type: "button",
                    style: tap(css.smallButton(false)),
                    onClick: () => {
                      if (busy) return;
                      if (!confirmDiscard()) return;
                      resetDraft();
                    },
                    disabled: busy,
                  }, "返回")
                : null,
              view === "switch"
                ? h("button", { type: "button", style: tap(css.smallButton(false)), onClick: () => { setOpen(false); refresh(); } }, "关闭")
                : null,
            ),
            error ? h("div", { style: css.error, role: "alert" }, error) : null,
            h(
              "div",
              { style: { ...css.body, ...(narrow ? { flexDirection: "column" } : null) } },
              view === "edit" && narrow
                ? h(
                    "div",
                    { style: { display: "flex", alignItems: "center", gap: 6, marginBottom: 6, flexWrap: "wrap" } },
                    h(
                      "select",
                      {
                        style: { ...css.input, flex: "1 1 150px", minWidth: 0, height: 38, fontSize: 16, padding: "0 8px" },
                        value: draft ? draft.key : "",
                        onChange: (event) => pickDraftKey(event.target.value),
                        "aria-label": "选择要编辑的模式",
                      },
                      orderedModes.map((entry) =>
                        h(
                          "option",
                          { key: entry.key, value: entry.key },
                          `${entry.label}${entry.active ? "（当前）" : ""}${draft && entry.key === draft.key ? "（编辑中）" : ""}`,
                        ),
                      ),
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        style: css.touchButton,
                        onClick: () => moveModeBy(draft && draft.key, -1),
                        disabled: busy || !draft || orderKeys.indexOf(draft.key) <= 0,
                        "aria-label": "上移当前模式",
                        title: "上移当前模式",
                      },
                      "↑",
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        style: css.touchButton,
                        onClick: () => moveModeBy(draft && draft.key, 1),
                        disabled: busy || !draft || orderKeys.indexOf(draft.key) < 0 || orderKeys.indexOf(draft.key) >= orderKeys.length - 1,
                        "aria-label": "下移当前模式",
                        title: "下移当前模式",
                      },
                      "↓",
                    ),
                  )
                : null,
              view === "edit" && !narrow
                ? h(
                    "div",
                    {
                      style: {
                        ...css.sidebar,
                        ...(narrow
                          ? {
                              width: "100%",
                              maxHeight: 104,
                              display: "flex",
                              flexWrap: "nowrap",
                              gap: 4,
                              borderRight: "none",
                              borderBottom: "1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.16))",
                              overflowX: "auto",
                              overflowY: "hidden",
                            }
                          : null),
                      },
                    },
                    orderedModes.map((entry, index) => {
                      const selected = Boolean(draft && entry.key === draft.key);
                      return h(
                        "div",
                        {
                          key: entry.key,
                          style: {
                            display: "flex",
                            alignItems: "center",
                            width: "100%",
                            marginBottom: 2,
                            gap: 0,
                            borderRadius: 8,
                            opacity: draft && entry.key === draft.key && dragKey === entry.key ? 0.5 : 1,
                            ...(dropHint && dropHint.key === entry.key
                              ? {
                                  boxShadow: dropHint.after
                                    ? "inset 0 -2px 0 var(--dsw-alias-state-business-primary, #4d6bfe)"
                                    : "inset 0 2px 0 var(--dsw-alias-state-business-primary, #4d6bfe)",
                                }
                              : null),
                            ...(narrow ? { width: "auto", flex: "0 0 auto", maxWidth: 220 } : null),
                          },
                          onDragOver: canManage ? (event) => dragOverRow(event, entry.key) : undefined,
                          onDrop: canManage ? (event) => dropOnRow(event, entry.key) : undefined,
                        },
                        canManage
                          ? h(DragHandle, {
                              disabled: busy,
                              onDragStart: (event) => startDrag(event, entry.key),
                              onDragEnd: endDrag,
                            })
                          : null,
                        h(
                          "button",
                          {
                            type: "button",
                            style: {
                              ...css.modeRow(entry.active, selected, false),
                              flex: "1 1 auto",
                              width: "auto",
                              minWidth: 0,
                              marginBottom: 0,
                              padding: "5px 4px 5px 6px",
                              gap: 6,
                            },
                            onKeyDown: (event) => {
                              if (!event || !event.altKey) return;
                              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                              if (typeof event.preventDefault === "function") event.preventDefault();
                              moveModeBy(entry.key, event.key === "ArrowUp" ? -1 : 1);
                            },
                            onClick: () => startEdit(entry),
                            title: `${entry.label} · Alt+↑/↓ 调整顺序`,
                          },
                          h("span", { style: css.dot(entry.active), "aria-hidden": true }),
                          h("span", { style: css.modeLabel }, entry.label),
                          selected && canManage ? null : h("span", { style: css.count }, `${entry.count}`),
                        ),
                        selected && canManage
                          ? h(
                              "button",
                              {
                                type: "button",
                                style: {
                                  flex: "0 0 auto",
                                  width: narrow ? 24 : 16,
                                  height: narrow ? 28 : 24,
                                  padding: 0,
                                  border: "none",
                                  borderRadius: 4,
                                  background: "transparent",
                                  color: "var(--dsw-alias-label-secondary, inherit)",
                                  fontFamily: "inherit",
                                  fontSize: 11,
                                  lineHeight: narrow ? "28px" : "24px",
                                  textAlign: "center",
                                  cursor: busy || index === 0 ? "default" : "pointer",
                                  opacity: busy || index === 0 ? 0.28 : 0.75,
                                },
                                onClick: () => moveModeBy(entry.key, -1),
                                disabled: busy || index === 0,
                                title: "上移",
                                "aria-label": `上移 ${entry.label}`,
                              },
                              "↑",
                            )
                          : null,
                        selected && canManage
                          ? h(
                              "button",
                              {
                                type: "button",
                                style: {
                                  flex: "0 0 auto",
                                  width: narrow ? 24 : 16,
                                  height: narrow ? 28 : 24,
                                  padding: 0,
                                  border: "none",
                                  borderRadius: 4,
                                  background: "transparent",
                                  color: "var(--dsw-alias-label-secondary, inherit)",
                                  fontFamily: "inherit",
                                  fontSize: 11,
                                  lineHeight: narrow ? "28px" : "24px",
                                  textAlign: "center",
                                  cursor: busy || index === orderedModes.length - 1 ? "default" : "pointer",
                                  opacity: busy || index === orderedModes.length - 1 ? 0.28 : 0.75,
                                },
                                onClick: () => moveModeBy(entry.key, 1),
                                disabled: busy || index === orderedModes.length - 1,
                                title: "下移",
                                "aria-label": `下移 ${entry.label}`,
                              },
                              "↓",
                            )
                          : null,
                      );
                    }),
                    h("button", { type: "button", style: css.modeRow(false, false, false), onClick: startNew }, "＋ 新建模式"),
                  )
                : null,
              h("div", { style: css.main }, view === "edit" ? renderEditor() : renderSwitch()),
            ),
          )
        : null;
      const portal =
        panel && ReactDOM && typeof ReactDOM.createPortal === "function" && typeof document !== "undefined" && document.body
          ? ReactDOM.createPortal(panel, document.body)
          : panel;

      return h(
        "div",
        { ref: wrapRef, style: css.wrap },
        h(
          "button",
          {
            ref: buttonRef,
            type: "button",
            style: css.button(hoverButton, busy),
            onClick: toggle,
            onMouseEnter: () => setHoverButton(true),
            onMouseLeave: () => setHoverButton(false),
            disabled: busy,
            "aria-haspopup": "dialog",
            "aria-expanded": open,
            "aria-label": "切换或编辑技能模式",
            title,
          },
          h(ModeIcon),
          h("span", null, "模式 · " + label),
          h("span", { style: css.caret, "aria-hidden": true }, "▾"),
        ),
        note
          ? h(
              "span",
              { style: { ...css.note, ...(narrow ? { maxWidth: "60vw" } : null) }, role: "status" },
              h("span", { style: { overflow: "hidden", textOverflow: "ellipsis" } }, note.text),
              note.undo
                ? h("button", { type: "button", style: css.noteUndo, onClick: note.undo, disabled: busy }, "撤销")
                : null,
            )
          : null,
        portal,
      );
    }

    return {
      inject: ["slots"],
      apply(ctx) {
        ctx.slots.inject("conversation.composer.dock", () =>
          ctx.slots.register(
            {
              name: "conversation.composer.dock",
              id: "dsh-mode-switch",
              order: 6,
              label: "技能模式",
            },
            ModeSwitch,
          ),
        );
      },
    };
  },
});
