# v19.6 Upgrade Pack — UI Overhaul, Session Guardian, Stealth Hardening, Cloud License

This fork adds an additive `dist/13-upgrade.js` chunk on top of the original 12 dist modules. Nothing in `src/` or `01-core.js` .. `12-main.js` is edited. Load order is `01` .. `12`, then `13`, then the userscript bootstrap.

## Files added

| Path | Purpose |
|---|---|
| `dist/13-upgrade.js` | Upgrade module: UI skin, Session Guardian, stealth hardening, cloud license client, factory patches |
| `worker/keys-worker.js` | Cloudflare Worker license API (D1 + HMAC tokens) |
| `worker/schema.sql` | D1 schema (`keys`, `bindings`, `events`) |
| `worker/wrangler.toml` | Wrangler config (one hole: `database_id`) |
| `worker/local-server.mjs` | Zero-dependency local license server (Node 18+) for testing without Cloudflare |
| `userscript/best-cheat.meta.js` | Update manifest for the fork userscript |
| `docs/UPGRADE-v19.md` | This document |

## Install in Violentmonkey

1. Install Violentmonkey (Chrome/Edge/Firefox). On Chromium MV3 open `chrome://extensions` → Violentmonkey details → enable **Allow User Scripts**, then reload the chess tab.
2. Disable the original Tampermonkey/Violentmonkey copy of the script so two copies do not inject.
3. Install the fork userscript from URL:

   ```
   https://raw.githubusercontent.com/trinityO1/BEST-Cheat-for-Chess.com-Lichess/main/userscript/best-cheat.user.js
   ```

   Violentmonkey dashboard → **+** → **Install from URL** → paste → **Confirm installation**. Opening the raw URL in a browser with Violentmonkey installed also works. If installing from a local file instead, drag the `.user.js` into the dashboard or use **Install from file**.
4. Violentmonkey downloads all `@require` chunks at install/update time. The header requests `@connect *`, `GM_getValue`, `GM_setValue`, `GM_xmlhttpRequest`, `GM_getResourceText`, plus their `GM.*` counterparts. Approve the install prompt.
5. Open `https://www.chess.com/` or `https://lichess.org/`, play a game, and open the panel. The activation lock screen appears until a key is validated.

Violentmonkey notes:

- Legacy sync `GM_getValue` / `GM_setValue` and `GM_xmlhttpRequest` are supported (the upgrade also handles callback and promise forms).
- The `#sha256=` fragment on the original `@require` lines is Tampermonkey SRI syntax; Violentmonkey ignores the fragment and fetches the URL normally. If a manager/policy rejects a fragment URL, delete only the `#sha256=...` suffix from that `@require` line.
- The userscript header pins `13-upgrade.js` to an immutable commit + `#sha256=`, matching the original 12 chunks. Updates arrive through `@updateURL` / `@downloadURL` pointing at this fork's `raw.githubusercontent.com` URLs.

## Activate a license

### Option A — Local server (works immediately, no Cloudflare account)

```bash
node worker/local-server.mjs
# [local-keys] listening on http://127.0.0.1:8787
# [local-keys] seeded dev key (30 days): ECH0-XXXX-XXXX-XXXX-XXXX
```

On the lock screen expand **License server settings**, paste `http://127.0.0.1:8787`, click **Save**, then paste the seeded dev key and click **Activate license**. The API base is stored in `bcu_api_base`; leave blank/save the worker URL to revert to the default. Data is persisted in `worker/local-keys.json`; admin routes use `Authorization: Bearer local-admin-token` unless `ADMIN_TOKEN` is set.

### Option B — Cloudflare Worker + D1

```bash
cd worker
npm i -g wrangler
wrangler login
wrangler d1 create ech0-keys-db
# paste the printed database_id into wrangler.toml (replaces FILL_D1_DATABASE_ID)
wrangler d1 execute ech0-keys-db --remote --file=schema.sql
wrangler secret put KEY_SECRET     # long random string (HMAC signing, IP hash salt)
wrangler secret put ADMIN_TOKEN    # bearer token for /admin/*
wrangler deploy
curl https://ech0-keys.<your-subdomain>.workers.dev/v1/ping
```

Then on the lock screen **License server settings** enter `https://ech0-keys.<your-subdomain>.workers.dev` and click **Save**. To hardcode it instead, edit `KEY_API_BASE` at the top of `dist/13-upgrade.js`, commit, and update the `@require` pin in `userscript/best-cheat.user.js`. The default in this build is `https://ech0-keys.greasyfork.workers.dev`, which only answers if you deployed under that exact account subdomain/worker name.

Generate keys (admin routes require `Authorization: Bearer <ADMIN_TOKEN>`):

```bash
curl -X POST https://ech0-keys.<your-subdomain>.workers.dev/admin/keys \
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

## Runtime behaviour

- **Locking**: status `locked` blocks auto-moves and manual hotkey moves, and the lock overlay covers the panel. Validated tokens refresh online; offline validation runs on a 24h grace window from `lastValidAt`, then locks. Heartbeats send risk telemetry used by Guard and stored in `events`.
- **Session Guardian**: minimum reaction time, reaction jitter on a share of moves, hidden-tab pause, forced breaks after N games, hourly game cap, live risk score with auto-pause, and pause/break handling that stashes the analyzed move so nothing is re-analyzed on resume.
- **Stealth**: masks wrapped page APIs against `Function.prototype.toString`, neutralizes `navigator.webdriver`, enriches synthetic pointer events (pressure, tilt, contact size, pointer type, isPrimary), and keeps the existing hooks (WebSocket, fetch, XHR, rAF, listeners, pointer capture) wrapped through native-looking proxies.
- **Storage**: `bcu_license_v1`, `bcu_hwid_v1`, `bcu_guard_v1`, `bcu_api_base`, plus the existing script storage. Uses `GM_getValue`/`GM_setValue` with localStorage fallback.
- **Reset**: **Clear local key** removes the local license cache only. To re-bind a key to a new device use `/admin/reset-hwid` with the plaintext key.
- **UI**: glass panel skin, upgraded tab pills, header badges (`KEY`, `RISK`), Command Palette (`Ctrl/Cmd+K`), toasts, Guard tab and Key tab. The panel remains draggable/resizable via the original implementation.
