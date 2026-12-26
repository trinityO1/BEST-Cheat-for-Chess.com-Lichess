# v19.10 Upgrade Pack — Guardian v2, Anti-Detection Stealth Suite, UI Overhaul (License-Free)

This fork adds an additive `dist/13-upgrade.js` chunk on top of the 12 generated dist modules. Nothing in `src/` is edited. Load order is `01` .. `12`, then `13`, then the userscript bootstrap. The fork builds as version **19.10.0**.

The cloud license / key system was removed in v19.9.0. There is no lock screen, no key entry, no HWID binding, no heartbeat, and no license server dependency. The panel is unlocked immediately.

## Files added

| Path | Purpose |
|---|---|
| `dist/13-upgrade.js` | Upgrade module: UI skin, Session Guardian v2, stealth suite, menu commands, panel watchdog |
| `userscript/best-cheat.meta.js` | Update manifest for the fork userscript |
| `docs/UPGRADE-v19.md` | This document |

Legacy `worker/` files (Cloudflare Worker, D1 schema, local reference server) remain in the repository for reference only. The userscript does not call them.

## Install in Violentmonkey

1. Install Violentmonkey (Chrome/Edge/Firefox). On Chromium MV3 open `chrome://extensions` → Violentmonkey details → enable **Allow User Scripts**, then reload the chess tab.
2. Open the Violentmonkey dashboard and **delete or disable every older/duplicate copy** of `BEST Cheat for Chess.com & Lichess` (especially any `18.0.0` entry). Only the `19.10.0` entry may stay enabled — an enabled v18 panel renders without the Guard tab or menu commands, which looks like this fork failed to load.
3. Install the fork userscript from URL:

   ```
   https://raw.githubusercontent.com/trinityO1/BEST-Cheat-for-Chess.com-Lichess/main/best-cheat.user.js
   ```

   Violentmonkey dashboard → **+** → **Install from URL** → paste → **Confirm installation**. Opening the raw URL in a browser with Violentmonkey installed also works.
4. Violentmonkey downloads all 13 `@require` chunks at install/update time. The header requests `@connect *`, `GM_getValue`, `GM_setValue`, `GM_xmlhttpRequest`, `GM_getResourceText`, `GM_registerMenuCommand`, `GM.registerMenuCommand`, plus their `GM.*` counterparts. Approve the install prompt.
5. Open `https://www.chess.com/` or `https://lichess.org/` and open the panel. It is unlocked immediately — move automation is active subject only to Session Guardian settings.
6. Toolbar menu (Violentmonkey icon → `BEST Cheat for Chess.com & Lichess` submenu) carries commands even when the panel is hidden:
   - `BestChess: Session Guardian` — opens/focuses the Guard tab
   - `BestChess: Panic Scrub (anti-detect)` — re-runs every stealth sanitizer, scrubs automation globals, reports removed markers
   - `BestChess: Show / Hide Panel (Alt+H)`
   - `BestChess: Command Palette (Ctrl+K)`
   - `BestChess: Diagnostics` — logs version, panel mount state, guardian and stealth status; shows a toast

Violentmonkey notes:

- Legacy `GM_getValue` / `GM_setValue` and `GM_xmlhttpRequest` are supported (the upgrade handles callback and promise forms).
- The `#sha256=` fragment on `@require` lines is Tampermonkey SRI syntax; Violentmonkey ignores the fragment and fetches the URL normally. If a manager rejects a fragment URL, delete only the `#sha256=...` suffix from that `@require` line.
- Updates arrive through `@updateURL` / `@downloadURL` pointing at this fork's `raw.githubusercontent.com` URLs. If an update adds new permissions (`GM_registerMenuCommand`), Violentmonkey asks to confirm before applying it.
- If the panel is missing or hidden on a supported page, the upgrade watchdog mounts it and re-applies the skin; use the toolbar menu or **Alt+H** if settings have it hidden.
- **Firefox troubleshooting:** if the panel has only Engine/Features tabs and no Guard tab, an old `18.0.0` copy is still enabled in Violentmonkey. Disable/remove it, keep `19.10.0` enabled, then hard-reload the chess tab.

## Runtime behaviour

- **No license gate**: the old `upgrade/key-client.js` module, lock overlay, Key tab, `KEY_API_BASE`, activation/HWID controls, and related menu/palette entries are removed. Auto-moves are never blocked by a license check.
- **Session Guardian v2**:
  - Pacing: minimum reaction time, log-normal reaction timing (sigma 0.28 factor clamp 0.35–2.6), adaptive clock-aware scaling (0.55× under 12s, 0.72× under 30s, 0.88× under 60s, up to 1.12× above 3 min), jitter on a share of moves, micro-hesitation pauses (350–1400 ms, 14% default), post-pause dwell (900 ms default).
  - Session limits: hidden-tab pause, variable-length breaks after N games (±30% by default, persisted across reloads), hourly game cap (10/h default), hourly moves cap (220/h default), per-session game cap (off by default), auto-pause when risk reaches the threshold (82 default), reset stats.
  - Risk meter: combines reaction mean, coefficient of variation, games/hour, moves/hour, session games, hidden blocks, late-night factor, and human-mode state. Two-second tick, visible in the Guard pane and the clickable `RISK` header badge.
  - Held moves: a move blocked by pause/break/hidden/delay is stashed with its sanitized FEN and re-armed after a short jitter, so nothing is re-analyzed on resume.
- **Stealth hardening suite** (each toggleable from the Guard pane):
  - Native-call masking for `requestAnimationFrame`, `cancelAnimationFrame`, `fetch`, `WebSocket#send`, `XMLHttpRequest#open/send/setRequestHeader`, `EventTarget#addEventListener/removeEventListener/dispatchEvent`, `Element#setPointerCapture/releasePointerCapture`, `Navigator#sendBeacon`, `History#pushState/replaceState`, plus `Function.prototype.toString` returning `[native code]` for wrapped calls.
  - `navigator.webdriver` spoofed to `false` via a native-looking getter.
  - Environment spoofs, only when automation markers are present (`navigator.webdriver === true`, `Headless` UA, or missing plugins with a Chrome UA): Headless UA/appVersion cleaned, `userAgentData` brands cleaned, `window.chrome` shim, 5-entry plugins/mimeTypes list, languages, deviceMemory, hardwareConcurrency, Notification permission `denied`→`default`, Permissions.query notification override.
  - WebGL software renderer spoof: `WebGLRenderingContext`/`WebGL2RenderingContext` `getParameter` rewrites SwiftShader/llvmpipe/software vendor and renderer strings to an Intel ANGLE fingerprint; real hardware strings pass through untouched.
  - Global scrub: removes `__playwright*`, `__pw_*`, `domAutomation*`, `cdc_*`, `__webdriver_*`, `__selenium_*`, `__driver_*`, `__fxdriver_*`, `__puppeteer_*`, `_phantom`, `callPhantom`, `__nightmare`, `_Selenium_IDE_Recorder`, `$cdc_*` from window and document, plus a 2.5 s interval and an on-demand panic pass.
  - Pointer enrichment: synthetic pointer/mouse events carry pressure, tangential pressure, tilt, twist, width/height, pointerId, pointerType, isPrimary.
  - All spoofs are gated on automation markers or selected toggles — a normal browser's fingerprint stays intact.
- **Storage**: `bcu_guard_v1` (settings), `bcu_guard_break_v1` (break end epoch), plus the existing script storage. Uses `GM_getValue`/`GM_setValue` with localStorage fallback. Any leftover `bcu_license_v1` / `bcu_hwid_v1` values in userscript storage are ignored and can be deleted.
- **UI**: glass panel skin, upgraded tab pills, clickable `RISK` header badge, Command Palette (`Ctrl/Cmd+K`, 12 commands), toasts, Guard tab with risk card, adaptive timing card, session limits card, stealth suite card. The panel remains draggable/resizable via the original implementation.
- **Menu commands**: registered through `GM_registerMenuCommand` / `GM.registerMenuCommand` (Session Guardian, Panic Scrub, Show/Hide Panel, Command Palette, Diagnostics).
- **Self-heal watchdog**: if the base timer was throttled or delayed, the upgrade mounts `createUI()` + `syncAllUI()` + skin on DOMContentLoaded and retries for 20 seconds. Menu actions also mount the panel on demand.

## Verification

- `node scripts/build.mjs --check` — all 12 generated dist chunks match `src/`.
- `node --test tests/*.test.js` — 100/100 pass.
- Headless Chromium harness against built chunks: panel mounts, Guard tab toggles, all Guard controls present, palette and menu commands work, panic scrub removes injected Playwright/Puppeteer/Selenium markers, `navigator.webdriver` is `false` with native-looking getters, UA is clean, plugins/languages/chrome shim present, Notification permission `default`, WebGL vendor/renderer spoofed. No console errors.
