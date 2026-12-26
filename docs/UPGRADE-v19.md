# v19.9 Upgrade Pack — UI Overhaul, Session Guardian, Stealth Hardening (License-Free)

This fork adds an additive `dist/13-upgrade.js` chunk on top of the 12 generated dist modules. Nothing in `src/` is edited. Load order is `01` .. `12`, then `13`, then the userscript bootstrap. The fork builds as version **19.9.0**.

The cloud license / key system was removed in v19.9.0. There is no lock screen, no key entry, no HWID binding, no heartbeat, and no license server dependency. The panel is unlocked immediately.

## Files added

| Path | Purpose |
|---|---|
| `dist/13-upgrade.js` | Upgrade module: UI skin, Session Guardian, stealth hardening, menu commands, panel watchdog |
| `userscript/best-cheat.meta.js` | Update manifest for the fork userscript |
| `docs/UPGRADE-v19.md` | This document |

Legacy `worker/` files (Cloudflare Worker, D1 schema, local reference server) remain in the repository for reference only. The userscript does not call them.

## Install in Violentmonkey

1. Install Violentmonkey (Chrome/Edge/Firefox). On Chromium MV3 open `chrome://extensions` → Violentmonkey details → enable **Allow User Scripts**, then reload the chess tab.
2. Open the Violentmonkey dashboard and **delete or disable every older/duplicate copy** of `BEST Cheat for Chess.com & Lichess` (especially any `18.0.0` entry). Only the `19.9.0` entry may stay enabled — an enabled v18 panel renders without the Guard tab or menu commands, which looks like this fork failed to load.
3. Install the fork userscript from URL:

   ```
   https://raw.githubusercontent.com/trinityO1/BEST-Cheat-for-Chess.com-Lichess/main/best-cheat.user.js
   ```

   Violentmonkey dashboard → **+** → **Install from URL** → paste → **Confirm installation**. Opening the raw URL in a browser with Violentmonkey installed also works.
4. Violentmonkey downloads all 13 `@require` chunks at install/update time. The header requests `@connect *`, `GM_getValue`, `GM_setValue`, `GM_xmlhttpRequest`, `GM_getResourceText`, `GM_registerMenuCommand`, `GM.registerMenuCommand`, plus their `GM.*` counterparts. Approve the install prompt.
5. Open `https://www.chess.com/` or `https://lichess.org/` and open the panel. It is unlocked immediately — move automation is active subject only to Session Guardian settings.
6. Toolbar menu (Violentmonkey icon → `BEST Cheat for Chess.com & Lichess` submenu) carries commands even when the panel is hidden:
   - `BestChess: Session Guardian` — opens/focuses the Guard tab
   - `BestChess: Show / Hide Panel (Alt+H)`
   - `BestChess: Command Palette (Ctrl+K)`
   - `BestChess: Diagnostics` — logs version and panel mount state to console and shows a toast

Violentmonkey notes:

- Legacy `GM_getValue` / `GM_setValue` and `GM_xmlhttpRequest` are supported (the upgrade handles callback and promise forms).
- The `#sha256=` fragment on `@require` lines is Tampermonkey SRI syntax; Violentmonkey ignores the fragment and fetches the URL normally. If a manager rejects a fragment URL, delete only the `#sha256=...` suffix from that `@require` line.
- Updates arrive through `@updateURL` / `@downloadURL` pointing at this fork's `raw.githubusercontent.com` URLs. If an update adds new permissions (`GM_registerMenuCommand`), Violentmonkey asks to confirm before applying it.
- If the panel is missing or hidden on a supported page, the upgrade watchdog mounts it and re-applies the skin; use the toolbar menu or **Alt+H** if settings have it hidden.
- **Firefox troubleshooting:** if the panel has only Engine/Features tabs and no Guard tab, an old `18.0.0` copy is still enabled in Violentmonkey. Disable/remove it, keep `19.9.0` enabled, then hard-reload the chess tab.

## Runtime behaviour

- **No license gate**: the old `upgrade/key-client.js` module, lock overlay, Key tab, `KEY_API_BASE`, activation/HWID controls, and related menu/palette entries are removed. Auto-moves are never blocked by a license check.
- **Session Guardian**: minimum reaction time, reaction jitter on a share of moves, hidden-tab pause, forced breaks after N games, hourly game cap, live risk score with auto-pause, and pause/break handling that stashes the analyzed move so nothing is re-analyzed on resume.
- **Stealth**: masks wrapped page APIs against `Function.prototype.toString`, neutralizes `navigator.webdriver`, enriches synthetic pointer events (pressure, tilt, contact size, pointer type, isPrimary), and keeps WebSocket, fetch, XHR, rAF, listener, and pointer-capture wrappers behind native-looking proxies.
- **Storage**: `bcu_guard_v1` plus the existing script storage. Uses `GM_getValue`/`GM_setValue` with localStorage fallback. Any leftover `bcu_license_v1` / `bcu_hwid_v1` values in userscript storage are ignored and can be deleted.
- **UI**: glass panel skin, upgraded tab pills, `RISK` header badge, Command Palette (`Ctrl/Cmd+K`), toasts, Guard tab. The panel remains draggable/resizable via the original implementation.
- **Menu commands**: registered through `GM_registerMenuCommand` / `GM.registerMenuCommand` (Session Guardian, Show/Hide Panel, Command Palette, Diagnostics).
- **Self-heal watchdog**: if the base timer was throttled or delayed, the upgrade mounts `createUI()` + `syncAllUI()` + skin on DOMContentLoaded and retries for 20 seconds. Menu actions also mount the panel on demand.
