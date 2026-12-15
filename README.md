# dsh-mode-switch

A mode switcher for the DeepSeek Harness composer. Pick a mode and the plugin changes **which skills the workspace loads** — one click for a whole set, instead of toggling skills one by one in Settings.

Two backends share the same widget and bridge:

| Backend | Use it when | How modes are defined | Switch mechanism |
|---|---|---|---|
| `hub` | You already run a skills hub with `modes.json` + `skills.lock.json` + `skillsync.py` (this machine) | `D:\skills-hub\modes.json` | `python skillsync.py mode <name> --platform dsh --apply` |
| `library` | You just have skill folders and want a portable setup | A `modes.json` file that names a library dir and a DSH skills dir | Node creates/removes links directly |

The plugin picks `library` when its modes file exists, otherwise `hub` when a hub is found. Force it with `config.backend` (`"hub"` / `"library"`).

## Install

```powershell
# In a DSH session, install the bundle directory:
#   plugin_manager install_bundle target=<absolute path to this directory>
#
# Once the npm package is published:
dsh plugin --profile web add dsh-mode-switch
```

DSH may ask for one restart after installing a new bundle (the profile bundle list changed). After that the widget appears in the composer dock, next to the activity/usage chips.

## Library backend: portable setup

1. Put your skill folders in one library directory. Any directory that contains `SKILL.md` is a skill; nested categories are fine:

   ```
   my-skills/
     writing/academic-writing/SKILL.md
     coding/debug-expert/SKILL.md
     coding/plan-review/SKILL.md
   ```

   **First run / zero-config:** if `~/.dsh/mode-switch/modes.json` does not exist yet, open the widget and the panel becomes a setup guide. It scans a few conventional locations for folders containing `SKILL.md` — `config.library` / `DSH_MODE_LIBRARY` first, then `~/.agents/skills`, `~/.dsh/skills`, `~/.dsh/skills-library`, `<cwd>/skills`, `<cwd>/.dsh/skills-library`, and `<hub>/skills` — skipping anything equal to, inside, or containing the target. Candidates made of links (a platform directory of junctions/symlinks) are followed to the real skill library root; that root is offered instead of the alias and also listed as a `derived` candidate, deduplicated by real path. Candidates carry `preferred`, `derived`, `score` (`skills + categories × 2`), `count`, `categories` and `examples`, and are sorted by `preferred`, then `score`, then `count`, then path. Pick a discovered library (or type a path), confirm the target, choose a starter template and press **创建模式配置**. The default target is `config.target`, then `DSH_MODE_TARGET`, then the current DSH workspace's `.dsh/skills` when the host exposes its working-directory service, and only then `<cwd>/.dsh/skills`; the setup state reports where the default came from as `targetSource` (`config` / `env` / `workspace` / `cwd`) and the guide shows a hint above the target field. Setup only writes the new modes file atomically, refuses to overwrite an existing one, and never moves, copies, creates, or deletes anything in the library or target. Templates: `categories` (**按分类生成模式**: 全部技能 + one mode per category + 清空技能), `all-empty` (全部技能 + 清空技能), `all-only` (仅全部技能). The guide also derives a **recommended setup** (`setup.recommended`: the best discovered library or the configured default, the default target and the `categories` template) and offers a single 一键使用推荐配置 button. That button only fills and submits the same form; setup still runs only after this explicit click and never touches the target. Afterwards everything is editable in the widget as usual.

2. Or create `~/.dsh/mode-switch/modes.json` (Windows: `C:\Users\<you>\.dsh\mode-switch\modes.json`) by hand, or point `config.modesFile` elsewhere:

   ```json
   {
     "library": "C:/Users/you/my-skills",
     "target": "C:/Users/you/project/.dsh/skills",
     "modes": {
       "all":     { "label": "全部技能", "all": true },
       "writing": { "label": "写作",   "skills": ["academic-writing"] },
       "coding":  { "label": "开发",   "skills": ["debug-expert", "plan-review"] },
       "quiet":   { "label": "清空",   "skills": [] }
     }
   }
   ```

   - `library` — the source of truth for skill folders.
   - `target` — the directory DSH scans for workspace skills, normally `<workspace>/.dsh/skills`.
   - mode key is what the bridge receives; `label` is the display text; `all: true` selects every discovered skill; `skills: []` means “no managed skills”.
- `target` must not equal or sit inside `library`; the plugin refuses such a configuration to avoid deleting the library itself.
- a first-run setup additionally refuses a library that sits inside `target`; the configuration created by setup stores the library and target paths it was given.

3. Restart DSH once after installing. After that, switching reads the file on every request, so edits to `modes.json` appear without restarting DSH.

The plugin also ships [`modes.example.json`](./modes.example.json).

## Hub backend: this machine’s setup

The original personal setup is unchanged. It reads `D:\skills-hub\modes.json` and `skills.lock.json`, uses the `platforms.dsh.dir` target, and delegates the switch to `skillsync.py mode <name> --platform dsh --apply`. The `mode` subcommand accepts `--platform`, so the Claude platform settings in `modes.json` are untouched.

Optional config / env for this backend:

| Config key | Env | Default |
|---|---|---|
| `hub` | `DSH_MODE_HUB` | `D:\skills-hub` |
| `python` | `DSH_MODE_PYTHON` | `python` |

## Using the widget

The composer dock shows `模式 · <label>`. Click it:

- the list is deliberately narrow (about 300px, rendered in a fixed-position portal so no ancestor can clip it) and every row shows the mode's full declared set as `N 个技能`; the current mode gets a right-aligned `当前` badge and highlighted row. A mode is never labelled with an availability ratio: its skills are simply not linked while another mode is active. Only skills declared in a mode but absent from the library are mentioned (in the row tooltip);
- a `搜索模式…` box filters the list by label, key, and declared skill names (case-insensitive); `↑`/`↓`/`Home`/`End` move a roving focus through the filtered rows, `Tab` stays inside the dialog, `Enter`/`Space` activate the focused row, and `Escape` closes the panel (focus returns to the dock button; clicking outside leaves focus where you clicked);
- clicking the row applies the mode and shows `已切到「<label>」 · 下一轮模型调用生效`; for a configurable window (default 10 seconds, 3–120 seconds — see 设置 below) that dock note also offers `撤销`, which undoes the history step just recorded and switches straight back to the previously active mode (the picker itself stays closed); the pencil icon (right side of the row) opens the editor;
- with the `library` backend, clicking a row first asks `/preview` what the switch would do. If anything would be left untouched (`blocked` entries such as a real directory or a foreign link with the same name), the panel opens a `切换到「<label>」前需要确认` box listing those entries (and any `仍会链接` names) with `仍然切换` / `取消`; nothing is changed until `仍然切换` is pressed, and `取消` leaves the current mode and the target directory as they are. A switch with no blocked entries proceeds directly without an extra confirmation. If the host does not answer `/preview` (for example an older running host), the widget falls back to the normal switch; hub switches are unchanged;
- each row with the `library` backend has a `⋮⋮` drag handle. Dragging a mode onto another row reorders the list (drop on the top/bottom half of the row to insert before/after) and saves the new order immediately without switching the active mode; the summary then includes `调整了模式顺序`;
- below the list, `历史 (N)`, `设置`, `导入` and `导出` open the shared history, the undo-duration settings, the JSON import box, and the JSON export box;
  - **历史** keeps up to 10 steps shared by every window and browser tab — switches and saves (including reorder/delete/import/setup results), surviving page reloads and DSH restarts. The host stores it in `~/.dsh/mode-switch/history.json` (override with `config.historyFile` or `DSH_MODE_HISTORY_FILE`); a missing or damaged file is treated as empty history. `撤销一步` / `重做一步` at the top of the panel run the oldest undo or newest redo; a new switch or save clears the redo branch, and switching to the already-active mode is not recorded. This history stores mode definitions (skills, prompt, order) so a save can be undone after a reload, and those payloads stay on the host side — the public history view sent to the widget only carries id, kind, label, time and (for switches) the before/after mode keys. Other windows refresh through the host's change feed;
  - **设置** (`撤销设置`) holds `撤销按钮保留时长（秒）`, an integer between 3 and 120, default 10. `保存设置` validates and writes `~/.dsh/mode-switch/preferences.json` atomically (`config.prefsFile` / `DSH_MODE_PREFS_FILE` override) and broadcasts the change; a corrupt file falls back to 10. It only affects dock notes that appear after saving; history and redo are not affected;
  - **导出** produces `{ "format": "dsh-mode-switch/modes", "version": 1, "exportedAt": "...", "modes": { ... } }` without any machine paths (`library`, `target`); use `复制` or `下载 JSON`;
  - **导入** accepts that format or a plain `modes` object. `合并导入` overwrites same-key modes, keeps the rest, and appends new keys; `替换全部` replaces every mode with the imported set. Data is validated again by the host on save and can be undone from history;
- on narrow viewports (under 560px wide) the panel spans nearly the full width and the editor switches to a compact layout: the sidebar becomes a `选择要编辑的模式` dropdown above the fields followed by `上移当前模式` / `下移当前模式` buttons with 40px touch targets, the footer wraps, and text inputs use a 16px font (which also keeps mobile browsers from zooming on focus);
- the editor widens to about 620px (clamped to the viewport) and is only available with the `library` backend;
- the current mode is inferred from the actual target directory (links present), not stored in a second state file, so changes made from the CLI or by hand also show up;
- refresh happens on mount, on window focus and visibility change, immediately when the host's `/events` long-poll reports a new revision (another window, tab or the same page after an action), and every 15 seconds as a safety poll when the event feed is unavailable.

Inside the editor:

- **受管技能** is the skill set from the configured `library`; it supports filtering, `全选`/`全选筛选`, `清空`, clickable selected-skill chips, and per-category counts. Flat libraries (skills directly under `library`) are supported and shown under `未分类`;
- DSH built-in skills, plugin-bundled skills, and other sources are not part of these counts and are never changed by a mode switch; a short footer states this explicitly;
- `模式提示词（可选）` is collapsed until needed; when present it is appended from the next model call without rewriting history;
- the optional user-level section (`.agents\skills`) is separate from the managed library and must be enabled deliberately because other editors see the same directory;
- unsaved changes show a `未保存` badge and are protected when leaving the editor, switching modes, closing the panel, or pressing Escape;
- the mode list in the editor sidebar also supports dragging with `⋮⋮`; the selected row hides its skill count and shows `↑` / `↓` buttons (accessible names `上移 <label>` / `下移 <label>`) so the order can be changed without dragging, and `Alt+↑` / `Alt+↓` on the selected row do the same from the keyboard. Reordering there marks the editor as `未保存` and is persisted together with the mode edits when saving;
- the editor actions (**删除模式**, **复制模式**, **取消**, **保存修改**) sit in a sticky footer, so they stay visible without scrolling to the bottom; **复制模式** is shown when editing an existing mode, creates an unsaved copy named `<原名> 副本` and selects it in the sidebar. The copy carries `skills`, `agentsSkills`, `prompt` and `all` from the current editor contents and is only written to `modes.json` when you save;
- **保存修改** shows a diff summary (added / changed / removed modes / reordered), immediately re-applies the current mode, records a history step, and offers an `撤销` link in the dock note for the configured undo window (default 10 seconds). Saving a new mode stays in the detail view so the mode can be seen in the sidebar and edited further; saving an existing mode also keeps the detail view open. The delete button asks once for confirmation; undoing a save from the dock note or history reopens the list and restores the previous definitions and order.

**When does a switch take effect?** DSH rebuilds the skill registry from the target directory and the updated skill catalog becomes visible to the session on the next model call; the plugin's dock note says `下一轮模型调用生效`. A real-window check on DSH 0.3.0-rc.1 (library backend) showed the session's `<available_skills>` catalog replaced right after switching, in the same session, without restarting. The earlier snapshot stays in the conversation history and a new catalog message is appended, so switching back and forth adds messages; other DSH versions or providers may differ, and if the old catalog sticks, open a new session.

## Switching, context and prompt cache

Switching modes never discards context: the plugin only changes which skill links exist in the workspace and which prompt section it publishes. What it does to the prompt cache depends on how DeepSeek Harness (DSH) delivers the changed text. The following was verified against the DSH 0.3.0-rc.1 installation source and the DeepSeek adapter:

- **Skill catalog.** DSH's `dsh-tool-skill` carries the available-skills list as a session-persistent user message (`source.kind: "skill-catalog"`), not as the leading system prompt. When the skill set changes, DSH appends a new complete `<available_skills>` update message before the next model call ("The available skill catalog changed … replaces every earlier available-skills list"); the old catalog message stays in the history as a record.
- **Mode prompt.** The plugin contributes `systemPrompt.section` `dsh-mode-switch.prompt` (order 900). DSH's `dsh-system-prompt` updates published sections incrementally: a changed section is not rewritten into the old prefix; instead a system message ("The following replaces the earlier instructions from …") is appended. With `dsh-llm-deepseek` the `systemPromptUpdate: "in-history"` policy puts that update in the conversation history after the user/tool messages rather than merging it into the leading top-level system prompt.

Consequences inside a session on the DeepSeek adapter:

- switching does **not** lose context; earlier messages and the earlier system prefix remain a prefix, so the already cached prefix can still be reused;
- only the newly added tokens — the catalog-update message and/or the prompt-replacement message — need a fresh prefill; following calls can reuse the extended prefix again;
- prompt-only change ⇒ one appended system update; skill-only change ⇒ one appended catalog update; both changed ⇒ both messages; a switch where neither the skill set nor the prompt actually changed adds nothing;
- repeatedly switching back and forth accumulates these update messages, which grows the context and cost and can trigger compaction earlier.

**Boundary:** other providers or adapters that treat the system prompt as leading-only may invalidate more cache when the prompt section changes; DSH versions and adapters can differ in how they place these updates (check the adapter's `systemPromptUpdate` policy). Skill-catalog updates are separate from the system prompt, so a skills-only switch should not disturb the system prefix on any adapter.

## Configuration

`config` is the row config in the profile `cordis.patch.yml`:

```yaml
- id: dsh-mode-switch
  name: dsh-mode-switch
  config:
    backend: library        # auto | hub | library
    # modesFile: C:/Users/you/.dsh/mode-switch/modes.json
    # library: C:/Users/you/my-skills
    # target: C:/Users/you/project/.dsh/skills
    # hub: D:/skills-hub
    # python: python
```

Environment overrides: `DSH_MODE_MODES_FILE`, `DSH_MODE_LIBRARY`, `DSH_MODE_TARGET`, `DSH_MODE_HUB`, `DSH_MODE_PYTHON`, `DSH_MODE_HISTORY_FILE`, `DSH_MODE_PREFS_FILE`.

`config.historyFile` and `config.prefsFile` override where the shared undo history and the undo-duration preferences live; both default to files under `~/.dsh/mode-switch/` (see 历史 / 设置 above).

## Bridge API

Only same-origin loopback requests are accepted. Before anything else the route asks DSH’s `connection` service for the same admission decision the host uses (`connection.admit` / `connection.requestRejection`); missing admission fails closed.

| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/api/dsh-mode/list` | `{}` | `{ ok: true, data: state }` |
| POST | `/api/dsh-mode/switch` | `{ "mode": "writing" }` | `{ ok: true, data: state }` or `{ ok: false, code, message, output? }` |
| POST | `/api/dsh-mode/save` | `{ "modes": { ... } }` | library backend only; validates and writes definitions, then re-applies the current mode. Returns the fresh state (including `catalog`) |
| POST | `/api/dsh-mode/setup` | `{ "library": "...", "target": "...", "template": "categories" \| "all-empty" \| "all-only" }` | library backend only, first run with no modes file. Writes the new `modes.json` atomically (never overwrites; `409 already-configured`), returns the fresh state. Template defaults to `categories` |
| POST | `/api/dsh-mode/preview` | `{ "mode": "writing" }` | library backend only; read-only plan for the switch: `{ ok: true, data: { mode, label, add: [names], remove: [names], unchanged: [names], extraAdd, extraRemove, extraUnchanged, blocked: [reasons], warnings } }`. `add` lists only links that would really be created; `blocked` lists names that would be left alone and why. Never changes files. Hub backend returns `400 read-only`; an unknown mode returns `400` |
| POST | `/api/dsh-mode/history` | `{}` | `{ ok: true, data: { past: [{ id, kind, label, time, before?, after? }], future: [...], limit: 10 } }` — the public view; for switches `before`/`after` are mode keys (or `null`), save payloads are withheld |
| POST | `/api/dsh-mode/history/step` | `{ "direction": "undo" \\| "redo" }` | Runs one history step (oldest undo or newest redo) through the same serialized queue as switches; library undo/redo re-applies the affected mode and refreshes the skill catalog. Returns `{ ok: true, data: { state, history, entry, direction } }` — fresh state, the updated public history, and a summary of the step that ran; an empty stack returns `400` with `code: "empty-history"` |
| POST | `/api/dsh-mode/prefs` | `{}` or `{ "undoSeconds": 25 }` | Reading returns `{ ok: true, data: { undoSeconds, min: 3, max: 120 } }`; writing validates an integer 3–120 (a numeric string such as `"25"` is accepted, `null`/booleans/fractions are rejected with `400 bad-request`), writes `preferences.json` atomically and broadcasts to `/events` |
| POST | `/api/dsh-mode/events` | `{ "since": <revision>, "timeoutMs": 15000 }` | Long-poll for multi-window sync: when `since` equals the current revision the request is held up to `timeoutMs` (capped at 25 s) and woken early by any switch, save, setup, history step or preference change; resolves `{ ok: true, data: { version, changed } }`. `changed` is `true` when `since` is absent or stale. The plugin unloads pending polls cleanly |

State shape (both backends):

```json
{
  "backend": "library",
  "library": "...",
  "dir": "...",
  "total": 3,
  "selected": 1,
  "current": "writing",
  "modes": [
    { "key": "writing", "label": "写作", "count": 1, "selectedCount": 1, "missing": [], "unknown": [], "active": true, "all": false }
  ],
  "warnings": []
}
```

- before a library config exists, `list` returns a state with `"needsSetup": true`, empty `modes`, and a `setup` object `{ candidates: [{ library, count, categories, examples, preferred, derived, score }], templates, defaultTemplate, target, targetSource, defaultLibrary, recommended: { library, target, template } }`; the widget renders the setup guide from it, uses `targetSource` only to choose the hint text (`workspace` / `cwd` / `config` / `env`), and uses `recommended` for the 一键使用推荐配置 shortcut;
- the widget loads history once from `/history` and updates it from the `history` field returned by `/history/step`;
- mode names: 1–64 characters, no slash or backslash;
- switches are serialized per host to avoid double-click races;
- `reached: false` means the command ran but the final directory state does not match the requested mode (for example a foreign directory with the same name); `warnings` lists the blocked entries.

## Safety rules

The library backend only manages **links**:

- creation uses a directory junction on Windows and a directory symlink elsewhere;
- removal happens only when the target is a link and its `realpath` is inside the configured `library`;
- real directories, foreign links, and unmanaged skills are reported and left untouched;
- `target` cannot equal or be inside `library`;
- setup additionally refuses a library inside `target`, and writes only the modes file — never the target directory;
- no recursive deletion, no `fs.rm` with `recursive: true`.

The hub backend inherits `skillsync.py`’s rules: default dry-run, only managed junctions are removable, copy platforms refuse deletion.

## Development

```powershell
npm install          # once: React 18 devDependencies for the UI tests only
npm run check        # node --check on index.js, client.js and the UI test files
npm test             # Node test runner, in-process: library + setup suites
npm run test:ui      # React test-renderer UI regression suites
python -m py_compile D:\skills-hub\skillsync.py
```

`npm test` runs the dependency-free `test/library.test.mjs`, `test/setup.test.mjs` and `test/routes.test.mjs` suites in-process (`node --test --test-isolation=none`, so it also works in a restricted sandbox) against temporary library/target directories, with no DSH running. The library and setup suites cover switching, idempotent re-apply, foreign-link safety, target validation, save/reorder, first-run discovery (including following a link farm to its real library root and the workspace-aware default target), setup templates, setup safety rules, refusing to overwrite an existing config, and the read-only `previewLibraryMode` plan (add / remove / unchanged / blocked lists). `test/routes.test.mjs` mounts the real `apply()` against a fake Cordis context and exercises the HTTP handlers end to end: history persists across instances and undo/redo restores links or saved definitions, the 10-step cap and redo-branch clearing, `/prefs` validation and persistence (including damaged files), `/events` long-poll wake-ups on switch and preference changes, and the first-run `/setup` → `/switch` flow with a workspace-derived target and the `recommended` setup.

`npm run test:ui` runs the committed React 18 `react-test-renderer` suites under `test/ui/` (`editor.ui.test.cjs`, `drag.ui.test.cjs`, `extra.ui.test.cjs`, `polish.ui.test.cjs`) through the shared `test/ui/harness.cjs`, which stubs the host bridge and the React portal mount. Together they exercise the pill, switch list, preview-before-switch confirmation (blocked → `仍然切换` / `取消`, and the fallback when `/preview` is unavailable), create/edit flow, unsaved-change guard, save payload, save/switch undo, copy mode, drag and ↑/↓/Alt+arrow reordering, first-run setup (candidate list, derived hint, workspace target hint, template creation, one-click recommended setup), mode search, keyboard navigation/focus trap, multi-step history undo/redo from the history panel, import/export, and narrow-viewport layout. `polish.ui.test.cjs` drives the widget at a 360px-wide viewport: save settings (validation via the input, `保存设置` → `/prefs`), undo/redo through the shared history panel, the narrow editor with its `选择要编辑的模式` dropdown and touch-sized `上移当前模式` / `下移当前模式` buttons, and the recommended-setup shortcut. The harness emulates the host-side history (its `switch` / `save` replays are counted like real requests). They never touch the real `~/.dsh/mode-switch/` files; all state lives in in-memory fakes. `node_modules` is only needed for these UI suites and is ignored by git.

Additional manual tests that do not require DSH:

- `loadState(hub)` against the real hub — read-only;
- `loadLibraryState(config)` / `switchLibraryMode(config, mode)` against a temporary library and target; this covers create, idempotent re-apply, removal, foreign-directory preservation, and refusing to remove a link that points outside the library;
- a mock `ctx` with `inject` / `effect` / `get` captures the `webServer.register` routes and feeds mock requests to verify 200/400/401/403 behavior.

Tested on 2026-12-15 (Windows, DSH 0.3.0-rc.1): hub switch `atb` → 13 links, `全开` → 80 links; library backend create/remove/idempotent/foreign-link safety cases passed. Real DSH desktop window (library backend, after a restart so the new routes were loaded): switching 轻聊 → 论文写作 replaced the same session's `<available_skills>` catalog with the mode's 13 skills before the next model call; the dock note's `撤销` switched back; editor copy / arrow reorder / cancel-confirm behaved as described. A switch with a conflicting real directory opened the `/preview` confirmation box (`切换到「论文写作」前需要确认`, listing the blocked entry); `取消` left the mode and target untouched, and after removing the temporary directory the dock returned to the previous mode; the real `C:\Users\maomao\.dsh\mode-switch\modes.json` kept the same SHA-256 before and after. The `仍然切换` branch is covered by the UI suite. Version 0.3.0 adds persistent shared history, the undo-duration setting, `/events` multi-window sync, the recommended-setup shortcut and the narrow-editor layout; its 18 Node tests across three files and four UI suites pass. Restart DSH once after upgrading so the new host routes and the rebuilt client bundle are loaded.

## Uninstall

Remove the bundle with `plugin_manager remove_bundle` (or `dsh plugin remove`), then restart DSH. The plugin never deletes skill content; removing it leaves whatever links the last mode created in the target directory. Switch to the `all` mode first if you want every discovered skill linked before uninstalling.

## English summary

`dsh-mode-switch` adds a composer-dock mode picker. A mode is a named set of skills. The `library` backend takes a JSON file with `library`, `target`, and `modes` — created by first-run setup (with auto-discovery and starter templates) or edited in the widget — and manages links with Node only (junctions on Windows, symlinks elsewhere); it refuses to remove anything that is not a link into the library. The picker supports search, keyboard navigation, a persistent 10-step history with undo/redo shared across windows and reloads, a configurable undo-button duration, JSON import/export, and a compact narrow-screen layout with a dropdown-based editor. Before a library switch it asks the host for a read-only preview and shows an explicit confirmation when a same-named entry would be left untouched; first-run setup defaults the target to the current DSH workspace, recognizes a platform directory of links as a derived view of its real library, and offers a one-click recommended configuration. Other windows refresh immediately through the host's `/events` long-poll. The `hub` backend keeps the original `modes.json`/`skillsync.py` workflow. The switch affects the workspace skill directory; on DSH 0.3.0-rc.1 the new catalog arrives on the next model call of the same session as an appended `<available_skills>` update, and a changed mode prompt is appended as an in-history system update, so context is kept, the cached prefix is reused, and only the new update messages add cost (repeated switching accumulates them). Other versions may need a new session.
