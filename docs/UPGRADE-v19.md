# v19.8 Upgrade Pack — UI Overhaul, Session Guardian, Stealth Hardening, Cloud License (Always Online)

This fork adds an additive `dist/13-upgrade.js` chunk on top of the 12 generated dist modules. Nothing in `src/` is edited. Load order is `01` .. `12`, then `13`, then the userscript bootstrap. The fork builds as version **19.8.0**.

## Files added

| Path | Purpose |
|---|---|
| `dist/13-upgrade.js` | Upgrade module: UI skin, Session Guardian, stealth hardening, always-online cloud license client |
| `worker/keys-worker.js` | Cloudflare Worker license API (D1 + HMAC tokens) |
| `worker/schema.sql` | D1 schema (`keys`, `bindings`, `events`) |
| `worker/wrangler.toml` | Reference Wrangler config (replace the `database_id` hole) |
| `worker/local-server.mjs` | Zero-dependency local license server for development only (the client no longer accepts a local URL) |
| `userscript/best-cheat.meta.js` | Update manifest for the fork userscript |
| `docs/UPGRADE-v19.md` | This document |

## Install in Violentmonkey

1. Install Violentmonkey (Chrome/Edge/Firefox). On Chromium MV3 open `chrome://extensions` → Violentmonkey details → enable **Allow User Scripts**, then reload the chess tab.
2. Open the Violentmonkey dashboard and **delete or disable every older/duplicate copy** of `BEST Cheat for Chess.com & Lichess` (especially any `18.0.0` entry). Only the `19.8.0` entry may stay enabled — an enabled v18 panel renders without the lock screen, Guard tab, Key tab, or menu commands, which looks like this fork failed to load.
3. Install the fork userscript from URL:

   ```
   https://raw.githubusercontent.com/trinityO1/BEST-Cheat-for-Chess.com-Lichess/main/best-cheat.user.js
   ```

   Violentmonkey dashboard → **+** → **Install from URL** → paste → **Confirm installation**. Opening the raw URL in a browser with Violentmonkey installed also works.
4. Violentmonkey downloads all 13 `@require` chunks at install/update time. The header requests `@connect *`, `GM_getValue`, `GM_setValue`, `GM_xmlhttpRequest`, `GM_getResourceText`, `GM_registerMenuCommand`, `GM.registerMenuCommand`, plus their `GM.*` counterparts. Approve the install prompt.
5. Open `https://www.chess.com/` or `https://lichess.org/` and open the panel. The activation lock screen appears until a key is validated online.
6. Toolbar menu (Violentmonkey icon → `BEST Cheat for Chess.com & Lichess` submenu) now carries commands even when the panel is hidden:
   - `BestChess: Cloud License` — opens/focuses the Key tab
   - `BestChess: Session Guardian` — opens/focuses the Guard tab
   - `BestChess: Show / Hide Panel (Alt+H)`
   - `BestChess: Command Palette (Ctrl+K)`
   - `BestChess: Re-verify License`
   - `BestChess: Copy HWID`
   - `BestChess: Diagnostics` — logs version, panel mount state, license state and HWID to console and shows a toast

Violentmonkey notes:

- Legacy `GM_getValue` / `GM_setValue` and `GM_xmlhttpRequest` are supported (the upgrade handles callback and promise forms).
- The `#sha256=` fragment on `@require` lines is Tampermonkey SRI syntax; Violentmonkey ignores the fragment and fetches the URL normally. If a manager rejects a fragment URL, delete only the `#sha256=...` suffix from that `@require` line.
- Updates arrive through `@updateURL` / `@downloadURL` pointing at this fork's `raw.githubusercontent.com` URLs. If an update adds new permissions (`GM_registerMenuCommand`), Violentmonkey asks to confirm before applying it.
- If the panel is missing or hidden on a supported page, the upgrade watchdog mounts it and re-applies the skin; use the toolbar menu or **Alt+H** if settings have it hidden.
- **Firefox troubleshooting:** if the panel has only Engine/Features tabs and no lock screen, an old `18.0.0` copy is still enabled in Violentmonkey. Disable/remove it, keep `19.8.0` enabled, then hard-reload the chess tab.

## License server — always online

The live worker is hardcoded in `KEY_API_BASE` at the top of `dist/13-upgrade.js`:

```
https://ech0-keys.universal-badge.workers.dev
```

Properties:

- No runtime server URL setting, no local server fallback, no offline grace.
- On startup the stored token is validated with `POST /v1/validate`.
- Every 60 seconds a `POST /v1/heartbeat` runs (sends risk score and move count to the worker).
- Returning to the tab triggers a heartbeat if the last check is older than 15 seconds; `online` triggers a heartbeat; `offline` locks instantly.
- Any network error, network loss, 5xx, revoked key, expired token, or HWID mismatch leaves the panel `locked`, which blocks auto-moves and manual hotkey moves and covers the panel with the activation overlay.
- Re-activation requires the `ECH0-XXXX-XXXX-XXXX-XXXX` key on the lock screen.

### Admin API

All admin routes require `Authorization: Bearer <ADMIN_TOKEN>`.

```bash
BASE=https://ech0-keys.universal-badge.workers.dev
curl $BASE/v1/ping
curl -X POST $BASE/admin/keys \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"count":5,"plan":"pro","days":30,"maxHwids":1,"note":"batch-1"}'
```

| Method | Route | Body | Purpose |
|---|---|---|---|
| POST | `/admin/keys` | `{count, plan, days, maxHwids, note}` | Generate keys (`days: 0` = never expires) |
| GET | `/admin/keys?limit=50` | — | List keys with bound HWIDs |
| POST | `/admin/revoke` | `{key}` | Ban key |
| POST | `/admin/unrevoke` | `{key}` | Lift ban |
| POST | `/admin/reset-hwid` | `{key}` | Clear HWID bindings |
| POST | `/admin/extend` | `{key, days}` | Set/extend expiry |

Client routes: `GET /v1/ping`, `POST /v1/activate`, `POST /v1/validate`, `POST /v1/heartbeat`. Keys look like `ECH0-XXXX-XXXX-XXXX-XXXX`; only their SHA-256 hash is stored in D1.

### Redeploying the worker (new Cloudflare account, new URL)

```bash
cd worker
npx wrangler login
npx wrangler d1 create ech0-keys-db        # paste database_id into wrangler.toml
npx wrangler d1 execute ech0-keys-db --remote --file=schema.sql
npx wrangler secret put KEY_SECRET         # long random string (HMAC signing, IP hash salt)
npx wrangler secret put ADMIN_TOKEN        # bearer token for /admin/*
npx wrangler deploy
```

Then update `KEY_API_BASE` in `dist/13-upgrade.js`, rebuild/commit, and repin the `@require` block in `userscript/best-cheat.user.js` to the new commit with fresh `#sha256=` hashes. The client does not expose a runtime override.

## Runtime behaviour

- **Locking**: status `locked` blocks auto-moves and manual hotkey moves, and the lock overlay covers the panel. Status `valid` lasts only while the server keeps confirming it.
- **Session Guardian**: minimum reaction time, reaction jitter on a share of moves, hidden-tab pause, forced breaks after N games, hourly game cap, live risk score with auto-pause, and pause/break handling that stashes the analyzed move so nothing is re-analyzed on resume.
- **Stealth**: masks wrapped page APIs against `Function.prototype.toString`, neutralizes `navigator.webdriver`, enriches synthetic pointer events (pressure, tilt, contact size, pointer type, isPrimary), and keeps WebSocket, fetch, XHR, rAF, listener, and pointer-capture wrappers behind native-looking proxies.
- **Storage**: `bcu_license_v1`, `bcu_hwid_v1`, `bcu_guard_v1`, plus the existing script storage. Uses `GM_getValue`/`GM_setValue` with localStorage fallback. Any stale `bcu_api_base` value is ignored.
- **Reset**: **Clear local key** removes the local license cache only. To re-bind a key to a new device use `/admin/reset-hwid` with the plaintext key.
- **UI**: glass panel skin, upgraded tab pills, header badges (`KEY`, `RISK`), Command Palette (`Ctrl/Cmd+K`), toasts, Guard tab and Key tab. The panel remains draggable/resizable via the original implementation.
- **Menu commands**: registered through `GM_registerMenuCommand` / `GM.registerMenuCommand` (Cloud License, Session Guardian, Show/Hide Panel, Command Palette, Re-verify License, Copy HWID, Diagnostics).
- **Self-heal watchdog**: if the base timer was throttled or delayed, the upgrade mounts `createUI()` + `syncAllUI()` + skin on DOMContentLoaded and retries for 20 seconds. Menu actions also mount the panel on demand.
