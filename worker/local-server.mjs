// Local stand-in for worker/keys-worker.js — same routes and token format,
// JSON file storage instead of D1. Zero dependencies. Node 18+.
//
//   node local-server.mjs
//   PORT=8787 ADMIN_TOKEN=local-admin-token DATA_FILE=./local-keys.json node local-server.mjs
//
// On first run an empty store is seeded with one 30-day dev key printed to stdout.
// In the userscript lock screen open "License server settings" and set
// http://127.0.0.1:8787, then paste the dev key.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const RENEW_BELOW_MS = 6 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 8192;
const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DEV_SECRET = "ech0-local-dev-secret-change-me";
const DEV_ADMIN_TOKEN = "local-admin-token";

function corsHeaders() {
    return {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400"
    };
}

function json(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Length": Buffer.byteLength(body),
        ...corsHeaders()
    });
    res.end(body);
}

function fail(res, error, status = 400, extra = {}) {
    return json(res, status, { ok: false, error, ...extra });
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

function sha256Hex(text) {
    return crypto.createHash("sha256").update(String(text)).digest("hex");
}

function randomKey() {
    const bytes = crypto.randomBytes(16);
    let chars = "";
    for (let i = 0; i < 16; i++) chars += KEY_ALPHABET[bytes[i] & 31];
    return "ECH0-" + chars.match(/.{1,4}/g).join("-");
}

function timingSafeEqualStr(a, b) {
    const ha = crypto.createHash("sha256").update(String(a)).digest();
    const hb = crypto.createHash("sha256").update(String(b)).digest();
    return crypto.timingSafeEqual(ha, hb);
}

function signToken(payload, secret) {
    const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
    return body + "." + sig;
}

function verifyToken(token, secret) {
    if (typeof token !== "string") return null;
    const dot = token.indexOf(".");
    if (dot <= 0 || dot === token.length - 1) return null;
    const body = token.slice(0, dot);
    const sigPart = token.slice(dot + 1);
    const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
    const a = Buffer.from(sigPart);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
        const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
        return payload && typeof payload === "object" ? payload : null;
    } catch (_) {
        return null;
    }
}

function licenseExpired(rec) {
    return Boolean(rec.expiresAt) && Number(rec.expiresAt) <= Date.now();
}

function tokenExpiryFor(rec, now) {
    const base = now + TOKEN_TTL_MS;
    if (rec.expiresAt && Number(rec.expiresAt) < base) return Number(rec.expiresAt);
    return base;
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        let size = 0;
        const chunks = [];
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) {
                reject(new Error("body_too_large"));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            if (!text) return resolve({});
            try {
                const parsed = JSON.parse(text);
                if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return reject(new Error("bad_json"));
                resolve(parsed);
            } catch (_) {
                reject(new Error("bad_json"));
            }
        });
        req.on("error", reject);
    });
}

export function startServer(opts = {}) {
    const port = Number.isFinite(Number(opts.port)) ? Number(opts.port) : Number(process.env.PORT) || 8787;
    const host = opts.host || process.env.HOST || "127.0.0.1";
    const secret = opts.secret || process.env.KEY_SECRET || DEV_SECRET;
    const adminToken = opts.adminToken || process.env.ADMIN_TOKEN || DEV_ADMIN_TOKEN;
    const scriptDir = path.dirname(fileURLToPath(import.meta.url));
    const dataFile = path.resolve(opts.dataFile || process.env.DATA_FILE || path.join(scriptDir, "local-keys.json"));
    const quiet = Boolean(opts.quiet);

    let data = { keys: [] };
    if (fs.existsSync(dataFile)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(dataFile, "utf8"));
            if (parsed && Array.isArray(parsed.keys)) data = parsed;
        } catch (err) {
            console.warn("[local-keys] ignoring unreadable data file:", err.message);
        }
    }

    function saveData() {
        const tmp = dataFile + ".tmp";
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
        fs.renameSync(tmp, dataFile);
    }

    function createKeyRecord({ plan = "dev", days = 30, maxHwids = 2, note = "" } = {}) {
        const rawKey = randomKey();
        const now = Date.now();
        const rec = {
            id: crypto.randomUUID(),
            keyHash: sha256Hex(canonKey(rawKey)),
            plan: String(plan || "standard").trim().slice(0, 24) || "standard",
            expiresAt: days > 0 ? now + days * 86400000 : null,
            maxHwids: clampInt(maxHwids, 1, 10, 1),
            banned: false,
            note: String(note || "").trim().slice(0, 120),
            createdAt: now,
            lastSeenAt: null,
            bindings: []
        };
        data.keys.push(rec);
        saveData();
        return { rawKey, rec };
    }

    let seedKey = null;
    if (data.keys.length === 0) {
        const seeded = createKeyRecord({ plan: "dev", days: 30, maxHwids: 2, note: "auto-seeded local dev key" });
        seedKey = seeded.rawKey;
    }

    function findByRaw(raw) {
        const canon = canonKey(raw);
        if (!isKeyShape(canon)) return null;
        const hash = sha256Hex(canon);
        return data.keys.find((k) => k.keyHash === hash) || null;
    }

    function adminAuthorized(req) {
        const auth = req.headers.authorization || "";
        const m = /^Bearer\s+(.+)$/i.exec(auth);
        if (!m) return false;
        return timingSafeEqualStr(m[1].trim(), adminToken);
    }

    function publicBinding(b) {
        return { hwid: b.hwid, firstSeen: b.firstSeen, lastSeen: b.lastSeen };
    }

    async function handleActivate(body, res) {
        const canon = canonKey(body.key);
        const hwid = String(body.hwid || "").trim().slice(0, 96);
        if (!isKeyShape(canon) || !hwid) return fail(res, "invalid_key", 400);

        const rec = data.keys.find((k) => k.keyHash === sha256Hex(canon));
        if (!rec) return fail(res, "invalid_key", 404);
        if (rec.banned) return fail(res, "banned", 403);
        if (licenseExpired(rec)) return fail(res, "key_expired", 403);

        const bound = rec.bindings.map((b) => b.hwid);
        const alreadyBound = bound.includes(hwid);
        const maxHwids = Math.max(1, Number(rec.maxHwids) || 1);
        if (!alreadyBound && bound.length >= maxHwids) return fail(res, "hwid_limit", 409);

        const now = Date.now();
        if (alreadyBound) {
            const b = rec.bindings.find((x) => x.hwid === hwid);
            b.lastSeen = now;
        } else {
            rec.bindings.push({ hwid, firstSeen: now, lastSeen: now });
        }
        rec.lastSeenAt = now;
        saveData();

        const expiresAt = tokenExpiryFor(rec, now);
        const token = signToken({ sub: rec.id, hwid, plan: rec.plan, iat: now, exp: expiresAt }, secret);
        return json(res, 200, {
            ok: true,
            token,
            plan: rec.plan,
            expiresAt: rec.expiresAt ? Number(rec.expiresAt) : 0,
            sessionExpiresAt: expiresAt,
            maxHwids,
            hwid
        });
    }

    function handleCheck(body, res) {
        const payload = verifyToken(body.token, secret);
        if (!payload) return fail(res, "invalid_token", 401);
        const now = Date.now();
        if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) <= now) return fail(res, "token_expired", 401);

        const hwid = String(body.hwid || "").trim().slice(0, 96);
        if (!hwid || payload.hwid !== hwid) return fail(res, "hwid_mismatch", 403);

        const rec = data.keys.find((k) => k.id === payload.sub);
        if (!rec) return fail(res, "not_found", 404);
        if (rec.banned) return fail(res, "banned", 403);
        if (licenseExpired(rec)) return fail(res, "key_expired", 403);

        const binding = rec.bindings.find((b) => b.hwid === hwid);
        if (!binding) return fail(res, "hwid_mismatch", 403);

        binding.lastSeen = now;
        rec.lastSeenAt = now;
        saveData();

        let token = body.token;
        let sessionExp = Number(payload.exp);
        if (sessionExp - now < RENEW_BELOW_MS) {
            sessionExp = tokenExpiryFor(rec, now);
            token = signToken({ sub: rec.id, hwid, plan: rec.plan, iat: now, exp: sessionExp }, secret);
        }
        return json(res, 200, {
            ok: true,
            token,
            plan: rec.plan,
            expiresAt: rec.expiresAt ? Number(rec.expiresAt) : 0,
            sessionExpiresAt: sessionExp,
            hwid
        });
    }

    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
        const pathname = url.pathname.replace(/\/+$/, "") || "/";
        if (req.method === "OPTIONS") {
            res.writeHead(204, corsHeaders());
            res.end();
            return;
        }
        try {
            if (req.method === "GET" && pathname === "/v1/ping") {
                return json(res, 200, { ok: true, service: "best-chess-keys-local", version: "1.0.0", time: Date.now() });
            }
            if (req.method === "POST" && ["/v1/activate", "/v1/validate", "/v1/heartbeat"].includes(pathname)) {
                let body;
                try { body = await readBody(req); } catch (_) { return fail(res, "bad_request", 400); }
                if (pathname === "/v1/activate") return await handleActivate(body, res);
                return handleCheck(body, res);
            }
            if (pathname.startsWith("/admin/")) {
                if (!adminAuthorized(req)) return fail(res, "unauthorized", 401);
                if (pathname === "/admin/keys" && req.method === "POST") {
                    let body;
                    try { body = await readBody(req); } catch (_) { return fail(res, "bad_request", 400); }
                    const count = clampInt(body.count, 1, 100, 1);
                    const days = clampInt(body.days, 0, 3650, 30);
                    const maxHwids = clampInt(body.maxHwids, 1, 10, 1);
                    const plan = String(body.plan || "standard").trim().slice(0, 24) || "standard";
                    const note = String(body.note || "").trim().slice(0, 120);
                    const created = [];
                    for (let i = 0; i < count; i++) {
                        const { rawKey, rec } = createKeyRecord({ plan, days, maxHwids, note });
                        created.push({ key: rawKey, id: rec.id, plan: rec.plan, expiresAt: rec.expiresAt || 0, maxHwids: rec.maxHwids, note: rec.note });
                    }
                    return json(res, 200, { ok: true, count: created.length, keys: created });
                }
                if (pathname === "/admin/keys" && req.method === "GET") {
                    const limit = clampInt(url.searchParams.get("limit"), 1, 200, 50);
                    const keys = data.keys.slice().sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map((k) => ({
                        id: k.id,
                        plan: k.plan,
                        expiresAt: k.expiresAt ? Number(k.expiresAt) : 0,
                        maxHwids: k.maxHwids,
                        banned: Boolean(k.banned),
                        note: k.note || "",
                        createdAt: k.createdAt,
                        lastSeenAt: k.lastSeenAt,
                        bindings: k.bindings.length,
                        hwids: k.bindings.map(publicBinding)
                    }));
                    return json(res, 200, { ok: true, keys });
                }
                if (["/admin/revoke", "/admin/unrevoke", "/admin/reset-hwid", "/admin/extend"].includes(pathname) && req.method === "POST") {
                    let body;
                    try { body = await readBody(req); } catch (_) { return fail(res, "bad_request", 400); }
                    const rec = findByRaw(body.key);
                    if (!rec) return fail(res, "not_found", 404);
                    if (pathname === "/admin/revoke") {
                        rec.banned = true;
                        saveData();
                        return json(res, 200, { ok: true, id: rec.id, banned: true });
                    }
                    if (pathname === "/admin/unrevoke") {
                        rec.banned = false;
                        saveData();
                        return json(res, 200, { ok: true, id: rec.id, banned: false });
                    }
                    if (pathname === "/admin/reset-hwid") {
                        rec.bindings = [];
                        saveData();
                        return json(res, 200, { ok: true, id: rec.id, bindingsCleared: true });
                    }
                    const days = clampInt(body.days, -3650, 3650, 0);
                    const now = Date.now();
                    let base = rec.expiresAt ? Number(rec.expiresAt) : now;
                    if (base < now) base = now;
                    rec.expiresAt = days === 0 ? null : base + days * 86400000;
                    saveData();
                    return json(res, 200, { ok: true, id: rec.id, expiresAt: rec.expiresAt || 0 });
                }
                return fail(res, "not_found", 404);
            }
            return fail(res, "not_found", 404);
        } catch (err) {
            console.error("[local-keys] unhandled:", err && err.stack ? err.stack : String(err));
            return fail(res, "server_error", 500);
        }
    });

    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
            const addr = server.address();
            const actualPort = typeof addr === "object" && addr ? addr.port : port;
            const url = `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${actualPort}`;
            if (!quiet) {
                console.log(`[local-keys] listening on ${url}`);
                console.log(`[local-keys] data file: ${dataFile}`);
                console.log(`[local-keys] admin token: ${adminToken}`);
                if (seedKey) console.log(`[local-keys] seeded dev key (30 days): ${seedKey}`);
            }
            resolve({
                server,
                port: actualPort,
                url,
                seedKey,
                adminToken,
                secret,
                dataFile,
                close: () => new Promise((r) => server.close(() => r()))
            });
        });
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    startServer().catch((err) => {
        console.error("[local-keys] failed to start:", err.message);
        process.exit(1);
    });
}
