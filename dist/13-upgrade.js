// ============================================================================
// BEST Cheat for Chess.com & Lichess v19.8.0 — 13-upgrade.js
// UI Overhaul · Session Guardian (anti-ban) · Stealth Hardening · Cloud License
// Loads AFTER 01..12 via @require. No edits to the original modules required.
// ============================================================================
(function () {
    "use strict";

    const root = typeof globalThis !== "undefined" ? globalThis : window;
    const __BC = root.__BEST_CHESS_MODULES__;
    if (!__BC) {
        console.error("[BestChess-Upgrade] Module registry missing; load after 12-main.js.");
        return;
    }

    const UPGRADE_VERSION = "19.8.0";
    // Always-online license server. Hardcoded; there is no local fallback.
    const KEY_API_BASE = "https://ech0-keys.universal-badge.workers.dev";

    // ------------------------------------------------------------------------
    // upgrade/store.js — sync-capable storage + GM-aware JSON HTTP
    // ------------------------------------------------------------------------
    __BC.define("upgrade/store.js", function (module, exports) {
        function gmRead(key, fallback) {
            try {
                if (typeof GM_getValue === "function") {
                    const v = GM_getValue(key);
                    if (v !== undefined && v !== null) return v;
                }
            } catch (_) {}
            try {
                if (typeof GM !== "undefined" && typeof GM.getValue === "function") {
                    // Async GM.getValue cannot be awaited in sync paths; warm localStorage fallback instead.
                }
            } catch (_) {}
            try {
                const raw = localStorage.getItem(key);
                if (raw !== null) return JSON.parse(raw);
            } catch (_) {}
            return fallback;
        }

        function gmWrite(key, val) {
            let ok = false;
            try {
                if (typeof GM_setValue === "function") {
                    GM_setValue(key, val);
                    ok = true;
                }
            } catch (_) {}
            if (!ok) {
                try {
                    if (typeof GM !== "undefined" && typeof GM.setValue === "function") {
                        Promise.resolve(GM.setValue(key, val)).catch(() => {});
                        ok = true;
                    }
                } catch (_) {}
            }
            if (!ok) {
                try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
            }
        }

        function parseMaybeJson(text) {
            if (typeof text !== "string" || !text) return null;
            try { return JSON.parse(text); } catch (_) { return null; }
        }

        function httpJson(url, body, timeoutMs = 12000) {
            return new Promise((resolve, reject) => {
                const payload = JSON.stringify(body || {});
                const headers = { "Content-Type": "application/json", "Accept": "application/json" };
                const req = {
                    method: "POST",
                    url,
                    headers,
                    data: payload,
                    timeout: timeoutMs,
                    onload: (res) => {
                        const json = parseMaybeJson(res.responseText);
                        if (res.status >= 200 && res.status < 300) {
                            if (!json || typeof json !== "object") return reject(new Error("bad_json"));
                            return resolve(json);
                        }
                        if (json && typeof json === "object") {
                            json.ok = false;
                            json.httpStatus = res.status;
                            return resolve(json);
                        }
                        return resolve({ ok: false, error: "http_" + res.status, httpStatus: res.status });
                    },
                    onerror: () => reject(new Error("network")),
                    ontimeout: () => reject(new Error("timeout")),
                    onabort: () => reject(new Error("aborted"))
                };
                try {
                    if (typeof GM_xmlhttpRequest === "function") {
                        GM_xmlhttpRequest(req);
                        return;
                    }
                    if (typeof GM !== "undefined" && typeof GM.xmlHttpRequest === "function") {
                        Promise.resolve(GM.xmlHttpRequest(req)).then((res) => req.onload(res)).catch(() => req.onerror());
                        return;
                    }
                    fetch(url, { method: "POST", headers, body: payload })
                        .then(async (res) => {
                            const txt = await res.text().catch(() => "");
                            req.onload({ status: res.status, responseText: txt });
                        })
                        .catch(() => req.onerror());
                } catch (err) {
                    reject(err);
                }
            });
        }

        function apiBase() {
            return KEY_API_BASE;
        }

        function setApiBase() {
            return KEY_API_BASE;
        }

        Object.assign(exports, { gmRead, gmWrite, httpJson, UPGRADE_VERSION, KEY_API_BASE, apiBase, setApiBase });
    });

    // ------------------------------------------------------------------------
    // upgrade/guard.js — Session Guardian: pacing, breaks, risk meter, lockout
    // ------------------------------------------------------------------------
    __BC.define("upgrade/guard.js", function (module, exports, require) {
        const { gmRead, gmWrite } = require("upgrade/store.js");
        const STORE_KEY = "bcu_guard_v1";

        const DEFAULTS = {
            pauseHidden: true,
            minReactionMs: 180,
            jitterMs: 260,
            jitterRate: 0.25,
            breakEnabled: true,
            gamesBeforeBreak: 4,
            breakMinutes: 6,
            maxGamesPerHour: 10,
            autoPause: true,
            riskPauseAt: 82,
            maskNative: true,
            spoofWebdriver: true,
            pointerEnrich: true
        };

        const G = {
            cfg: { ...DEFAULTS },
            inited: false,
            ctx: null,
            manualPaused: false,
            pauseReason: "",
            breakUntil: 0,
            breakStartedAt: 0,
            gameCount: 0,
            lastSessionSeq: null,
            samples: [],
            gameStarts: [],
            hiddenBlocks: 0,
            hourBucket: new Date().getHours(),
            prevFen: "",
            prevSide: "",
            turnSeenAt: 0,
            lastRisk: 0,
            lastRiskLevel: "low",
            highRiskSince: 0,
            riskStats: { meanMs: 0, cv: 1, gamesHour: 0, moves: 0 },
            subscribers: new Set(),
            _timers: []
        };

        function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

        function loadCfg() {
            const saved = gmRead(STORE_KEY, null);
            if (saved && typeof saved === "object") {
                for (const k of Object.keys(DEFAULTS)) {
                    if (saved[k] === undefined) continue;
                    if (typeof DEFAULTS[k] === "boolean") G.cfg[k] = Boolean(saved[k]);
                    else if (typeof DEFAULTS[k] === "number") {
                        const n = Number(saved[k]);
                        if (Number.isFinite(n)) G.cfg[k] = n;
                    }
                }
            }
            G.cfg.minReactionMs = clamp(G.cfg.minReactionMs, 0, 2000);
            G.cfg.jitterMs = clamp(G.cfg.jitterMs, 0, 2000);
            G.cfg.jitterRate = clamp(G.cfg.jitterRate, 0, 1);
            G.cfg.gamesBeforeBreak = clamp(Math.round(G.cfg.gamesBeforeBreak), 1, 50);
            G.cfg.breakMinutes = clamp(Math.round(G.cfg.breakMinutes), 1, 120);
            G.cfg.maxGamesPerHour = clamp(Math.round(G.cfg.maxGamesPerHour), 0, 60);
            G.cfg.riskPauseAt = clamp(Math.round(G.cfg.riskPauseAt), 40, 100);
        }

        function saveCfg() {
            gmWrite(STORE_KEY, { ...G.cfg });
            emit();
        }

        function init(requireRef) {
            if (G.inited) return;
            G.inited = true;
            G.ctx = {
                state: requireRef("core/state.js").state,
                settings: requireRef("core/state.js").settings,
                isPuzzlePage: requireRef("core/config.js").isPuzzlePage
            };
            loadCfg();
            G.lastSessionSeq = G.ctx.state._gameSessionSeq || 0;
        }

        function emit() {
            const snap = getStatus();
            for (const fn of G.subscribers) {
                try { fn(snap); } catch (_) {}
            }
        }

        function keyLocked() {
            try { return require("upgrade/key-client.js").isLocked(); } catch (_) { return false; }
        }

        function canAutomate() {
            if (keyLocked()) return false;
            if (G.manualPaused) return false;
            const now = performance.now();
            if (G.breakUntil > now) return false;
            if (G.cfg.maxGamesPerHour > 0 && G.riskStats.gamesHour >= G.cfg.maxGamesPerHour) return false;
            return true;
        }

        function pause(reason) {
            G.manualPaused = true;
            G.pauseReason = reason || "manual";
            emit();
        }

        function resume() {
            G.manualPaused = false;
            G.pauseReason = "";
            G.highRiskSince = 0;
            emit();
        }

        function togglePause() {
            if (G.manualPaused) resume();
            else pause("manual");
        }

        function takeBreak(minutes) {
            const mins = clamp(Number(minutes) || 5, 1, 180);
            G.breakUntil = performance.now() + mins * 60000;
            G.breakStartedAt = performance.now();
            G.gameCount = 0;
            G.pauseReason = "break";
            emit();
        }

        function resetStats() {
            G.samples = [];
            G.gameStarts = [];
            G.hiddenBlocks = 0;
            G.lastRisk = 0;
            G.lastRiskLevel = "low";
            G.highRiskSince = 0;
            G.gameCount = 0;
            G.breakUntil = 0;
            G.riskStats = { meanMs: 0, cv: 1, gamesHour: 0, moves: 0 };
            emit();
        }

        function recomputeRisk(now) {
            const nowMs = Date.now();
            G.samples = G.samples.filter((s) => nowMs - s.t < 3600000).slice(-500);
            G.gameStarts = G.gameStarts.filter((t) => nowMs - t < 3600000).slice(-200);
            G.riskStats.gamesHour = G.gameStarts.length;
            G.riskStats.moves = G.samples.length;

            let risk = 0;
            let mean = 0;
            let cv = 1;
            if (G.samples.length >= 5) {
                const ms = G.samples.map((s) => s.ms);
                mean = ms.reduce((a, b) => a + b, 0) / ms.length;
                const variance = ms.reduce((a, b) => a + (b - mean) * (b - mean), 0) / ms.length;
                cv = mean > 0 ? Math.sqrt(variance) / mean : 1;
                if (cv < 0.22) risk += ((0.22 - cv) / 0.22) * 26;
                if (mean < 700) risk += 14;
                else if (mean < 1100) risk += 7;
                if (G.samples.length > 40) risk += 6;
            }
            G.riskStats.meanMs = mean;
            G.riskStats.cv = cv;

            if (G.cfg.maxGamesPerHour > 0 && G.riskStats.gamesHour > G.cfg.maxGamesPerHour) risk += 15;
            if (G.riskStats.gamesHour > 12) risk += 10;
            if (G.hiddenBlocks > 0) risk += Math.min(12, G.hiddenBlocks * 2);
            const hour = new Date().getHours();
            if (hour >= 0 && hour < 6) risk += 6;
            if (!G.ctx?.settings?.humanMode && G.samples.length >= 8) risk += 8;

            const score = clamp(Math.round(risk), 0, 100);
            G.lastRisk = score;
            G.lastRiskLevel = score >= 70 ? "high" : (score >= 40 ? "medium" : "low");

            if (G.cfg.autoPause) {
                if (score >= G.cfg.riskPauseAt) {
                    if (!G.highRiskSince) G.highRiskSince = now;
                    if (now - G.highRiskSince > 8000 && !G.manualPaused) {
                        pause("risk");
                    }
                } else {
                    G.highRiskSince = 0;
                    if (G.manualPaused && G.pauseReason === "risk" && score < G.cfg.riskPauseAt - 8) {
                        resume();
                    }
                }
            }
        }

        function tick() {
            if (!G.inited || !G.ctx) return;
            const now = performance.now();
            const st = G.ctx.state;
            const nowHour = new Date().getHours();
            if (nowHour !== G.hourBucket) {
                G.hourBucket = nowHour;
                G.hiddenBlocks = 0;
            }

            const fen = st.lastSeenFEN || "";
            if (fen && fen !== G.prevFen) {
                const side = (fen.split(" ")[1] || "w");
                const my = st.playingAs === 2 ? "b" : "w";
                if (side === my) {
                    if (!G.prevSide || G.prevSide !== my) G.turnSeenAt = now;
                }
                G.prevFen = fen;
                G.prevSide = side;
            }

            const seq = st._gameSessionSeq || 0;
            if (seq !== G.lastSessionSeq) {
                if (G.lastSessionSeq !== null && seq > G.lastSessionSeq) {
                    G.gameCount++;
                    G.gameStarts.push(Date.now());
                    G.hiddenBlocks = 0;
                    if (G.cfg.breakEnabled && G.gameCount >= G.cfg.gamesBeforeBreak && G.breakUntil < now) {
                        takeBreak(G.cfg.breakMinutes);
                    }
                }
                G.lastSessionSeq = seq;
            }

            if (G.breakUntil && now >= G.breakUntil) {
                G.breakUntil = 0;
                G.breakStartedAt = 0;
                G.gameCount = 0;
                if (G.pauseReason === "break") G.pauseReason = "";
                emit();
            }

            recomputeRisk(now);
            restoreHeld(now);
            emit();
        }

        function restoreHeld(now) {
            const st = G.ctx && G.ctx.state;
            const held = st && st._upgHeld;
            if (!held) return;
            if (st.currentBestMove) { st._upgHeld = null; return; }
            if (st.lastSanitizedBoardFEN !== held.clean) { st._upgHeld = null; return; }
            if (now < held.until) return;
            if (!canAutomate()) return;
            if (G.cfg.pauseHidden && document.hidden) return;
            st.currentBestMove = held.move;
            st._upgHeld = null;
        }

        function beforeMove(move, isManual) {
            if (keyLocked()) return { block: true, reason: "locked" };
            if (!G.inited || !G.ctx) return { allow: true };
            try {
                if (G.ctx.isPuzzlePage()) return { allow: true };
            } catch (_) {}
            if (isManual) return { allow: true };
            const now = performance.now();
            if (G.breakUntil > now) return { block: true };

            if (G.cfg.pauseHidden && document.hidden) {
                if (G.lastHiddenCountTurn !== G.turnSeenAt) {
                    G.lastHiddenCountTurn = G.turnSeenAt;
                    G.hiddenBlocks++;
                }
                return { block: true, reason: "hidden" };
            }

            if (G.manualPaused) {
                // High-risk auto-pause lifts on its own once the score falls.
                return { block: true };
            }

            if (G.cfg.maxGamesPerHour > 0 && G.riskStats.gamesHour >= G.cfg.maxGamesPerHour) {
                return { block: true };
            }

            const st = G.ctx.state;
            const since = G.turnSeenAt ? (now - G.turnSeenAt) : Infinity;
            let wait = 0;
            if (Number.isFinite(since)) {
                if (since < G.cfg.minReactionMs) wait += (G.cfg.minReactionMs - since);
                if (Math.random() < G.cfg.jitterRate) {
                    wait += Math.round(G.cfg.jitterMs * (0.4 + Math.random() * 1.6));
                }
            } else if (G.cfg.minReactionMs > 0 && G.cfg.jitterRate > 0 && Math.random() < G.cfg.jitterRate * 0.5) {
                wait += Math.round(G.cfg.jitterMs * (0.3 + Math.random() * 0.8));
            }

            if (wait > 0) {
                st.moveTargetTime = now + wait;
                st.calculatedDelay = (wait / 1000).toFixed(2);
                return { delay: true, waitMs: wait };
            }

            if (Number.isFinite(since)) {
                G.samples.push({ t: Date.now(), ms: Math.round(since) });
                if (G.samples.length > 600) G.samples.shift();
            }
            G.turnSeenAt = 0;
            return { allow: true };
        }

        function getStatus() {
            const now = performance.now();
            const breakRemainingMs = Math.max(0, Math.round(G.breakUntil - now));
            return {
                risk: G.lastRisk,
                level: G.lastRiskLevel,
                meanMs: Math.round(G.riskStats.meanMs || 0),
                cv: G.riskStats.cv,
                gamesHour: G.riskStats.gamesHour,
                moves: G.riskStats.moves,
                hiddenBlocks: G.hiddenBlocks,
                paused: G.manualPaused,
                pauseReason: G.pauseReason,
                breakRemainingMs,
                breakActive: breakRemainingMs > 0,
                cfg: { ...G.cfg }
            };
        }

        function subscribe(fn) {
            if (typeof fn === "function") G.subscribers.add(fn);
            return () => G.subscribers.delete(fn);
        }

        function startTimers() {
            if (G._timers.length) return;
            G._timers.push(setInterval(tick, 500));
            setInterval(() => emit(), 1500);
        }

        Object.assign(exports, {
            G,
            DEFAULTS,
            init,
            saveCfg,
            togglePause,
            pause,
            resume,
            takeBreak,
            resetStats,
            beforeMove,
            canAutomate,
            getStatus,
            subscribe,
            startTimers,
            emit,
            clamp
        });
    });

    // ------------------------------------------------------------------------
    // upgrade/key-client.js — cloud license activation, HWID binding, always online
    // ------------------------------------------------------------------------
    __BC.define("upgrade/key-client.js", function (module, exports, require) {
        const { gmRead, gmWrite, httpJson, UPGRADE_VERSION, apiBase } = require("upgrade/store.js");

        const STORE_KEY = "bcu_license_v1";
        const HWID_KEY = "bcu_hwid_v1";

        const KC = {
            status: "unchecked", // unchecked | checking | valid | locked
            plan: "",
            key: "",
            token: "",
            expiresAt: 0,
            lastValidAt: 0,
            message: "",
            hwid: "",
            inited: false,
            checking: false,
            lastRefreshAt: 0,
            timers: [],
            subscribers: new Set()
        };

        const ERROR_TEXT = {
            invalid_key: "Key not recognized.",
            key_expired: "This key has expired.",
            banned: "This key has been revoked.",
            revoked: "This key has been revoked.",
            hwid_limit: "Key is bound to another device. Reset HWID from the dashboard first.",
            hwid_mismatch: "This license is bound to a different device.",
            token_expired: "Session expired — re-activate your key.",
            invalid_token: "Session invalid — re-activate your key.",
            rate_limited: "Too many attempts. Wait a minute and try again.",
            not_found: "Key not found.",
            bad_request: "Malformed request.",
            server_error: "License server error. Try again shortly."
        };

        function normalizeKey(raw) {
            return String(raw || "").trim().toUpperCase().replace(/\s+/g, "");
        }

        function fnv1a(str) {
            let h = 0x811c9dc5;
            for (let i = 0; i < str.length; i++) {
                h ^= str.charCodeAt(i);
                h = Math.imul(h, 0x01000193);
            }
            return (h >>> 0).toString(16).padStart(8, "0");
        }

        function computeHwid() {
            const n = navigator;
            const s = (typeof screen !== "undefined" && screen) || {};
            const parts = [
                n.userAgent || "",
                n.language || "",
                Array.isArray(n.languages) ? n.languages.join(",") : "",
                n.platform || "",
                String(n.hardwareConcurrency || 0),
                String(n.deviceMemory || 0),
                `${s.width || 0}x${s.height || 0}x${s.colorDepth || 0}`,
                String(new Date().getTimezoneOffset()),
                (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (_) { return ""; } })()
            ];
            let fp = "";
            try {
                const c = document.createElement("canvas");
                c.width = 220; c.height = 40;
                const ctx = c.getContext("2d");
                if (ctx) {
                    ctx.textBaseline = "top";
                    ctx.font = "14px Arial";
                    ctx.fillStyle = "#f60";
                    ctx.fillRect(0, 0, 220, 40);
                    ctx.fillStyle = "#069";
                    ctx.fillText("BestChess-HWID-" + (n.language || "en"), 4, 8);
                    fp += c.toDataURL().slice(-80);
                }
            } catch (_) {}
            try {
                const gl = document.createElement("canvas").getContext("webgl");
                if (gl) {
                    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
                    fp += "|" + (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : (gl.getParameter(gl.RENDERER) || ""));
                }
            } catch (_) {}
            parts.push(fp);
            const joined = parts.join("|");
            return "u-" + fnv1a(joined) + fnv1a(joined.split("").reverse().join(""));
        }

        function getOrCreateHwid() {
            const cached = gmRead(HWID_KEY, "");
            if (typeof cached === "string" && /^u-[0-9a-f]{16}$/.test(cached)) return cached;
            const fresh = computeHwid();
            gmWrite(HWID_KEY, fresh);
            return fresh;
        }

        function persist() {
            gmWrite(STORE_KEY, {
                key: KC.key,
                token: KC.token,
                plan: KC.plan,
                expiresAt: KC.expiresAt,
                lastValidAt: KC.lastValidAt
            });
        }

        function restore() {
            KC.hwid = getOrCreateHwid();
            const rec = gmRead(STORE_KEY, null);
            if (rec && typeof rec === "object") {
                KC.key = typeof rec.key === "string" ? rec.key : "";
                KC.token = typeof rec.token === "string" ? rec.token : "";
                KC.plan = typeof rec.plan === "string" ? rec.plan : "";
                KC.expiresAt = Number(rec.expiresAt) || 0;
                KC.lastValidAt = Number(rec.lastValidAt) || 0;
            }
            KC.status = (KC.token && KC.key) ? "checking" : "locked";
            if (!KC.token) KC.message = "Enter a license key to activate.";
        }

        function emit() {
            const snap = getSnapshot();
            for (const fn of KC.subscribers) {
                try { fn(snap); } catch (_) {}
            }
        }

        function isLocked() {
            return KC.status !== "valid";
        }

        function getSnapshot() {
            return {
                status: KC.status,
                plan: KC.plan,
                key: KC.key,
                expiresAt: KC.expiresAt,
                lastValidAt: KC.lastValidAt,
                message: KC.message,
                hwid: KC.hwid,
                locked: isLocked(),
                apiBase: apiBase()
            };
        }

        function errText(code) {
            return ERROR_TEXT[code] || ("Request failed: " + (code || "unknown"));
        }

        function applyServerPayload(json) {
            if (json.token) KC.token = String(json.token);
            if (json.plan) KC.plan = String(json.plan);
            if (Number.isFinite(Number(json.expiresAt))) KC.expiresAt = Number(json.expiresAt);
            KC.lastValidAt = Date.now();
        }

        async function activate(rawKey) {
            const key = normalizeKey(rawKey);
            if (!key) {
                KC.message = "Enter a key first.";
                emit();
                return { ok: false, error: "empty", message: KC.message };
            }
            KC.status = "checking";
            KC.message = "Contacting license server…";
            emit();
            try {
                const json = await httpJson(`${apiBase()}/v1/activate`, {
                    key,
                    hwid: KC.hwid,
                    version: UPGRADE_VERSION
                });
                if (!json || json.ok !== true) {
                    const code = (json && json.error) || "server_error";
                    KC.status = "locked";
                    KC.message = errText(code);
                    KC.key = key;
                    emit();
                    return { ok: false, error: code, message: KC.message };
                }
                KC.key = key;
                KC.token = "";
                KC.plan = "";
                KC.expiresAt = 0;
                applyServerPayload(json);
                KC.status = "valid";
                KC.message = "Activated. Plan: " + (KC.plan || "standard") + ".";
                persist();
                emit();
                return { ok: true, plan: KC.plan, expiresAt: KC.expiresAt };
            } catch (_) {
                KC.status = "locked";
                KC.message = "Cannot reach license server — online validation required.";
                emit();
                return { ok: false, error: "network", message: KC.message };
            }
        }

        async function refresh(opts = {}) {
            if (KC.checking) return KC.status === "valid";
            if (!KC.token || !KC.key) {
                KC.status = "locked";
                KC.message = "Enter a license key to activate.";
                emit();
                return false;
            }
            KC.checking = true;
            if (opts.showChecking) {
                KC.status = "checking";
                emit();
            }
            const endpoint = opts.heartbeat ? "/v1/heartbeat" : "/v1/validate";
            const body = {
                token: KC.token,
                hwid: KC.hwid,
                version: UPGRADE_VERSION
            };
            if (opts.heartbeat) {
                try {
                    const g = require("upgrade/guard.js").getStatus();
                    body.risk = g.risk;
                    body.moves = g.moves;
                } catch (_) {}
            }
            try {
                const json = await httpJson(`${apiBase()}${endpoint}`, body);
                KC.checking = false;
                KC.lastRefreshAt = Date.now();
                if (json && json.ok === true) {
                    applyServerPayload(json);
                    if (json.plan) KC.plan = String(json.plan);
                    KC.status = "valid";
                    KC.message = "";
                    persist();
                    emit();
                    return true;
                }
                const code = (json && json.error) || "server_error";
                if (code === "server_error" || String(code).startsWith("http_5")) {
                    KC.status = "locked";
                    KC.message = "License server unavailable — online validation required.";
                    emit();
                    return false;
                }
                if (code === "token_expired" || code === "invalid_token" || code === "hwid_mismatch" || code === "not_found" || code === "banned" || code === "revoked") {
                    KC.token = "";
                    persist();
                }
                KC.status = "locked";
                KC.message = errText(code);
                emit();
                return false;
            } catch (_) {
                KC.checking = false;
                KC.status = "locked";
                KC.message = "Offline — online license validation required. Reconnect to continue.";
                emit();
                return false;
            }
        }

        function deactivate() {
            KC.key = "";
            KC.token = "";
            KC.plan = "";
            KC.expiresAt = 0;
            KC.lastValidAt = 0;
            KC.status = "locked";
            KC.message = "Local license cleared.";
            persist();
            emit();
        }

        function init() {
            if (KC.inited) return;
            KC.inited = true;
            restore();
            refresh({ showChecking: false }).catch(() => {});
            // Always-online: short heartbeat so revocation, expiry and network loss lock quickly.
            KC.timers.push(setInterval(() => {
                if (KC.token) refresh({ heartbeat: true }).catch(() => {});
            }, 60 * 1000));
            document.addEventListener("visibilitychange", () => {
                if (document.visibilityState === "visible" && KC.token && (Date.now() - KC.lastRefreshAt) > 15000) {
                    refresh({ heartbeat: true }).catch(() => {});
                }
            });
            window.addEventListener("online", () => {
                if (KC.token) refresh({ heartbeat: true }).catch(() => {});
            });
            window.addEventListener("offline", () => {
                if (KC.status === "valid") {
                    KC.status = "locked";
                    KC.message = "Offline — online license validation required. Reconnect to continue.";
                    emit();
                }
            });
        }

        function subscribe(fn) {
            if (typeof fn === "function") KC.subscribers.add(fn);
            return () => KC.subscribers.delete(fn);
        }

        function normalizeKeyPublic(raw) { return normalizeKey(raw); }

        Object.assign(exports, {
            KC,
            init,
            activate,
            refresh,
            deactivate,
            isLocked,
            getSnapshot,
            subscribe,
            normalizeKey: normalizeKeyPublic,
            ERROR_TEXT
        });
    });

    // ------------------------------------------------------------------------
    // upgrade/stealth.js — native-call masking, webdriver spoof, pointer enrichment
    // ------------------------------------------------------------------------
    __BC.define("upgrade/stealth.js", function (module, exports, require) {
        const nativeMap = new WeakMap();
        const installed = {
            nativeMask: false,
            webdriver: false,
            pointer: false
        };

        function cfg() {
            try { return require("upgrade/guard.js").G.cfg; } catch (_) { return {}; }
        }

        function nativeText(name) {
            return `function ${name}() { [native code] }`;
        }

        function markNative(fn, name) {
            if (typeof fn !== "function") return fn;
            try {
                const cleanName = name || fn.name || "anonymous";
                nativeMap.set(fn, nativeText(cleanName));
                Object.defineProperty(fn, "name", { value: cleanName, configurable: true });
            } catch (_) {}
            return fn;
        }

        function installNativeMask() {
            if (installed.nativeMask) return;
            installed.nativeMask = true;
            try {
                const pageWin = require("core/config.js")._pageWin;
                const assignPageFn = require("core/config.js").assignPageFn;
                const targets = [
                    [pageWin, "requestAnimationFrame", "requestAnimationFrame"],
                    [pageWin, "cancelAnimationFrame", "cancelAnimationFrame"],
                    [pageWin, "fetch", "fetch"],
                    [pageWin.WebSocket && pageWin.WebSocket.prototype, "send", "send"],
                    [pageWin.XMLHttpRequest && pageWin.XMLHttpRequest.prototype, "open", "open"],
                    [pageWin.XMLHttpRequest && pageWin.XMLHttpRequest.prototype, "send", "send"],
                    [pageWin.EventTarget && pageWin.EventTarget.prototype, "addEventListener", "addEventListener"],
                    [pageWin.EventTarget && pageWin.EventTarget.prototype, "removeEventListener", "removeEventListener"],
                    [pageWin.Element && pageWin.Element.prototype, "setPointerCapture", "setPointerCapture"],
                    [pageWin.Element && pageWin.Element.prototype, "releasePointerCapture", "releasePointerCapture"]
                ];
                for (const [owner, prop, name] of targets) {
                    if (!owner || typeof owner[prop] !== "function") continue;
                    const current = owner[prop];
                    if (current.__upgCloaked) continue;
                    const wrapper = function () {
                        return current.apply(this, arguments);
                    };
                    try {
                        Object.defineProperty(wrapper, "__upgCloaked", { value: true, enumerable: false, configurable: false });
                    } catch (_) {}
                    markNative(wrapper, name);
                    assignPageFn(owner, prop, wrapper);
                }

                const pageFP = pageWin.Function && pageWin.Function.prototype;
                const origToString = pageFP && pageFP.toString;
                if (typeof origToString === "function" && !origToString.__upgCloaked) {
                    const wrappedToString = function toString() {
                        const hit = nativeMap.get(this);
                        if (typeof hit === "string") return hit;
                        return origToString.call(this);
                    };
                    try {
                        Object.defineProperty(wrappedToString, "__upgCloaked", { value: true, enumerable: false, configurable: false });
                    } catch (_) {}
                    nativeMap.set(wrappedToString, nativeText("toString"));
                    assignPageFn(pageFP, "toString", wrappedToString);
                }
            } catch (_) {}
        }

        function installWebdriverSpoof() {
            if (installed.webdriver) return;
            installed.webdriver = true;
            try {
                const pageWin = require("core/config.js")._pageWin;
                const navProto = pageWin.Navigator && pageWin.Navigator.prototype;
                if (!navProto) return;
                const desc = Object.getOwnPropertyDescriptor(navProto, "webdriver");
                const current = desc && typeof desc.get === "function" ? (() => { try { return desc.get.call(navigator); } catch (_) { return false; } })() : navigator.webdriver;
                if (current !== true) return;
                Object.defineProperty(navProto, "webdriver", {
                    get: () => false,
                    configurable: true
                });
            } catch (_) {}
        }

        function getPointSeed(x, y) {
            const n = Math.sin((Number(x) || 0) * 12.9898 + (Number(y) || 0) * 78.233) * 43758.5453;
            return n - Math.floor(n);
        }

        function enrichSimCursor(SimCursor) {
            if (!SimCursor || installed.pointer) return;
            installed.pointer = true;
            const origPointer = SimCursor.createPointerEvent;
            const origMouse = SimCursor.createMouseEvent;
            if (typeof origPointer === "function") {
                const wrapped = function createPointerEvent(type, init = {}) {
                    let safeInit = init;
                    if (cfg().pointerEnrich !== false) {
                        const x = Number(init.clientX) || 0;
                        const y = Number(init.clientY) || 0;
                        const seed = getPointSeed(x, y);
                        const down = type === "pointerdown" || Number(init.buttons) > 0;
                        safeInit = {
                            pointerId: 1,
                            pointerType: "mouse",
                            isPrimary: true,
                            width: 1,
                            height: 1,
                            pressure: down ? (type === "pointerdown" ? 0.5 : 0.47) : 0,
                            tangentialPressure: 0,
                            tiltX: Math.round((seed * 2 - 1) * 2),
                            tiltY: Math.round(((seed * 7) % 1) * 4 - 2),
                            ...init
                        };
                    }
                    return origPointer.call(this, type, safeInit);
                };
                markNative(wrapped, "createPointerEvent");
                SimCursor.createPointerEvent = wrapped;
            }
            if (typeof origMouse === "function") {
                const wrappedMouse = function createMouseEvent(type, init = {}) {
                    return origMouse.call(this, type, init);
                };
                markNative(wrappedMouse, "createMouseEvent");
                SimCursor.createMouseEvent = wrappedMouse;
            }
        }

        function install(requireRef) {
            const c = cfg();
            if (c.maskNative !== false) installNativeMask();
            if (c.spoofWebdriver !== false) installWebdriverSpoof();
        }

        Object.assign(exports, {
            install,
            installNativeMask,
            installWebdriverSpoof,
            enrichSimCursor,
            markNative
        });
    });

    // ------------------------------------------------------------------------
    // upgrade/ui-skin.js — modern skin, Guard & Key panes, lock screen, palette
    // ------------------------------------------------------------------------
    __BC.define("upgrade/ui-skin.js", function (module, exports, require) {
        const CSS = `
/* ===== BestChess v19 Upgrade Skin ===== */
#enginePanel {
    --upg-accent: var(--adv-accent, #58a6ff);
    --upg-good: #3fb950;
    --upg-warn: #d29922;
    --upg-bad: #f85149;
    --upg-surface: rgba(255,255,255,0.035);
    --upg-surface-2: rgba(255,255,255,0.06);
    border-radius: 16px !important;
    box-shadow: 0 24px 64px -12px rgba(0,0,0,0.82), 0 0 0 1px rgba(255,255,255,0.07) inset, 0 0 42px -18px rgba(56,139,253,0.55) !important;
}
#enginePanel::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 16px;
    padding: 1px;
    background: linear-gradient(135deg, rgba(88,166,255,0.55), rgba(63,185,80,0.25) 45%, rgba(255,255,255,0.05) 80%);
    -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    pointer-events: none;
    opacity: 0.75;
    z-index: 30;
}
#enginePanel #panelHeader {
    background: linear-gradient(180deg, rgba(88,166,255,0.10), rgba(255,255,255,0.015)) !important;
    border-bottom: 1px solid rgba(255,255,255,0.08) !important;
}
.upg-hdr-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 8px;
    border-radius: 999px;
    border: 1px solid rgba(255,255,255,0.12);
    background: rgba(255,255,255,0.04);
    color: var(--bot-t, #f0f6fc);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.04em;
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.15s ease, border-color 0.15s ease, transform 0.1s ease;
}
.upg-hdr-badge:hover { background: rgba(255,255,255,0.10); border-color: rgba(255,255,255,0.24); }
.upg-hdr-badge:active { transform: scale(0.97); }
.upg-hdr-badge .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--upg-good); box-shadow: 0 0 8px currentColor; flex: 0 0 auto; }
.upg-hdr-badge.is-warn .dot { background: var(--upg-warn); }
.upg-hdr-badge.is-bad .dot { background: var(--upg-bad); }
.upg-hdr-badge.is-bad { color: #ffb4ae; border-color: rgba(248,81,73,0.45); }
.upg-hdr-badge.is-good { color: #9be9a8; border-color: rgba(63,185,80,0.35); }
#panelTabs { gap: 4px; }
#panelTabs .seg-btn {
    position: relative;
    border-radius: 9px !important;
    transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease;
}
#panelTabs .seg-btn.active {
    background: linear-gradient(180deg, rgba(88,166,255,0.28), rgba(88,166,255,0.14)) !important;
    box-shadow: 0 0 0 1px rgba(88,166,255,0.38) inset, 0 2px 10px -4px rgba(88,166,255,0.55);
}
#panelTabs .upg-tab.active {
    background: linear-gradient(180deg, rgba(63,185,80,0.28), rgba(63,185,80,0.12)) !important;
    box-shadow: 0 0 0 1px rgba(63,185,80,0.40) inset, 0 2px 10px -4px rgba(63,185,80,0.5);
}
.upg-pane { display: none; flex-direction: column; gap: 8px; padding-bottom: 6px; }
#enginePanel[data-tab="guard"] #panelGrid,
#enginePanel[data-tab="key"] #panelGrid { display: none !important; }
#enginePanel[data-tab="guard"] #upgGuardPane { display: flex; }
#enginePanel[data-tab="key"] #upgKeyPane { display: flex; }
.upg-pane-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 2px 0; }
.upg-pane-title { font-size: 14px; font-weight: 800; letter-spacing: 0.01em; }
.upg-pane-sub { font-size: 10.5px; color: var(--bot-t-sec, #8b949e); margin-top: 1px; }
.upg-pill {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 3px 9px; border-radius: 999px; font-size: 10px; font-weight: 800;
    letter-spacing: 0.05em; text-transform: uppercase;
    background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12); color: var(--bot-t-sec, #8b949e);
    white-space: nowrap;
}
.upg-pill-good { color: #9be9a8; border-color: rgba(63,185,80,0.4); background: rgba(63,185,80,0.12); }
.upg-pill-warn { color: #f2cc60; border-color: rgba(210,153,34,0.45); background: rgba(210,153,34,0.12); }
.upg-pill-bad { color: #ffb4ae; border-color: rgba(248,81,73,0.45); background: rgba(248,81,73,0.12); }
.upg-card {
    background: linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0.022));
    border: 1px solid rgba(255,255,255,0.09);
    border-radius: 12px;
    padding: 10px;
    display: flex; flex-direction: column; gap: 8px;
    box-shadow: 0 6px 18px -10px rgba(0,0,0,0.6) inset;
}
.upg-card-title { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.07em; color: var(--bot-t-sec, #8b949e); }
.upg-risk-top { display: flex; align-items: baseline; justify-content: space-between; }
.upg-risk-lbl { font-size: 11.5px; font-weight: 600; color: var(--bot-t-sec, #8b949e); }
.upg-risk-num { font-size: 22px; font-weight: 900; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; line-height: 1; }
.upg-risk-track { height: 8px; border-radius: 999px; background: rgba(255,255,255,0.07); overflow: hidden; position: relative; }
.upg-risk-fill { height: 100%; width: 0%; border-radius: inherit; background: linear-gradient(90deg, #3fb950, #d29922 55%, #f85149); transition: width 0.35s ease; }
.upg-risk-meta { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 10.5px; color: var(--bot-t-sec, #8b949e); }
.upg-risk-meta b { color: var(--bot-t, #f0f6fc); font-family: ui-monospace, monospace; font-weight: 700; }
.upg-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 7px 8px; }
.upg-field { display: flex; flex-direction: column; gap: 3px; font-size: 10.5px; color: var(--bot-t-sec, #8b949e); font-weight: 600; }
.upg-field input, .upg-field select {
    width: 100%;
    height: 26px !important;
    padding: 2px 7px !important;
    border-radius: 7px !important;
    border: 1px solid rgba(255,255,255,0.12) !important;
    background: rgba(0,0,0,0.28) !important;
    color: var(--bot-t, #f0f6fc) !important;
    font-size: 11.5px !important;
    outline: none;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.upg-field input:focus { border-color: var(--upg-accent) !important; box-shadow: 0 0 0 2px rgba(88,166,255,0.18); }
.upg-readonly { height: 26px; display: flex; align-items: center; padding: 0 7px; border-radius: 7px; background: rgba(0,0,0,0.22); border: 1px solid rgba(255,255,255,0.08); font-size: 11px; color: var(--bot-t, #f0f6fc); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.upg-toggle {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    font-size: 11.5px; font-weight: 600; color: var(--bot-t, #f0f6fc);
    cursor: pointer; user-select: none; padding: 2px 0;
}
.upg-toggle input { position: absolute; opacity: 0; pointer-events: none; }
.upg-toggle i {
    flex: 0 0 auto; width: 32px; height: 18px; border-radius: 999px;
    background: rgba(255,255,255,0.12); position: relative;
    transition: background 0.16s ease; display: inline-block;
}
.upg-toggle i::after {
    content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px;
    border-radius: 50%; background: #dfe6ee; transition: transform 0.16s cubic-bezier(.2,.8,.2,1);
    box-shadow: 0 1px 3px rgba(0,0,0,0.45);
}
.upg-toggle input:checked + i { background: rgba(63,185,80,0.55); }
.upg-toggle input:checked + i::after { transform: translateX(14px); background: #fff; }
.upg-btn-row { display: flex; flex-wrap: wrap; gap: 6px; }
.upg-btn {
    height: 28px; padding: 0 11px; border-radius: 8px; cursor: pointer;
    border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.07);
    color: var(--bot-t, #f0f6fc); font-size: 11.5px; font-weight: 700; letter-spacing: 0.01em;
    transition: background 0.15s ease, border-color 0.15s ease, transform 0.08s ease;
    white-space: nowrap;
}
.upg-btn:hover { background: rgba(255,255,255,0.13); border-color: rgba(255,255,255,0.24); }
.upg-btn:active { transform: scale(0.975); }
.upg-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.upg-btn-primary { background: linear-gradient(180deg, #2f81f7, #1f6feb); border-color: rgba(88,166,255,0.65); color: #fff; box-shadow: 0 3px 12px -4px rgba(31,111,235,0.75); }
.upg-btn-primary:hover { background: linear-gradient(180deg, #4493ff, #2a7bf0); }
.upg-btn-ghost { background: transparent; }
.upg-btn-danger { background: rgba(248,81,73,0.15); border-color: rgba(248,81,73,0.45); color: #ffb4ae; }
.upg-hint { font-size: 10.5px; line-height: 1.45; color: var(--bot-t-sec, #8b949e); }
.upg-hint.is-bad { color: #ffb4ae; }
.upg-hint.is-good { color: #9be9a8; }
.upg-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace !important; }
.upg-lic-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11.5px; color: var(--bot-t-sec, #8b949e); }
.upg-lic-row b { color: var(--bot-t, #f0f6fc); font-weight: 700; font-size: 11.5px; max-width: 62%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.upg-key-row { display: flex; gap: 6px; align-items: center; }
.upg-key-row input {
    flex: 1 1 auto; min-width: 0; height: 30px; padding: 0 9px;
    border-radius: 8px; border: 1px solid rgba(255,255,255,0.14);
    background: rgba(0,0,0,0.3); color: var(--bot-t, #f0f6fc);
    font-size: 12px; letter-spacing: 0.04em; outline: none;
}
.upg-key-row input:focus { border-color: var(--upg-accent); box-shadow: 0 0 0 2px rgba(88,166,255,0.18); }
.upg-kv { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 10px; color: var(--bot-t-sec, #8b949e); }
.upg-kv code { font-size: 10px; opacity: 0.85; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 74%; }
#upgLockOverlay {
    display: none; position: absolute; inset: 0; z-index: 60;
    flex-direction: column; align-items: center; justify-content: center; gap: 12px;
    padding: 22px; text-align: center;
    background: radial-gradient(120% 90% at 50% 0%, rgba(31,111,235,0.22), rgba(10,13,18,0.97) 60%);
    border-radius: inherit;
    backdrop-filter: blur(18px);
    pointer-events: auto;
}
#enginePanel.upg-locked > #upgLockOverlay { display: flex; }
#enginePanel.upg-locked #panelContent { display: none !important; }
.upg-lock-badge { width: 46px; height: 46px; border-radius: 14px; display: flex; align-items: center; justify-content: center; background: linear-gradient(135deg, rgba(88,166,255,0.28), rgba(63,185,80,0.18)); border: 1px solid rgba(255,255,255,0.14); color: #fff; box-shadow: 0 8px 28px -8px rgba(88,166,255,0.65); }
.upg-lock-title { font-size: 16px; font-weight: 900; letter-spacing: 0.01em; }
.upg-lock-sub { font-size: 11px; color: var(--bot-t-sec, #8b949e); line-height: 1.5; max-width: 300px; }
.upg-lock-form { display: flex; flex-direction: column; gap: 7px; width: 100%; max-width: 300px; }
.upg-lock-form input {
    height: 34px; border-radius: 9px; border: 1px solid rgba(255,255,255,0.16);
    background: rgba(0,0,0,0.35); color: #fff; text-align: center;
    font-size: 12.5px; letter-spacing: 0.06em; outline: none;
}
.upg-lock-form input:focus { border-color: var(--upg-accent); box-shadow: 0 0 0 2px rgba(88,166,255,0.22); }
.upg-lock-foot { font-size: 10px; color: var(--bot-t-sec, #8b949e); display: flex; gap: 10px; align-items: center; justify-content: center; flex-wrap: wrap; }
.upg-lock-foot button { background: none; border: none; color: var(--upg-accent); cursor: pointer; font-size: 10px; text-decoration: underline; padding: 0; }
.upg-lock-adv { width: 100%; max-width: 300px; text-align: left; font-size: 10px; color: var(--bot-t-sec, #8b949e); }
.upg-lock-adv summary { cursor: pointer; text-align: center; user-select: none; }
.upg-lock-adv .upg-key-row { margin-top: 6px; }
#upgToasts { position: absolute; right: 10px; bottom: 10px; z-index: 55; display: flex; flex-direction: column; gap: 6px; align-items: flex-end; pointer-events: none; max-width: 86%; }
.upg-toast {
    padding: 7px 11px; border-radius: 10px; font-size: 11px; font-weight: 600;
    background: rgba(13,17,23,0.96); border: 1px solid rgba(255,255,255,0.14);
    color: #f0f6fc; box-shadow: 0 10px 28px -10px rgba(0,0,0,0.8);
    animation: upgToastIn 0.22s cubic-bezier(.2,.8,.2,1);
    max-width: 100%;
}
.upg-toast.is-bad { border-color: rgba(248,81,73,0.5); }
.upg-toast.is-good { border-color: rgba(63,185,80,0.5); }
.upg-toast.is-warn { border-color: rgba(210,153,34,0.55); }
@keyframes upgToastIn { from { opacity: 0; transform: translateY(6px) scale(0.98); } to { opacity: 1; transform: none; } }
#upgPalette {
    display: none; position: fixed; inset: 0; z-index: 2147483646;
    background: rgba(4,7,12,0.55); backdrop-filter: blur(6px);
    align-items: flex-start; justify-content: center; padding-top: 14vh;
    pointer-events: auto;
}
#upgPalette.open { display: flex; }
.upg-pal-box {
    width: min(440px, calc(100vw - 24px)); border-radius: 14px; overflow: hidden;
    background: rgba(16,20,27,0.98); border: 1px solid rgba(255,255,255,0.12);
    box-shadow: 0 30px 80px -20px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.04) inset;
    color: #f0f6fc; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
.upg-pal-box input {
    width: 100%; height: 44px; padding: 0 14px; border: none; outline: none;
    background: transparent; color: #f0f6fc; font-size: 13.5px;
    border-bottom: 1px solid rgba(255,255,255,0.08); box-sizing: border-box;
}
.upg-pal-list { max-height: 280px; overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.upg-pal-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 8px; font-size: 12px; cursor: pointer; color: #dfe6ee; }
.upg-pal-item small { color: #8b949e; font-size: 10px; }
.upg-pal-item.active, .upg-pal-item:hover { background: rgba(88,166,255,0.18); color: #fff; }
.upg-pal-foot { display: flex; gap: 14px; padding: 7px 12px; border-top: 1px solid rgba(255,255,255,0.07); font-size: 10px; color: #8b949e; }
`;
        // (closing backtick on next line keeps the CSS template readable)

        let installedRefs = null;
        let palIndex = 0;
        let palFiltered = [];
        let toastTimer = null;

        function toast(msg, kind) {
            if (!installedRefs) return;
            const box = installedRefs.toasts;
            if (!box) return;
            const el = document.createElement("div");
            el.className = "upg-toast" + (kind ? " is-" + kind : "");
            el.textContent = String(msg);
            box.appendChild(el);
            while (box.children.length > 4) box.removeChild(box.firstChild);
            setTimeout(() => { try { el.remove(); } catch (_) {} }, 4200);
        }

        function fmtDuration(ms) {
            ms = Math.max(0, Math.round(ms));
            const s = Math.floor(ms / 1000);
            const m = Math.floor(s / 60);
            const h = Math.floor(m / 60);
            const d = Math.floor(h / 24);
            if (d > 0) return d + "d " + (h % 24) + "h";
            if (h > 0) return h + "h " + (m % 60) + "m";
            if (m > 0) return m + "m " + (s % 60) + "s";
            return s + "s";
        }

        function fmtDate(ms) {
            if (!ms) return "—";
            try { return new Date(ms).toLocaleString(); } catch (_) { return "—"; }
        }

        function copyText(text) {
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(text).catch(() => {});
                    return true;
                }
            } catch (_) {}
            try {
                const ta = document.createElement("textarea");
                ta.value = text;
                ta.style.position = "fixed";
                ta.style.opacity = "0";
                document.body.appendChild(ta);
                ta.select();
                document.execCommand("copy");
                ta.remove();
                return true;
            } catch (_) { return false; }
        }

        function bindStopDrag(el) {
            ["pointerdown", "mousedown", "touchstart"].forEach((t) => {
                el.addEventListener(t, (e) => { e.stopPropagation(); }, { passive: true });
            });
        }

        function setPanelTab(tab) {
            const { state } = require("core/state.js");
            const panel = state.ui?.panel;
            if (!panel) return;
            state.activeMainTab = tab;
            panel.dataset.tab = tab;
            const shadow = state.shadow;
            const map = { engine: "tabEngine", features: "tabFeatures", guard: "upgTabGuard", key: "upgTabKey" };
            for (const [k, id] of Object.entries(map)) {
                const el = shadow.getElementById(id);
                if (el) el.classList.toggle("active", k === tab);
            }
        }

        function syncTabButtons() {
            const { state } = require("core/state.js");
            const shadow = state.shadow;
            const panel = state.ui?.panel;
            if (!shadow || !panel) return;
            const tab = panel.dataset.tab || state.activeMainTab || "engine";
            const map = { engine: "tabEngine", features: "tabFeatures", guard: "upgTabGuard", key: "upgTabKey" };
            for (const [k, id] of Object.entries(map)) {
                const el = shadow.getElementById(id);
                if (el) el.classList.toggle("active", k === tab);
            }
        }

        function refreshGuardUI() {
            if (!installedRefs) return;
            const r = installedRefs;
            const { state, settings } = require("core/state.js");
            const guard = require("upgrade/guard.js");
            const s = guard.getStatus();
            const c = s.cfg;

            const activeInGuard = (() => {
                try {
                    const ae = state.shadow && state.shadow.activeElement;
                    return Boolean(ae && r.guardPane.contains(ae));
                } catch (_) { return false; }
            })();
            if (!activeInGuard) {
                r.inMinReact.value = c.minReactionMs;
                r.inJitterMs.value = c.jitterMs;
                r.inJitterRate.value = Math.round(c.jitterRate * 100);
                r.inMaxGph.value = c.maxGamesPerHour;
                r.inRiskPause.value = c.riskPauseAt;
                r.inGamesBreak.value = c.gamesBeforeBreak;
                r.inBreakMin.value = c.breakMinutes;
                r.chkPauseHidden.checked = c.pauseHidden;
                r.chkAutoPause.checked = c.autoPause;
                r.chkBreaks.checked = c.breakEnabled;
                r.chkMaskNative.checked = c.maskNative;
                r.chkSpoofWd.checked = c.spoofWebdriver;
                r.chkPtrEnrich.checked = c.pointerEnrich;
            }

            r.riskNum.textContent = s.risk;
            r.riskFill.style.width = Math.max(3, s.risk) + "%";
            const riskColor = s.level === "high" ? "#f85149" : (s.level === "medium" ? "#d29922" : "#3fb950");
            r.riskNum.style.color = riskColor;
            r.statMean.textContent = s.meanMs ? (s.meanMs + " ms") : "–";
            r.statCv.textContent = s.moves >= 5 ? s.cv.toFixed(2) : "–";
            r.statGph.textContent = s.gamesHour;
            r.statBlocked.textContent = s.hiddenBlocks;

            let detail = "Active";
            let pillClass = "upg-pill upg-pill-good";
            let pillText = "Active";
            if (s.breakActive) {
                detail = "Break · " + fmtDuration(s.breakRemainingMs);
                pillClass = "upg-pill upg-pill-warn";
                pillText = "Break";
            } else if (s.paused) {
                const why = s.pauseReason === "risk" ? "Auto-paused (risk)" : "Paused";
                detail = why;
                pillClass = "upg-pill upg-pill-warn";
                pillText = "Paused";
            } else if (require("upgrade/key-client.js").isLocked()) {
                detail = "Locked — activate key";
                pillClass = "upg-pill upg-pill-bad";
                pillText = "Locked";
            }
            r.guardDetail.textContent = detail;
            r.guardStatePill.className = pillClass;
            r.guardStatePill.textContent = pillText;
            r.btnPause.textContent = s.paused ? "Resume automation" : "Pause automation";
            r.btnPause.classList.toggle("upg-btn-danger", s.paused);

            // Header badges
            const riskBadge = r.riskBadge;
            if (riskBadge) {
                riskBadge.classList.toggle("is-good", s.level === "low");
                riskBadge.classList.toggle("is-warn", s.level === "medium");
                riskBadge.classList.toggle("is-bad", s.level === "high");
                const lbl = riskBadge.querySelector(".lbl");
                if (lbl) lbl.textContent = "RISK " + s.risk;
            }
        }

        function refreshKeyUI() {
            if (!installedRefs) return;
            const r = installedRefs;
            const kc = require("upgrade/key-client.js");
            const s = kc.getSnapshot();
            const statusText = s.status === "valid" ? "Active"
                : s.status === "checking" ? "Checking…"
                : "Locked";
            const pillClass = s.status === "valid" ? "upg-pill upg-pill-good"
                : s.status === "checking" ? "upg-pill"
                : "upg-pill upg-pill-bad";

            if (r.keyStatePill) {
                r.keyStatePill.className = pillClass;
                r.keyStatePill.textContent = statusText;
            }
            if (r.keyPlan) r.keyPlan.textContent = s.plan || "—";
            if (r.keyExp) r.keyExp.textContent = s.expiresAt ? fmtDate(s.expiresAt) : "—";
            if (r.keyChecked) r.keyChecked.textContent = s.lastValidAt ? fmtDate(s.lastValidAt) : "—";
            if (r.keyHwid) r.keyHwid.textContent = s.hwid || "—";
            if (r.keyMsg) {
                r.keyMsg.textContent = s.message || "";
                r.keyMsg.classList.toggle("is-bad", s.locked && Boolean(s.message));
                r.keyMsg.classList.toggle("is-good", s.status === "valid");
            }
            if (r.lockHwid) r.lockHwid.textContent = s.hwid || "—";
            const activeInKey = (() => {
                try {
                    const ae = require("core/state.js").state.shadow && require("core/state.js").state.shadow.activeElement;
                    return Boolean(ae && r.keyPane.contains(ae));
                } catch (_) { return false; }
            })();
            if (r.keyInput && s.key && !r.keyInput.value && !activeInKey) {
                r.keyInput.value = s.key;
            }
            if (r.lockHwid) r.lockHwid.textContent = s.hwid || "—";
            if (r.lockMsg) {
                r.lockMsg.textContent = s.message && s.status !== "locked" ? s.message : (s.message || "");
                r.lockMsg.classList.toggle("is-bad", s.status === "locked");
            }

            const keyBadge = r.keyBadge;
            if (keyBadge) {
                keyBadge.classList.toggle("is-good", s.status === "valid");
                keyBadge.classList.toggle("is-warn", s.status === "checking");
                keyBadge.classList.toggle("is-bad", s.status === "locked");
                const lbl = keyBadge.querySelector(".lbl");
                if (lbl) lbl.textContent = s.status === "valid" ? (s.plan ? s.plan.toUpperCase().slice(0, 10) : "PRO") : statusText.toUpperCase();
            }

            const panel = r.panel;
            if (panel) panel.classList.toggle("upg-locked", s.locked);
        }

        function buildPalette(shadow) {
            const wrap = document.createElement("div");
            wrap.id = "upgPalette";
            wrap.innerHTML = `
                <div class="upg-pal-box">
                    <input id="upgPalInput" type="text" placeholder="Type a command…" spellcheck="false" autocomplete="off">
                    <div id="upgPalList" class="upg-pal-list"></div>
                    <div class="upg-pal-foot"><span>↑↓ navigate</span><span>↵ run</span><span>esc close</span></div>
                </div>`;
            shadow.appendChild(wrap);

            const input = wrap.querySelector("#upgPalInput");
            const list = wrap.querySelector("#upgPalList");
            let actions = [];

            const close = () => { wrap.classList.remove("open"); input.value = ""; };
            const open = () => {
                const { state, settings } = require("core/state.js");
                const guard = require("upgrade/guard.js");
                const kc = require("upgrade/key-client.js");
                const st = guard.getStatus();
                actions = [
                    { label: "Open Engine tab", hint: "tab", run: () => setPanelTab("engine") },
                    { label: "Open Features tab", hint: "tab", run: () => setPanelTab("features") },
                    { label: "Open Session Guardian", hint: "tab", run: () => setPanelTab("guard") },
                    { label: "Open Cloud License", hint: "tab", run: () => setPanelTab("key") },
                    { label: st.paused ? "Resume automation" : "Pause automation", hint: "guard", run: () => guard.togglePause() },
                    { label: "Take a 5-minute break", hint: "guard", run: () => guard.takeBreak(5) },
                    { label: "Reset risk statistics", hint: "guard", run: () => guard.resetStats() },
                    { label: (settings.autoMove ? "Disable" : "Enable") + " Auto-Move", hint: "toggle", run: () => { settings.autoMove = !settings.autoMove; try { require("ui/update-ui.js").syncAllUI(); } catch (_) {} } },
                    { label: (settings.autoRun ? "Disable" : "Enable") + " Auto-Analyze", hint: "toggle", run: () => { settings.autoRun = !settings.autoRun; try { require("ui/update-ui.js").syncAllUI(); } catch (_) {} } },
                    { label: (settings.humanMode ? "Disable" : "Enable") + " Human Mode", hint: "toggle", run: () => { settings.humanMode = !settings.humanMode; try { require("ui/update-ui.js").syncAllUI(); } catch (_) {} } },
                    { label: (settings.simulateMouse ? "Disable" : "Enable") + " Simulated Mouse", hint: "toggle", run: () => { settings.simulateMouse = !settings.simulateMouse; try { require("ui/update-ui.js").syncAllUI(); } catch (_) {} } },
                    { label: (settings.streamerMode ? "Disable" : "Enable") + " Streamer Mode", hint: "toggle", run: () => { settings.streamerMode = !settings.streamerMode; try { require("ui/update-ui.js").syncAllUI(); } catch (_) {} } },
                    { label: "Re-verify license with server", hint: "key", run: () => { kc.refresh({ showChecking: true, heartbeat: true }); } },
                    { label: "Copy HWID", hint: "key", run: () => { copyText(kc.getSnapshot().hwid); toast("HWID copied", "good"); } }
                ];
                render("");
                wrap.classList.add("open");
                setTimeout(() => { try { input.focus(); } catch (_) {} }, 20);
            };
            const render = (q) => {
                const needle = String(q || "").trim().toLowerCase();
                palFiltered = actions.filter((a) => !needle || a.label.toLowerCase().includes(needle) || a.hint.includes(needle));
                palIndex = Math.min(palIndex, Math.max(0, palFiltered.length - 1));
                list.innerHTML = "";
                if (!palFiltered.length) {
                    const empty = document.createElement("div");
                    empty.className = "upg-pal-item";
                    empty.textContent = "No matching commands";
                    list.appendChild(empty);
                    return;
                }
                palFiltered.forEach((a, i) => {
                    const row = document.createElement("div");
                    row.className = "upg-pal-item" + (i === palIndex ? " active" : "");
                    const main = document.createElement("span");
                    main.textContent = a.label;
                    const hint = document.createElement("small");
                    hint.textContent = a.hint;
                    row.appendChild(main);
                    row.appendChild(hint);
                    row.addEventListener("pointerdown", (e) => e.preventDefault());
                    row.addEventListener("click", () => { close(); try { a.run(); } catch (_) {} });
                    list.appendChild(row);
                });
            };
            const runActive = () => {
                const a = palFiltered[palIndex];
                if (a) { close(); try { a.run(); } catch (_) {} }
            };
            input.addEventListener("input", () => { palIndex = 0; render(input.value); });
            input.addEventListener("keydown", (e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); palIndex = Math.min(palFiltered.length - 1, palIndex + 1); render(input.value); }
                else if (e.key === "ArrowUp") { e.preventDefault(); palIndex = Math.max(0, palIndex - 1); render(input.value); }
                else if (e.key === "Enter") { e.preventDefault(); runActive(); }
                else if (e.key === "Escape") { e.preventDefault(); close(); }
                e.stopPropagation();
            });
            wrap.addEventListener("click", (e) => { if (e.target === wrap) close(); });

            window.addEventListener("keydown", (e) => {
                const isPaletteKey = (e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || "").toLowerCase() === "k";
                if (isPaletteKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (wrap.classList.contains("open")) close(); else open();
                } else if (e.key === "Escape" && wrap.classList.contains("open")) {
                    close();
                }
            }, true);
            return { wrap, close, open };
        }

        function install(requireRef) {
            const { state, settings } = requireRef("core/state.js");
            if (!state.shadow || !state.ui?.panel) return;
            if (state._upgUiInstalled) {
                if (installedRefs) { try { refreshGuardUI(); refreshKeyUI(); } catch (_) {} }
                return;
            }
            state._upgUiInstalled = true;

            const shadow = state.shadow;
            const panel = state.ui.panel;

            const style = document.createElement("style");
            style.id = "upgStyles";
            style.textContent = CSS;
            shadow.appendChild(style);

            // Header badges
            const headerRight = panel.querySelector("#panelHeader .header-right");
            let keyBadge = null, riskBadge = null;
            if (headerRight) {
                keyBadge = document.createElement("button");
                keyBadge.type = "button";
                keyBadge.id = "upgKeyBadge";
                keyBadge.className = "upg-hdr-badge";
                keyBadge.title = "Cloud license status";
                keyBadge.innerHTML = `<span class="dot"></span><span class="lbl">KEY</span>`;
                bindStopDrag(keyBadge);
                keyBadge.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); setPanelTab("key"); });

                riskBadge = document.createElement("button");
                riskBadge.type = "button";
                riskBadge.id = "upgRiskBadge";
                riskBadge.className = "upg-hdr-badge";
                riskBadge.title = "Open Session Guardian";
                riskBadge.innerHTML = `<span class="dot"></span><span class="lbl">RISK 0</span>`;
                bindStopDrag(riskBadge);
                riskBadge.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); setPanelTab("guard"); });

                headerRight.insertBefore(riskBadge, headerRight.firstChild);
                headerRight.insertBefore(keyBadge, headerRight.firstChild);
            }

            // Tabs
            const tabs = panel.querySelector("#panelTabs");
            const tabGuard = document.createElement("button");
            tabGuard.type = "button";
            tabGuard.id = "upgTabGuard";
            tabGuard.className = "seg-btn upg-tab";
            tabGuard.textContent = "Guard";
            tabGuard.addEventListener("click", () => setPanelTab("guard"));
            const tabKey = document.createElement("button");
            tabKey.type = "button";
            tabKey.id = "upgTabKey";
            tabKey.className = "seg-btn upg-tab";
            tabKey.textContent = "Key";
            tabKey.addEventListener("click", () => setPanelTab("key"));
            if (tabs) { tabs.appendChild(tabGuard); tabs.appendChild(tabKey); }

            // Keep original tab buttons in sync when clicked
            const origTabE = panel.querySelector("#tabEngine");
            const origTabF = panel.querySelector("#tabFeatures");
            if (origTabE) origTabE.addEventListener("click", () => setTimeout(syncTabButtons, 0));
            if (origTabF) origTabF.addEventListener("click", () => setTimeout(syncTabButtons, 0));

            // Panes
            const inner = panel.querySelector("#panelInner") || panel.querySelector("#panelContent");
            const guardPane = document.createElement("div");
            guardPane.id = "upgGuardPane";
            guardPane.className = "upg-pane";
            guardPane.innerHTML = `
                <div class="upg-pane-head">
                    <div>
                        <div class="upg-pane-title">Session Guardian</div>
                        <div class="upg-pane-sub">Behavioral pacing · break enforcement · risk monitor</div>
                    </div>
                    <span id="upgGuardStatePill" class="upg-pill upg-pill-good">Active</span>
                </div>
                <div class="upg-card upg-risk-card">
                    <div class="upg-risk-top">
                        <span class="upg-risk-lbl">Estimated detection risk</span>
                        <span id="upgRiskNum" class="upg-risk-num">0</span>
                    </div>
                    <div class="upg-risk-track"><div id="upgRiskFill" class="upg-risk-fill"></div></div>
                    <div class="upg-risk-meta">
                        <span>Reaction μ <b id="upgStatMean">–</b></span>
                        <span>CV <b id="upgStatCv">–</b></span>
                        <span>Games/h <b id="upgStatGph">0</b></span>
                        <span>Hidden blocks <b id="upgStatBlocked">0</b></span>
                    </div>
                </div>
                <div class="upg-card">
                    <div class="upg-card-title">Pacing &amp; timing</div>
                    <div class="upg-grid2">
                        <label class="upg-field"><span>Min reaction (ms)</span><input type="number" id="upgInMinReact" min="0" max="2000" step="10"></label>
                        <label class="upg-field"><span>Jitter base (ms)</span><input type="number" id="upgInJitterMs" min="0" max="2000" step="20"></label>
                        <label class="upg-field"><span>Jitter chance (%)</span><input type="number" id="upgInJitterRate" min="0" max="100" step="5"></label>
                        <label class="upg-field"><span>Max games / hour</span><input type="number" id="upgInMaxGph" min="0" max="60" step="1"></label>
                    </div>
                    <label class="upg-toggle"><span>Auto-pause when risk is high</span><input type="checkbox" id="upgChkAutoPause"><i></i></label>
                    <div class="upg-grid2">
                        <label class="upg-field"><span>Auto-pause threshold</span><input type="number" id="upgInRiskPause" min="40" max="100" step="1"></label>
                        <label class="upg-field"><span>Status</span><div id="upgGuardDetail" class="upg-readonly">Active</div></label>
                    </div>
                </div>
                <div class="upg-card">
                    <div class="upg-card-title">Hidden tab &amp; session breaks</div>
                    <label class="upg-toggle"><span>Pause automation while tab is hidden</span><input type="checkbox" id="upgChkPauseHidden"><i></i></label>
                    <label class="upg-toggle"><span>Enforce session breaks</span><input type="checkbox" id="upgChkBreaks"><i></i></label>
                    <div class="upg-grid2">
                        <label class="upg-field"><span>Games before break</span><input type="number" id="upgInGamesBreak" min="1" max="50" step="1"></label>
                        <label class="upg-field"><span>Break length (min)</span><input type="number" id="upgInBreakMin" min="1" max="120" step="1"></label>
                    </div>
                    <div class="upg-btn-row">
                        <button type="button" id="upgBtnPause" class="upg-btn">Pause automation</button>
                        <button type="button" id="upgBtnBreak" class="upg-btn">Take 5-min break</button>
                        <button type="button" id="upgBtnResetRisk" class="upg-btn upg-btn-ghost">Reset stats</button>
                    </div>
                </div>
                <div class="upg-card">
                    <div class="upg-card-title">Stealth hardening</div>
                    <label class="upg-toggle"><span>Mask injected functions as native</span><input type="checkbox" id="upgChkMaskNative"><i></i></label>
                    <label class="upg-toggle"><span>Neutralize navigator.webdriver</span><input type="checkbox" id="upgChkSpoofWd"><i></i></label>
                    <label class="upg-toggle"><span>Enrich synthetic pointer events</span><input type="checkbox" id="upgChkPtrEnrich"><i></i></label>
                    <div class="upg-hint">Re-cloaks WebSocket, fetch, XHR, RAF and listener wrappers with native-looking descriptors. Pointer enrichment adds pressure, tilt, contact size and pointer type to simulated moves.</div>
                </div>`;
            inner.appendChild(guardPane);

            const keyPane = document.createElement("div");
            keyPane.id = "upgKeyPane";
            keyPane.className = "upg-pane";
            keyPane.innerHTML = `
                <div class="upg-pane-head">
                    <div>
                        <div class="upg-pane-title">Cloud License</div>
                        <div class="upg-pane-sub">HWID-bound access key · validated online, always connected</div>
                    </div>
                    <span id="upgKeyStatePill" class="upg-pill">Checking…</span>
                </div>
                <div class="upg-card">
                    <div class="upg-lic-row"><span>Plan</span><b id="upgKeyPlan">—</b></div>
                    <div class="upg-lic-row"><span>Expires</span><b id="upgKeyExp">—</b></div>
                    <div class="upg-lic-row"><span>Last verified</span><b id="upgKeyChecked">—</b></div>
                    <div class="upg-lic-row"><span>HWID</span><b id="upgKeyHwid" class="upg-mono">—</b></div>
                    <div class="upg-btn-row">
                        <button type="button" id="upgBtnCopyHwid" class="upg-btn upg-btn-ghost">Copy HWID</button>
                        <button type="button" id="upgBtnReverify" class="upg-btn">Re-verify now</button>
                    </div>
                </div>
                <div class="upg-card">
                    <div class="upg-card-title">Activate key</div>
                    <div class="upg-key-row">
                        <input type="text" id="upgKeyInput" class="upg-mono" placeholder="ECH0-XXXX-XXXX-XXXX-XXXX" spellcheck="false" autocomplete="off">
                        <button type="button" id="upgBtnActivate" class="upg-btn upg-btn-primary">Activate</button>
                    </div>
                    <div id="upgKeyMsg" class="upg-hint"></div>
                    <div class="upg-btn-row">
                        <button type="button" id="upgBtnDeactivate" class="upg-btn upg-btn-ghost">Clear local key</button>
                    </div>
                </div>`;
            inner.appendChild(keyPane);

            // Lock overlay
            const lock = document.createElement("div");
            lock.id = "upgLockOverlay";
            lock.innerHTML = `
                <div class="upg-lock-badge">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                </div>
                <div class="upg-lock-title">Activation required</div>
                <div class="upg-lock-sub">This build is locked to a licensed device. Enter your access key to unlock the panel.</div>
                <div class="upg-lock-form">
                    <input type="text" id="upgLockInput" class="upg-mono" placeholder="ECH0-XXXX-XXXX-XXXX-XXXX" spellcheck="false" autocomplete="off">
                    <button type="button" id="upgLockBtn" class="upg-btn upg-btn-primary">Activate license</button>
                </div>
                <div id="upgLockMsg" class="upg-hint"></div>
                <div class="upg-lock-foot">
                    <span>HWID: <code id="upgLockHwid" class="upg-mono"></code></span>
                    <button type="button" id="upgLockCopy">copy</button>
                </div>`;
            panel.appendChild(lock);

            // Toasts
            const toasts = document.createElement("div");
            toasts.id = "upgToasts";
            panel.appendChild(toasts);

            const refs = {
                panel, guardPane, keyPane, keyBadge, riskBadge, toasts,
                guardStatePill: guardPane.querySelector("#upgGuardStatePill"),
                riskNum: guardPane.querySelector("#upgRiskNum"),
                riskFill: guardPane.querySelector("#upgRiskFill"),
                statMean: guardPane.querySelector("#upgStatMean"),
                statCv: guardPane.querySelector("#upgStatCv"),
                statGph: guardPane.querySelector("#upgStatGph"),
                statBlocked: guardPane.querySelector("#upgStatBlocked"),
                guardDetail: guardPane.querySelector("#upgGuardDetail"),
                inMinReact: guardPane.querySelector("#upgInMinReact"),
                inJitterMs: guardPane.querySelector("#upgInJitterMs"),
                inJitterRate: guardPane.querySelector("#upgInJitterRate"),
                inMaxGph: guardPane.querySelector("#upgInMaxGph"),
                inRiskPause: guardPane.querySelector("#upgInRiskPause"),
                inGamesBreak: guardPane.querySelector("#upgInGamesBreak"),
                inBreakMin: guardPane.querySelector("#upgInBreakMin"),
                chkPauseHidden: guardPane.querySelector("#upgChkPauseHidden"),
                chkAutoPause: guardPane.querySelector("#upgChkAutoPause"),
                chkBreaks: guardPane.querySelector("#upgChkBreaks"),
                chkMaskNative: guardPane.querySelector("#upgChkMaskNative"),
                chkSpoofWd: guardPane.querySelector("#upgChkSpoofWd"),
                chkPtrEnrich: guardPane.querySelector("#upgChkPtrEnrich"),
                btnPause: guardPane.querySelector("#upgBtnPause"),
                btnBreak: guardPane.querySelector("#upgBtnBreak"),
                btnResetRisk: guardPane.querySelector("#upgBtnResetRisk"),
                keyStatePill: keyPane.querySelector("#upgKeyStatePill"),
                keyPlan: keyPane.querySelector("#upgKeyPlan"),
                keyExp: keyPane.querySelector("#upgKeyExp"),
                keyChecked: keyPane.querySelector("#upgKeyChecked"),
                keyHwid: keyPane.querySelector("#upgKeyHwid"),
                keyMsg: keyPane.querySelector("#upgKeyMsg"),
                keyInput: keyPane.querySelector("#upgKeyInput"),
                btnActivate: keyPane.querySelector("#upgBtnActivate"),
                btnDeactivate: keyPane.querySelector("#upgBtnDeactivate"),
                btnCopyHwid: keyPane.querySelector("#upgBtnCopyHwid"),
                btnReverify: keyPane.querySelector("#upgBtnReverify"),
                lockInput: lock.querySelector("#upgLockInput"),
                lockBtn: lock.querySelector("#upgLockBtn"),
                lockMsg: lock.querySelector("#upgLockMsg"),
                lockHwid: lock.querySelector("#upgLockHwid"),
                lockCopy: lock.querySelector("#upgLockCopy")
            };
            installedRefs = refs;

            const guard = requireRef("upgrade/guard.js");
            const kc = requireRef("upgrade/key-client.js");

            const bindNumber = (el, key, transform) => {
                el.addEventListener("change", () => {
                    const raw = Number(el.value);
                    if (!Number.isFinite(raw)) return;
                    guard.G.cfg[key] = transform ? transform(raw) : raw;
                    guard.saveCfg();
                    refreshGuardUI();
                });
            };
            const bindCheck = (el, key, after) => {
                el.addEventListener("change", () => {
                    guard.G.cfg[key] = Boolean(el.checked);
                    guard.saveCfg();
                    if (after) after();
                    refreshGuardUI();
                });
            };

            bindNumber(refs.inMinReact, "minReactionMs", (v) => guard.clamp(v, 0, 2000));
            bindNumber(refs.inJitterMs, "jitterMs", (v) => guard.clamp(v, 0, 2000));
            bindNumber(refs.inJitterRate, "jitterRate", (v) => guard.clamp(v, 0, 100) / 100);
            bindNumber(refs.inMaxGph, "maxGamesPerHour", (v) => guard.clamp(Math.round(v), 0, 60));
            bindNumber(refs.inRiskPause, "riskPauseAt", (v) => guard.clamp(Math.round(v), 40, 100));
            bindNumber(refs.inGamesBreak, "gamesBeforeBreak", (v) => guard.clamp(Math.round(v), 1, 50));
            bindNumber(refs.inBreakMin, "breakMinutes", (v) => guard.clamp(Math.round(v), 1, 120));

            bindCheck(refs.chkPauseHidden, "pauseHidden");
            bindCheck(refs.chkAutoPause, "autoPause");
            bindCheck(refs.chkBreaks, "breakEnabled");
            bindCheck(refs.chkMaskNative, "maskNative", () => { if (guard.G.cfg.maskNative) requireRef("upgrade/stealth.js").installNativeMask(); });
            bindCheck(refs.chkSpoofWd, "spoofWebdriver", () => { if (guard.G.cfg.spoofWebdriver) requireRef("upgrade/stealth.js").installWebdriverSpoof(); });
            bindCheck(refs.chkPtrEnrich, "pointerEnrich");

            refs.btnPause.addEventListener("click", () => { guard.togglePause(); refreshGuardUI(); });
            refs.btnBreak.addEventListener("click", () => { guard.takeBreak(5); toast("Break started: 5 minutes", "warn"); refreshGuardUI(); });
            refs.btnResetRisk.addEventListener("click", () => { guard.resetStats(); toast("Risk stats reset", "good"); refreshGuardUI(); });

            const doActivate = async (inputEl, btnEl, msgEl) => {
                const raw = (inputEl.value || "").trim();
                if (!raw) {
                    if (msgEl) { msgEl.textContent = "Enter a key first."; msgEl.classList.add("is-bad"); }
                    return;
                }
                if (btnEl) { btnEl.disabled = true; btnEl.textContent = "Activating…"; }
                const res = await kc.activate(raw);
                if (btnEl) { btnEl.disabled = false; btnEl.textContent = "Activate"; }
                if (res.ok) {
                    toast("License activated — " + (res.plan || "standard"), "good");
                    if (inputEl) inputEl.value = "";
                } else {
                    toast(res.message || "Activation failed", "bad");
                }
                refreshKeyUI();
            };

            refs.btnActivate.addEventListener("click", () => doActivate(refs.keyInput, refs.btnActivate, refs.keyMsg));
            refs.keyInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doActivate(refs.keyInput, refs.btnActivate, refs.keyMsg); } });
            refs.lockBtn.addEventListener("click", () => doActivate(refs.lockInput, refs.lockBtn, refs.lockMsg));
            refs.lockInput.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doActivate(refs.lockInput, refs.lockBtn, refs.lockMsg); } });
            refs.lockCopy.addEventListener("click", () => { copyText(kc.getSnapshot().hwid); toast("HWID copied", "good"); });
            refs.btnCopyHwid.addEventListener("click", () => { copyText(kc.getSnapshot().hwid); toast("HWID copied", "good"); });
            refs.btnReverify.addEventListener("click", async () => {
                refs.btnReverify.disabled = true;
                await kc.refresh({ showChecking: true, heartbeat: true });
                refs.btnReverify.disabled = false;
                refreshKeyUI();
            });
            refs.btnDeactivate.addEventListener("click", () => { kc.deactivate(); refreshKeyUI(); });

            const palette = buildPalette(shadow);
            state._upgPaletteOpen = () => { try { palette.open(); } catch (_) {} };

            const unsubKey = kc.subscribe((snap) => {
                refreshKeyUI();
                if (snap.status === "locked") panel.classList.add("upg-locked");
                else panel.classList.remove("upg-locked");
            });
            guard.subscribe(() => { try { refreshGuardUI(); } catch (_) {} });
            state._upgCleanup = () => {
                try { unsubKey(); } catch (_) {}
                try { palette.close(); } catch (_) {}
                state._upgPaletteOpen = null;
            };

            refreshKeyUI();
            refreshGuardUI();
            syncTabButtons();
            setInterval(() => {
                try { refreshGuardUI(); refreshKeyUI(); syncTabButtons(); } catch (_) {}
            }, 500);
        }

        Object.assign(exports, { install, toast, fmtDuration, setPanelTab, copyText });
    });

    // ------------------------------------------------------------------------
    // upgrade/menu.js — Violentmonkey/Tampermonkey userscript menu commands
    // ------------------------------------------------------------------------
    __BC.define("upgrade/menu.js", function (module, exports, require) {
        let registered = false;

        function register(label, fn, accessKey) {
            try {
                if (typeof GM_registerMenuCommand === "function") {
                    const id = GM_registerMenuCommand(label, fn, accessKey);
                    return id !== undefined && id !== null ? id : true;
                }
                if (typeof GM !== "undefined" && typeof GM.registerMenuCommand === "function") {
                    Promise.resolve(GM.registerMenuCommand(label, fn, accessKey)).catch(() => {});
                    return true;
                }
            } catch (_) {}
            return false;
        }

        function ensurePanel() {
            const { state } = require("core/state.js");
            if (!state.ui?.panel || !state.shadow) {
                try {
                    const { isSupportedScriptPage } = require("core/config.js");
                    if (!isSupportedScriptPage() || !document.body) return false;
                    require("ui/create-ui.js").createUI();
                    try { require("ui/update-ui.js").syncAllUI(); } catch (_) {}
                    if (state.ui?.panel && !state._upgUiInstalled) require("upgrade/ui-skin.js").install(require);
                } catch (err) {
                    console.warn("[BestChess-Upgrade] Menu could not mount panel:", err);
                    return false;
                }
            }
            if (!state.ui?.panel) return false;
            if (!state.uiVisible || state.ui.panel.classList.contains("ui-hidden")) {
                try { require("core/storage.js").saveSetting("uiHidden", false); } catch (_) {}
                state.uiVisible = true;
                try {
                    if (typeof state._applyUiVisibility === "function") state._applyUiVisibility();
                    else state.ui.panel.classList.remove("ui-hidden");
                } catch (_) {
                    try { state.ui.panel.classList.remove("ui-hidden"); } catch (_) {}
                }
            }
            return true;
        }

        function openTab(tab) {
            if (!ensurePanel()) return;
            require("upgrade/ui-skin.js").setPanelTab(tab);
        }

        function togglePanel() {
            const { state } = require("core/state.js");
            if (!state.ui?.panel) { ensurePanel(); return; }
            const nextVisible = !state.uiVisible;
            try { require("core/storage.js").saveSetting("uiHidden", !nextVisible); } catch (_) {}
            state.uiVisible = nextVisible;
            try {
                if (typeof state._applyUiVisibility === "function") state._applyUiVisibility();
                else state.ui.panel.classList.toggle("ui-hidden", !nextVisible);
            } catch (_) {
                try { state.ui.panel.classList.toggle("ui-hidden", !nextVisible); } catch (_) {}
            }
            try { require("upgrade/ui-skin.js").toast(nextVisible ? "Panel shown" : "Panel hidden (Alt+H restores it)", "good"); } catch (_) {}
        }

        function openPalette() {
            if (!ensurePanel()) return;
            const { state } = require("core/state.js");
            if (typeof state._upgPaletteOpen === "function") state._upgPaletteOpen();
        }

        function copyHwid() {
            const snap = require("upgrade/key-client.js").getSnapshot();
            try { require("upgrade/ui-skin.js").copyText(snap.hwid); } catch (_) {}
            try { require("upgrade/ui-skin.js").toast("HWID copied", "good"); } catch (_) {}
        }

        function reverify() {
            const kc = require("upgrade/key-client.js");
            openTab("key");
            kc.refresh({ showChecking: true, heartbeat: true }).catch(() => {});
        }

        function diagnostics() {
            const { state } = require("core/state.js");
            const kc = require("upgrade/key-client.js");
            const snap = kc.getSnapshot();
            const ver = require("upgrade/store.js").UPGRADE_VERSION;
            const report = {
                upgradeVersion: ver,
                panelMounted: Boolean(state.ui?.panel),
                panelHidden: Boolean(state.ui?.panel?.classList?.contains("ui-hidden")),
                licenseStatus: snap.status,
                licenseMessage: snap.message,
                hwid: snap.hwid,
                apiBase: snap.apiBase
            };
            try { console.log("[BestChess] Diagnostics", report); } catch (_) {}
            if (ensurePanel()) {
                require("upgrade/ui-skin.js").setPanelTab("key");
                const kind = snap.status === "valid" ? "good" : "warn";
                require("upgrade/ui-skin.js").toast("v" + ver + " · license " + snap.status + (snap.message ? " — " + snap.message : ""), kind);
            }
        }

        function registerAll() {
            if (registered) return;
            registered = true;
            const commands = [
                ["BestChess: Cloud License", () => openTab("key"), "l"],
                ["BestChess: Session Guardian", () => openTab("guard"), "g"],
                ["BestChess: Show / Hide Panel (Alt+H)", togglePanel, "h"],
                ["BestChess: Command Palette (Ctrl+K)", openPalette, "k"],
                ["BestChess: Re-verify License", reverify, "r"],
                ["BestChess: Copy HWID", copyHwid, "c"],
                ["BestChess: Diagnostics", diagnostics, "d"]
            ];
            const results = commands.map(([label, fn, key]) => Boolean(register(label, fn, key)));
            const ok = results.some(Boolean);
            if (!ok) {
                try { console.warn("[BestChess-Upgrade] Menu commands unavailable; grant GM_registerMenuCommand to enable."); } catch (_) {}
            }
        }

        Object.assign(exports, { registerAll, ensurePanel });
    });

    // ------------------------------------------------------------------------
    // upgrade/boot.js — service startup (called by patched main/bootstrap.js)
    // ------------------------------------------------------------------------
    __BC.define("upgrade/boot.js", function (module, exports, require) {
        let started = false;

        function ensurePanelMounted() {
            try {
                const { state } = require("core/state.js");
                if (state.ui?.panel && state.shadow) {
                    if (!state._upgUiInstalled) require("upgrade/ui-skin.js").install(require);
                    return true;
                }
                const { isSupportedScriptPage } = require("core/config.js");
                if (!isSupportedScriptPage() || !document.body) return false;
                require("ui/create-ui.js").createUI();
                try { require("ui/update-ui.js").syncAllUI(); } catch (_) {}
                if (state.ui?.panel && !state._upgUiInstalled) require("upgrade/ui-skin.js").install(require);
                return Boolean(state.ui?.panel);
            } catch (err) {
                try { console.warn("[BestChess-Upgrade] UI watchdog error:", err); } catch (_) {}
                return false;
            }
        }

        function startWatchdog() {
            const tick = () => { ensurePanelMounted(); };
            try {
                if (document.readyState === "loading") {
                    document.addEventListener("DOMContentLoaded", () => { tick(); setTimeout(tick, 150); }, { once: true });
                } else {
                    tick();
                    setTimeout(tick, 150);
                }
                let checks = 0;
                const timer = setInterval(() => {
                    checks++;
                    if (ensurePanelMounted() || checks >= 20) clearInterval(timer);
                }, 1000);
            } catch (_) {}
        }

        function start() {
            if (started) return;
            started = true;
            try {
                const guard = require("upgrade/guard.js");
                guard.init(require);
                guard.startTimers();

                const keyClient = require("upgrade/key-client.js");
                keyClient.init();

                const stealth = require("upgrade/stealth.js");
                stealth.install(require);

                guard.subscribe((s) => {
                    if (s.breakActive) return;
                });

                // Start the license check immediately after boot; auto moves stay blocked until valid.
                keyClient.refresh({ showChecking: false }).catch(() => {});

                // Userscript manager menu entries (Violentmonkey/Tampermonkey toolbar menu).
                require("upgrade/menu.js").registerAll();

                // Self-heal: mount the panel even if the base timer was throttled or delayed.
                startWatchdog();

                console.log("[BestChess] Upgrade " + require("upgrade/store.js").UPGRADE_VERSION + " loaded (Guard + Stealth + Cloud License).");
            } catch (err) {
                console.warn("[BestChess-Upgrade] Boot error:", err);
            }
        }

        Object.assign(exports, { start, ensurePanelMounted });
    });

    // ------------------------------------------------------------------------
    // Factory patches (applied before main/bootstrap.js boots)
    // ------------------------------------------------------------------------
    function patchFactory(id, after) {
        const orig = __BC.defs[id];
        if (typeof orig !== "function") {
            console.warn("[BestChess-Upgrade] Cannot patch missing module:", id);
            return;
        }
        __BC.defs[id] = function (module, exports, require) {
            orig(module, exports, require);
            try {
                after(module.exports, require);
            } catch (err) {
                console.warn("[BestChess-Upgrade] Patch failed for " + id + ":", err);
            }
        };
    }

    // 1. Move executor: Session Guardian gate + reaction floor/jitter delay.
    patchFactory("automation/move-executor.js", (exports, require) => {
        const origPlayMove = exports.playMove;
        if (typeof origPlayMove !== "function") return;
        exports.playMove = function (move, isManual = false) {
            let verdict = { allow: true };
            try {
                verdict = require("upgrade/guard.js").beforeMove(move, isManual);
            } catch (_) {
                verdict = { allow: true };
            }
            const st = require("core/state.js").state;
            const now = performance.now();
            if (verdict && verdict.block) {
                if (isManual) return;
                // Stash the analyzed move and clear the live slot: the main loop then
                // skips its "no move produced, clear analysis" path, and restoreHeld
                // re-arms the move once the block (pause, break, hidden tab, lock) lifts.
                st._upgHeld = { move, clean: st.lastSanitizedBoardFEN, until: now + 350 };
                st.currentBestMove = null;
                st.moveTargetTime = now + 350;
                return;
            }
            if (verdict && verdict.delay) {
                if (isManual) return;
                const until = now + (verdict.waitMs || 200);
                st._upgHeld = { move, clean: st.lastSanitizedBoardFEN, until };
                st.currentBestMove = null;
                st.moveTargetTime = until;
                return;
            }
            st._upgHeld = null;
            return origPlayMove.apply(this, arguments);
        };
    });

    // 2. Auto-queue: zero out queueing while locked, paused, on break, or over hourly cap.
    patchFactory("automation/auto-queue.js", (exports, require) => {
        const origCheck = exports.checkAutoQueue;
        if (typeof origCheck !== "function") return;
        exports.checkAutoQueue = function () {
            try {
                if (!require("upgrade/guard.js").canAutomate()) return;
            } catch (_) {}
            return origCheck.apply(this, arguments);
        };
    });

    // 3. SimCursor: enrich synthetic pointer/mouse events with human-plausible fields.
    patchFactory("visuals/sim-cursor.js", (exports, require) => {
        try {
            require("upgrade/stealth.js").enrichSimCursor(exports.SimCursor);
        } catch (_) {}
    });

    // 4. UI creation: mount the upgrade skin right after the stock panel is built.
    patchFactory("ui/create-ui.js", (exports, require) => {
        const origCreateUI = exports.createUI;
        if (typeof origCreateUI !== "function") return;
        exports.createUI = function () {
            const res = origCreateUI.apply(this, arguments);
            try {
                const st = require("core/state.js").state;
                if (st.ui && st.ui.panel) require("upgrade/ui-skin.js").install(require);
            } catch (err) {
                console.warn("[BestChess-Upgrade] UI install failed:", err);
            }
            return res;
        };
    });

    // 5. Bootstrap: start upgrade services after the stock boot finishes.
    patchFactory("main/bootstrap.js", (exports, require) => {
        const origBoot = exports.boot;
        if (typeof origBoot !== "function") return;
        exports.boot = function () {
            let res;
            try {
                res = origBoot.apply(this, arguments);
            } finally {
                try {
                    require("upgrade/boot.js").start();
                } catch (err) {
                    console.warn("[BestChess-Upgrade] start failed:", err);
                }
            }
            return res;
        };
    });
})();
