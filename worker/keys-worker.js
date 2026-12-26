// ============================================================================
// BEST Cheat v19 — Cloud License Worker (Cloudflare Workers + D1)
// Routes:
//   GET  /v1/ping
//   POST /v1/activate       { key, hwid, version }
//   POST /v1/validate       { token, hwid, version }
//   POST /v1/heartbeat      { token, hwid, version, risk?, moves? }
//   POST /admin/keys        { count, plan, days, maxHwids, note }   (Bearer ADMIN_TOKEN)
//   GET  /admin/keys?limit=50                                       (Bearer ADMIN_TOKEN)
//   POST /admin/revoke      { key }
//   POST /admin/unrevoke    { key }
//   POST /admin/reset-hwid  { key }
//   POST /admin/extend      { key, days }
// Bindings: env.DB (D1), env.KEY_SECRET (HMAC), env.ADMIN_TOKEN (admin bearer)
// ============================================================================

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const RENEW_BELOW_MS = 6 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_FAILS = 30;
const MAX_BODY_BYTES = 8192;
const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const enc = new TextEncoder();

function corsHeaders() {
    return {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400"
    };
}

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            ...corsHeaders()
        }
    });
}

function fail(error, status = 400, extra = {}) {
    return json({ ok: false, error, ...extra }, status);
}

async function readJson(request) {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) throw new Error("body_too_large");
    if (!text) return {};
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("bad_json");
    return parsed;
}

function clampInt(raw, lo, hi, fallback) {
    if (raw === null || raw === undefined || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, Math.round(n)));
}

function normalizeKey(raw) {
    return String(raw || "").trim().toUpperCase().replace(/\s+/g, "");
}

function canonKey(raw) {
    return normalizeKey(raw).replace(/[^A-Z0-9]/g, "");
}

function isKeyShape(canon) {
    return /^ECH0[A-Z0-9]{16}$/.test(canon);
}

function toHex(buf) {
    const bytes = new Uint8Array(buf);
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
    return out;
}

async function sha256Hex(text) {
    const digest = await crypto.subtle.digest("SHA-256", enc.encode(String(text)));
    return toHex(digest);
}

function b64urlEncode(input) {
    const bytes = typeof input === "string" ? enc.encode(input) : new Uint8Array(input);
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64urlDecode(str) {
    const pad = str.length % 4 ? "=".repeat(4 - (str.length % 4)) : "";
    const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + pad;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
}

function decodeTokenPayloadPart(part) {
    try {
        const bytes = b64urlDecode(part);
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch (_) {
        return null;
    }
}

let cachedHmacKey = null;
let cachedHmacSecret = "";
async function importHmacKey(secret) {
    if (cachedHmacKey && cachedHmacSecret === secret) return cachedHmacKey;
    cachedHmacKey = await crypto.subtle.importKey(
        "raw",
        enc.encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign", "verify"]
    );
    cachedHmacSecret = secret;
    return cachedHmacKey;
}

async function signToken(payload, secret) {
    const body = b64urlEncode(JSON.stringify(payload));
    const key = await importHmacKey(secret);
    const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
    return body + "." + b64urlEncode(sig);
}

async function verifyToken(token, secret) {
    if (typeof token !== "string") return null;
    const dot = token.indexOf(".");
    if (dot <= 0 || dot === token.length - 1) return null;
    const body = token.slice(0, dot);
    const sigPart = token.slice(dot + 1);
    let sigBytes;
    try { sigBytes = b64urlDecode(sigPart); } catch (_) { return null; }
    try {
        const key = await importHmacKey(secret);
        const ok = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(body));
        if (!ok) return null;
        const payload = decodeTokenPayloadPart(body);
        if (!payload || typeof payload !== "object") return null;
        return payload;
    } catch (_) {
        return null;
    }
}

async function timingSafeEqualStr(a, b) {
    const ha = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(a))));
    const hb = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(b))));
    let diff = 0;
    for (let i = 0; i < ha.length; i++) diff |= ha[i] ^ hb[i];
    return diff === 0;
}

function randomKey() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    let chars = "";
    for (let i = 0; i < 16; i++) chars += KEY_ALPHABET[bytes[i] & 31];
    return "ECH0-" + chars.match(/.{1,4}/g).join("-");
}

function uuid() {
    return crypto.randomUUID();
}

function ipHashOf(request, secret) {
    const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "unknown";
    return sha256Hex(ip + "|" + secret).then((h) => h.slice(0, 24));
}

async function requireConfig(env) {
    if (!env || !env.DB || !env.KEY_SECRET) return false;
    return true;
}

async function adminAuthorized(request, env) {
    if (!env.ADMIN_TOKEN) return false;
    const auth = request.headers.get("Authorization") || "";
    const m = /^Bearer\s+(.+)$/i.exec(auth);
    if (!m) return false;
    return timingSafeEqualStr(m[1].trim(), env.ADMIN_TOKEN);
}

async function recordEvent(env, keyId, hwid, kind, ipHash, meta = "") {
    try {
        await env.DB.prepare(
            "INSERT INTO events (key_id, hwid, kind, ip_hash, at, meta) VALUES (?, ?, ?, ?, ?, ?)"
        ).bind(keyId || "", hwid || "", kind, ipHash || "", Date.now(), String(meta).slice(0, 200)).run();
    } catch (_) {}
}

async function rateLimited(env, ipHash) {
    const since = Date.now() - RATE_WINDOW_MS;
    try {
        const row = await env.DB.prepare(
            "SELECT COUNT(*) AS n FROM events WHERE kind = 'activate_fail' AND ip_hash = ? AND at > ?"
        ).bind(ipHash, since).first();
        return Number(row?.n || 0) >= RATE_MAX_FAILS;
    } catch (_) {
        return false;
    }
}

function licenseExpired(rec) {
    return Boolean(rec.expires_at) && Number(rec.expires_at) <= Date.now();
}

function tokenExpiryFor(rec, now) {
    const base = now + TOKEN_TTL_MS;
    if (rec.expires_at && Number(rec.expires_at) < base) return Number(rec.expires_at);
    return base;
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------
async function handleActivate(request, env) {
    let body;
    try { body = await readJson(request); } catch (err) {
        return fail(err.message === "body_too_large" ? "bad_request" : "bad_request", 400);
    }
    const ipHash = await ipHashOf(request, env.KEY_SECRET);
    if (await rateLimited(env, ipHash)) return fail("rate_limited", 429);

    const canon = canonKey(body.key);
    const hwid = String(body.hwid || "").trim().slice(0, 96);
    if (!isKeyShape(canon) || !hwid) {
        await recordEvent(env, "", hwid, "activate_fail", ipHash, "bad_input");
        return fail("invalid_key", 400);
    }

    const keyHash = await sha256Hex(canon);
    const rec = await env.DB.prepare("SELECT * FROM keys WHERE key_hash = ?").bind(keyHash).first();
    if (!rec) {
        await recordEvent(env, "", hwid, "activate_fail", ipHash, "not_found");
        return fail("invalid_key", 404);
    }
    if (Number(rec.banned) === 1) {
        await recordEvent(env, rec.id, hwid, "activate_fail", ipHash, "banned");
        return fail("banned", 403);
    }
    if (licenseExpired(rec)) {
        await recordEvent(env, rec.id, hwid, "activate_fail", ipHash, "expired");
        return fail("key_expired", 403);
    }

    const bindings = await env.DB.prepare("SELECT hwid FROM bindings WHERE key_id = ?").bind(rec.id).all();
    const bound = (bindings.results || []).map((b) => b.hwid);
    const alreadyBound = bound.includes(hwid);
    const maxHwids = Math.max(1, Number(rec.max_hwids) || 1);
    if (!alreadyBound && bound.length >= maxHwids) {
        await recordEvent(env, rec.id, hwid, "activate_fail", ipHash, "hwid_limit");
        return fail("hwid_limit", 409);
    }

    const now = Date.now();
    if (alreadyBound) {
        await env.DB.prepare("UPDATE bindings SET last_seen = ? WHERE key_id = ? AND hwid = ?").bind(now, rec.id, hwid).run();
    } else {
        await env.DB.prepare("INSERT INTO bindings (key_id, hwid, first_seen, last_seen) VALUES (?, ?, ?, ?)").bind(rec.id, hwid, now, now).run();
    }
    await env.DB.prepare("UPDATE keys SET last_seen_at = ? WHERE id = ?").bind(now, rec.id).run();
    await recordEvent(env, rec.id, hwid, "activate_ok", ipHash, body.version || "");

    if (Math.random() < 0.02) {
        try { await env.DB.prepare("DELETE FROM events WHERE at < ?").bind(now - 7 * 86400000).run(); } catch (_) {}
    }

    const expiresAt = tokenExpiryFor(rec, now);
    const token = await signToken({
        sub: rec.id,
        hwid,
        plan: rec.plan,
        iat: now,
        exp: expiresAt
    }, env.KEY_SECRET);

    return json({
        ok: true,
        token,
        plan: rec.plan,
        expiresAt: rec.expires_at ? Number(rec.expires_at) : 0,
        sessionExpiresAt: expiresAt,
        maxHwids,
        hwid
    });
}

async function checkSession(request, env, heartbeat) {
    let body;
    try { body = await readJson(request); } catch (_) { return fail("bad_request", 400); }

    const payload = await verifyToken(body.token, env.KEY_SECRET);
    if (!payload) return fail("invalid_token", 401);
    const now = Date.now();
    if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) <= now) return fail("token_expired", 401);

    const hwid = String(body.hwid || "").trim().slice(0, 96);
    if (!hwid || payload.hwid !== hwid) return fail("hwid_mismatch", 403);

    const rec = await env.DB.prepare("SELECT * FROM keys WHERE id = ?").bind(payload.sub).first();
    if (!rec) return fail("not_found", 404);
    if (Number(rec.banned) === 1) return fail("banned", 403);
    if (licenseExpired(rec)) return fail("key_expired", 403);

    const binding = await env.DB.prepare("SELECT hwid FROM bindings WHERE key_id = ? AND hwid = ?").bind(rec.id, hwid).first();
    if (!binding) return fail("hwid_mismatch", 403);

    await env.DB.prepare("UPDATE keys SET last_seen_at = ? WHERE id = ?").bind(now, rec.id).run();
    await env.DB.prepare("UPDATE bindings SET last_seen = ? WHERE key_id = ? AND hwid = ?").bind(now, rec.id, hwid).run();
    if (heartbeat && Math.random() < 0.1) {
        const ipHash = await ipHashOf(request, env.KEY_SECRET);
        await recordEvent(env, rec.id, hwid, "heartbeat", ipHash, "risk=" + clampInt(body.risk, 0, 100, 0) + " moves=" + clampInt(body.moves, 0, 9999, 0));
    }

    let token = body.token;
    const remaining = Number(payload.exp) - now;
    if (remaining < RENEW_BELOW_MS) {
        const exp = tokenExpiryFor(rec, now);
        token = await signToken({ sub: rec.id, hwid, plan: rec.plan, iat: now, exp }, env.KEY_SECRET);
    }

    return json({
        ok: true,
        token,
        plan: rec.plan,
        expiresAt: rec.expires_at ? Number(rec.expires_at) : 0,
        sessionExpiresAt: Number(payload.exp),
        hwid
    });
}

async function handleAdminGenerate(request, env) {
    let body;
    try { body = await readJson(request); } catch (_) { return fail("bad_request", 400); }
    const count = clampInt(body.count, 1, 100, 1);
    const days = clampInt(body.days, 0, 3650, 30);
    const maxHwids = clampInt(body.maxHwids, 1, 10, 1);
    const plan = String(body.plan || "standard").trim().slice(0, 24) || "standard";
    const note = String(body.note || "").trim().slice(0, 120);
    const now = Date.now();
    const expiresAt = days > 0 ? now + days * 86400000 : null;
    const created = [];

    for (let i = 0; i < count; i++) {
        const rawKey = randomKey();
        const canon = canonKey(rawKey);
        const hash = await sha256Hex(canon);
        const id = uuid();
        await env.DB.prepare(
            "INSERT INTO keys (id, key_hash, plan, expires_at, max_hwids, banned, note, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, NULL)"
        ).bind(id, hash, plan, expiresAt, maxHwids, note, now).run();
        created.push({ key: rawKey, id, plan, expiresAt, maxHwids, note });
    }
    return json({ ok: true, count: created.length, keys: created });
}

async function lookupKeyByRaw(env, raw) {
    const canon = canonKey(raw);
    if (!isKeyShape(canon)) return null;
    const hash = await sha256Hex(canon);
    return env.DB.prepare("SELECT * FROM keys WHERE key_hash = ?").bind(hash).first();
}

async function handleAdminList(request, env, url) {
    const limit = clampInt(url.searchParams.get("limit"), 1, 200, 50);
    const rows = await env.DB.prepare(
        `SELECT k.id, k.plan, k.expires_at, k.max_hwids, k.banned, k.note, k.created_at, k.last_seen_at,
                (SELECT COUNT(*) FROM bindings b WHERE b.key_id = k.id) AS bindings
         FROM keys k ORDER BY k.created_at DESC LIMIT ?`
    ).bind(limit).all();
    const ids = (rows.results || []).map((r) => r.id);
    let hwidMap = {};
    if (ids.length) {
        const placeholders = ids.map(() => "?").join(",");
        const binds = await env.DB.prepare(`SELECT key_id, hwid, first_seen, last_seen FROM bindings WHERE key_id IN (${placeholders})`).bind(...ids).all();
        for (const b of (binds.results || [])) {
            if (!hwidMap[b.key_id]) hwidMap[b.key_id] = [];
            hwidMap[b.key_id].push({ hwid: b.hwid, firstSeen: b.first_seen, lastSeen: b.last_seen });
        }
    }
    return json({
        ok: true,
        keys: (rows.results || []).map((r) => ({
            id: r.id,
            plan: r.plan,
            expiresAt: r.expires_at ? Number(r.expires_at) : 0,
            maxHwids: r.max_hwids,
            banned: Number(r.banned) === 1,
            note: r.note || "",
            createdAt: r.created_at,
            lastSeenAt: r.last_seen_at,
            bindings: Number(r.bindings || 0),
            hwids: hwidMap[r.id] || []
        }))
    });
}

async function handleAdminAction(request, env, action) {
    let body;
    try { body = await readJson(request); } catch (_) { return fail("bad_request", 400); }
    const rec = await lookupKeyByRaw(env, body.key);
    if (!rec) return fail("not_found", 404);

    if (action === "revoke") {
        await env.DB.prepare("UPDATE keys SET banned = 1 WHERE id = ?").bind(rec.id).run();
        return json({ ok: true, id: rec.id, banned: true });
    }
    if (action === "unrevoke") {
        await env.DB.prepare("UPDATE keys SET banned = 0 WHERE id = ?").bind(rec.id).run();
        return json({ ok: true, id: rec.id, banned: false });
    }
    if (action === "reset-hwid") {
        await env.DB.prepare("DELETE FROM bindings WHERE key_id = ?").bind(rec.id).run();
        return json({ ok: true, id: rec.id, bindingsCleared: true });
    }
    if (action === "extend") {
        const days = clampInt(body.days, -3650, 3650, 0);
        const now = Date.now();
        let base = rec.expires_at ? Number(rec.expires_at) : now;
        if (base < now) base = now;
        const expiresAt = days === 0 ? null : base + days * 86400000;
        await env.DB.prepare("UPDATE keys SET expires_at = ? WHERE id = ?").bind(expiresAt, rec.id).run();
        return json({ ok: true, id: rec.id, expiresAt: expiresAt || 0 });
    }
    return fail("bad_request", 400);
}

// ---------------------------------------------------------------------------
// Entrypoint
// ---------------------------------------------------------------------------
export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const path = url.pathname.replace(/\/+$/, "") || "/";

        if (request.method === "OPTIONS") {
            return new Response(null, { status: 204, headers: corsHeaders() });
        }

        if (!(await requireConfig(env))) {
            return fail("server_error", 500);
        }

        try {
            if (request.method === "GET" && path === "/v1/ping") {
                return json({ ok: true, service: "best-chess-keys", version: "1.0.0", time: Date.now() });
            }

            if (request.method === "POST" && path === "/v1/activate") {
                return await handleActivate(request, env);
            }
            if (request.method === "POST" && path === "/v1/validate") {
                return await checkSession(request, env, false);
            }
            if (request.method === "POST" && path === "/v1/heartbeat") {
                return await checkSession(request, env, true);
            }

            if (path.startsWith("/admin/")) {
                if (!(await adminAuthorized(request, env))) {
                    return fail("unauthorized", 401);
                }
                if (path === "/admin/keys" && request.method === "POST") {
                    return await handleAdminGenerate(request, env);
                }
                if (path === "/admin/keys" && request.method === "GET") {
                    return await handleAdminList(request, env, url);
                }
                if (path === "/admin/revoke" && request.method === "POST") {
                    return await handleAdminAction(request, env, "revoke");
                }
                if (path === "/admin/unrevoke" && request.method === "POST") {
                    return await handleAdminAction(request, env, "unrevoke");
                }
                if (path === "/admin/reset-hwid" && request.method === "POST") {
                    return await handleAdminAction(request, env, "reset-hwid");
                }
                if (path === "/admin/extend" && request.method === "POST") {
                    return await handleAdminAction(request, env, "extend");
                }
                return fail("not_found", 404);
            }

            return fail("not_found", 404);
        } catch (err) {
            console.error("[keys-worker] unhandled:", err && err.stack ? err.stack : String(err));
            return fail("server_error", 500);
        }
    }
};
