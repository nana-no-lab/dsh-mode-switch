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
      const wrapRef = useRef(null);
      const buttonRef = useRef(null);
      const panelRef = useRef(null);
      const noteTimer = useRef(null);
      const dragEndedAt = useRef(0);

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
      }, []);

      const showNote = useCallback((text, undo = null) => {
        setNote({ text, undo });
        if (noteTimer.current) clearTimeout(noteTimer.current);
        noteTimer.current = setTimeout(() => setNote(null), 6000);
      }, []);

      useEffect(() => () => {
        if (noteTimer.current) clearTimeout(noteTimer.current);
      }, []);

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
        const timer = setInterval(refresh, 15000);
        const onFocus = () => refresh();
        window.addEventListener("focus", onFocus);
        return () => {
          clearInterval(timer);
          window.removeEventListener("focus", onFocus);
        };
      }, [refresh]);

      const positionPanel = useCallback(() => {
        const el = buttonRef.current || wrapRef.current;
        if (!el || typeof el.getBoundingClientRect !== "function") return;
        const rect = el.getBoundingClientRect();
        const viewport = typeof window.innerWidth === "number" ? window.innerWidth : 1024;
        const viewportHeight = typeof window.innerHeight === "number" ? window.innerHeight : 800;
        const preferred = view === "edit" ? 620 : 300;
        const width = Math.max(260, Math.min(preferred, viewport - 16));
        const rightAlignedLeft = rect.right - width;
        const rawLeft = rightAlignedLeft >= 8 ? rightAlignedLeft : rect.left;
        const left = Math.max(8, Math.min(rawLeft, viewport - width - 8));
        const bottom = Math.max(8, viewportHeight - rect.top + 8);
        const maxHeight = Math.max(220, Math.min(600, rect.top - 16, viewportHeight - 24));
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
        return () => {
          document.removeEventListener("pointerdown", onPointerDown, true);
          document.removeEventListener("keydown", onKeyDown);
          window.removeEventListener("resize", positionPanel);
          window.removeEventListener("scroll", positionPanel, true);
        };
      }, [open, positionPanel, view, draft, confirmDiscard, resetDraft]);

      const toggle = useCallback(() => {
        if (open) {
          if (view === "edit" && draft && !confirmDiscard()) return;
          setOpen(false);
          if (view === "edit") resetDraft();
          return;
        }
        refresh();
        resetDraft();
        setOpen(true);
      }, [open, view, draft, confirmDiscard, resetDraft, refresh]);

      const choose = useCallback(async (mode) => {
        if (busy || Date.now() - dragEndedAt.current < 350) return;
        const modes = (state && state.modes) || [];
        const picked = modes.find((entry) => entry.key === mode);
        if (picked && picked.active) {
          setOpen(false);
          return;
        }
        setBusy(true);
        setOpen(false);
        const label = (picked && picked.label) || mode;
        try {
          const data = await postJson("switch", { mode });
          setState(data);
          setError(null);
          if (Array.isArray(data.warnings) && data.warnings.length > 0) {
            showNote(`已切到「${label}」 · ${data.warnings.length} 项保留原样`);
          } else {
            showNote(`已切到「${label}」 · 下一轮模型调用生效`);
          }
        } catch (e) {
          const message = (e && e.message) || "切换失败";
          setError(message);
          showNote(`切换失败：${message}`);
        } finally {
          setBusy(false);
        }
      }, [busy, state, showNote]);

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
        const previousModes = {};
        for (const entry of (state && state.modes) || []) {
          const item = { label: entry.label, skills: Array.isArray(entry.skills) ? entry.skills : [] };
          if (entry.all) item.all = true;
          if (Array.isArray(entry.agentsSkills)) item.agentsSkills = entry.agentsSkills;
          if (entry.prompt) item.prompt = entry.prompt;
          previousModes[entry.key] = item;
        }
        try {
          const data = await postJson("save", { modes });
          setState(data);
          setError(null);
          setOrder(((data && data.modes) || []).map((entry) => entry.key));
          setDragKey(null);
          setDropHint(null);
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
          const undo = async () => {
            setBusy(true);
            try {
              const restored = await postJson("save", { modes: previousModes });
              setState(restored);
              setError(null);
              setOrder(((restored && restored.modes) || []).map((entry) => entry.key));
              setView("switch");
              setDraft(null);
              setBaseline(null);
              setPromptOpen(false);
              setConfirmDelete(false);
              setDragKey(null);
              setDropHint(null);
              showNote("已撤销上一次保存");
            } catch (e) {
              const message = (e && e.message) || "撤销失败";
              setError(message);
              showNote(`撤销失败：${message}`);
            } finally {
              setBusy(false);
            }
          };
          showNote(summary ? `已保存：${summary}` : "已保存 · 修改已生效", undo);
          return true;
        } catch (e) {
          setError((e && e.message) || "保存失败");
          return false;
        } finally {
          setBusy(false);
        }
      }, [showNote, state]);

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

      const renderSwitch = () =>
        h(
          React.Fragment,
          null,
          modes.length === 0
            ? h("div", { style: css.error }, state ? "modes.json 里没有模式" : "正在读取…")
            : orderedModes.map((entry) =>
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
          h(
            "div",
            { style: css.footnote },
            "仅管理技能库；内置/插件技能不受影响。",
          ),
        );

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
              style: css.input,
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
                ? h("button", { type: "button", style: css.textButton, onClick: selectVisible, title: filter.trim() ? "选择当前筛选出的技能" : "选择全部受管技能" }, filter.trim() ? "全选筛选" : "全选")
                : null,
              !draft.all && draft.skills.length > 0
                ? h("button", { type: "button", style: css.textButton, onClick: () => updateDraft({ skills: [] }) }, "清空")
                : null,
            ),
            !draft.all
              ? h("input", {
                  style: { ...css.input, height: 28, marginTop: 6 },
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
                        { style: css.checks },
                        group.skills.map((skill) =>
                          h(
                            "label",
                            { key: skill, style: css.check, title: skill },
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
                      { style: css.checks },
                      ((state && state.extra && state.extra.skills) || []).map((skill) =>
                        h(
                          "label",
                          { key: skill.id, style: css.check, title: `${skill.id}${skill.linked ? "（已链接）" : ""}` },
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
                    style: css.textarea,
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
            { style: css.footer },
            !draft.isNew
              ? h(
                  "button",
                  {
                    type: "button",
                    style: { ...css.smallButton(false), color: confirmDelete ? "var(--dsw-alias-state-error-primary, #c0392b)" : undefined },
                    onClick: deleteDraft,
                    disabled: busy,
                  },
                  confirmDelete ? "确认删除" : "删除模式",
                )
              : null,
            h("span", { style: css.spacer }),
            h(
              "button",
              {
                type: "button",
                style: css.smallButton(false),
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
                  ...css.smallButton(true),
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
              },
              role: "dialog",
              "aria-label": "技能模式",
            },
            h(
              "div",
              { style: css.head },
              h("span", { style: css.headTitle }, view === "edit" ? "编辑模式" : `技能模式 · ${state ? state.selected : "?"}/${state ? state.total : "?"}`),
              view === "edit" && dirty ? h("span", { style: css.dirtyBadge }, "未保存") : null,
              view === "switch" && state && state.editable
                ? h("button", { type: "button", style: css.smallButton(false), onClick: startNew }, "＋ 新建")
                : null,
              view === "edit"
                ? h("button", {
                    type: "button",
                    style: css.smallButton(false),
                    onClick: () => {
                      if (busy) return;
                      if (!confirmDiscard()) return;
                      resetDraft();
                    },
                    disabled: busy,
                  }, "返回")
                : null,
              view === "switch"
                ? h("button", { type: "button", style: css.smallButton(false), onClick: () => { setOpen(false); refresh(); } }, "关闭")
                : null,
            ),
            error ? h("div", { style: css.error, role: "alert" }, error) : null,
            h(
              "div",
              { style: css.body },
              view === "edit"
                ? h(
                    "div",
                    { style: css.sidebar },
                    orderedModes.map((entry) => {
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
                            onClick: () => startEdit(entry),
                            title: entry.label,
                          },
                          h("span", { style: css.dot(entry.active), "aria-hidden": true }),
                          h("span", { style: css.modeLabel }, entry.label),
                          h("span", { style: css.count }, `${entry.count}`),
                        ),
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
              { style: css.note, role: "status" },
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
