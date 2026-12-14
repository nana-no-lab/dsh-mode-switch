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
# Or from the published package:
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

2. Create `~/.dsh/mode-switch/modes.json` (Windows: `C:\Users\<you>\.dsh\mode-switch\modes.json`) or point `config.modesFile` elsewhere:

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
- clicking the row applies the mode and shows `已切到「<label>」 · 下一轮模型调用生效`; the pencil icon (right side of the row) opens the editor;
- each row with the `library` backend has a `⋮⋮` drag handle. Dragging a mode onto another row reorders the list (drop on the top/bottom half of the row to insert before/after) and saves the new order immediately without switching the active mode; the summary then includes `调整了模式顺序`;
- the editor widens to about 620px (clamped to the viewport) and is only available with the `library` backend;
- the current mode is inferred from the actual target directory (links present), not stored in a second state file, so changes made from the CLI or by hand also show up;
- refresh happens on mount, on window focus, and every 15 seconds.

Inside the editor:

- **受管技能** is the skill set from the configured `library`; it supports filtering, `全选`/`全选筛选`, `清空`, clickable selected-skill chips, and per-category counts. Flat libraries (skills directly under `library`) are supported and shown under `未分类`;
- DSH built-in skills, plugin-bundled skills, and other sources are not part of these counts and are never changed by a mode switch; a short footer states this explicitly;
- `模式提示词（可选）` is collapsed until needed; when present it is appended from the next model call without rewriting history;
- the optional user-level section (`.agents\skills`) is separate from the managed library and must be enabled deliberately because other editors see the same directory;
- unsaved changes show a `未保存` badge and are protected when leaving the editor, switching modes, closing the panel, or pressing Escape;
- the mode list in the editor sidebar also supports dragging with `⋮⋮`. Reordering there marks the editor as `未保存` and is persisted together with the mode edits when saving;
- the editor actions (**删除模式**, **取消**, **保存修改**) sit in a sticky footer, so they stay visible without scrolling to the bottom;
- **保存修改** shows a diff summary (added / changed / removed modes / reordered), immediately re-applies the current mode, and offers a 6-second `撤销` link in the dock note. Saving a new mode stays in the detail view so the mode can be seen in the sidebar and edited further; saving an existing mode also keeps the detail view open. The delete button asks once for confirmation; `撤销` reopens the list and restores the previous order.

**When does a switch take effect?** DSH skill registries and the model-visible skill catalog are rebuilt from the target directory. In testing on DSH 0.3.0-rc.1 the catalog refreshed on the next model step; the conservative rule is to open a new session, because an already-rendered turn may still hold the previous snapshot. The plugin says “新开会话生效” as the safe instruction.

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

Environment overrides: `DSH_MODE_MODES_FILE`, `DSH_MODE_LIBRARY`, `DSH_MODE_TARGET`, `DSH_MODE_HUB`, `DSH_MODE_PYTHON`.

## Bridge API

Only same-origin loopback requests are accepted. Before anything else the route asks DSH’s `connection` service for the same admission decision the host uses (`connection.admit` / `connection.requestRejection`); missing admission fails closed.

| Method | Path | Body | Result |
|---|---|---|---|
| POST | `/api/dsh-mode/list` | `{}` | `{ ok: true, data: state }` |
| POST | `/api/dsh-mode/switch` | `{ "mode": "writing" }` | `{ ok: true, data: state }` or `{ ok: false, code, message, output? }` |
| POST | `/api/dsh-mode/save` | `{ "modes": { ... } }` | library backend only; validates and writes definitions, then re-applies the current mode. Returns the fresh state (including `catalog`) |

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

- mode names: 1–64 characters, no slash or backslash;
- switches are serialized per host to avoid double-click races;
- `reached: false` means the command ran but the final directory state does not match the requested mode (for example a foreign directory with the same name); `warnings` lists the blocked entries.

## Safety rules

The library backend only manages **links**:

- creation uses a directory junction on Windows and a directory symlink elsewhere;
- removal happens only when the target is a link and its `realpath` is inside the configured `library`;
- real directories, foreign links, and unmanaged skills are reported and left untouched;
- `target` cannot equal or be inside `library`;
- no recursive deletion, no `fs.rm` with `recursive: true`.

The hub backend inherits `skillsync.py`’s rules: default dry-run, only managed junctions are removable, copy platforms refuse deletion.

## Development

```powershell
npm run check
npm test
python -m py_compile D:\skills-hub\skillsync.py
```

`npm test` runs the dependency-free `test/library.test.mjs` suite with Node's built-in test runner (temporary library/target directories; covers switching, idempotent re-apply, foreign-link safety, target validation, and save/reorder). CI runs it on Node 22.

Additional manual tests that do not require DSH:

- `loadState(hub)` against the real hub — read-only;
- `loadLibraryState(config)` / `switchLibraryMode(config, mode)` against a temporary library and target; this covers create, idempotent re-apply, removal, foreign-directory preservation, and refusing to remove a link that points outside the library;
- a mock `ctx` with `inject` / `effect` / `get` can capture the three `webServer.register` routes and feed mock requests to verify 200/400/401/403 behavior;
- a React 18 `react-test-renderer` harness exercises the pill, switch list, create/edit flow, unsaved-change guard, save payload, and undo.

Tested on 2026-12-15 (Windows, DSH 0.3.0-rc.1): hub switch `atb` → 13 links, `全开` → 80 links; library backend create/remove/idempotent/foreign-link safety cases passed.

## Uninstall

Remove the bundle with `plugin_manager remove_bundle` (or `dsh plugin remove`), then restart DSH. The plugin never deletes skill content; removing it leaves whatever links the last mode created in the target directory. Switch to the `all` mode first if you want every discovered skill linked before uninstalling.

## English summary

`dsh-mode-switch` adds a composer-dock mode picker. A mode is a named set of skills. The `library` backend takes a JSON file with `library`, `target`, and `modes`, and manages links with Node only (junctions on Windows, symlinks elsewhere); it refuses to remove anything that is not a link into the library. The `hub` backend keeps the original `skills.json`/`skillsync.py` workflow. The switch affects the workspace skill directory; for a running session, open a new session if the current one still shows the old catalog.
