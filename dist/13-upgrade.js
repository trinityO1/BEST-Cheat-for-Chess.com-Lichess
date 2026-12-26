// ============================================================================
// BEST Cheat for Chess.com & Lichess v19.10.0 — 13-upgrade.js
// UI Overhaul · Session Guardian v2 · Anti-Detection Stealth Suite · Unlocked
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

    const UPGRADE_VERSION = "19.10.0";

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

        Object.assign(exports, { gmRead, gmWrite, UPGRADE_VERSION });
    });

    // ------------------------------------------------------------------------
    // upgrade/guard.js — Session Guardian v2: adaptive pacing, caps, breaks,
    // risk meter, persisted breaks, auto-pause, held-move restore
    // ------------------------------------------------------------------------
    __BC.define("upgrade/guard.js", function (module, exports, require) {
        const { gmRead, gmWrite } = require("upgrade/store.js");
        const STORE_KEY = "bcu_guard_v1";
        const BREAK_KEY = "bcu_guard_break_v1";

        const DEFAULTS = {
            // Pacing
            pauseHidden: true,
            minReactionMs: 180,
            jitterMs: 260,
            jitterRate: 0.25,
            adaptiveTiming: true,
            logNormalTiming: true,
            microHesitationPct: 14,
            postPauseDwellMs: 900,
            // Session limits
            breakEnabled: true,
            gamesBeforeBreak: 4,
            breakMinutes: 6,
            breakVariancePct: 30,
            maxGamesPerHour: 10,
            maxMovesPerHour: 220,
            maxGamesPerSession: 0,
            autoPause: true,
            riskPauseAt: 82,
            // Stealth
            maskNative: true,
            spoofWebdriver: true,
            spoofHeadlessUA: true,
            spoofEnv: true,
            spoofWebgl: true,
            cleanGlobals: true,
            pointerEnrich: true
        };

        const NUM_LIMITS = {
            minReactionMs: [0, 2000],
            jitterMs: [0, 3000],
            jitterRate: [0, 1],
            microHesitationPct: [0, 100],
            postPauseDwellMs: [0, 10000],
            gamesBeforeBreak: [1, 50],
            breakMinutes: [1, 120],
            breakVariancePct: [0, 80],
            maxGamesPerHour: [0, 60],
            maxMovesPerHour: [0, 600],
            maxGamesPerSession: [0, 100],
            riskPauseAt: [40, 100]
        };
        const INT_KEYS = new Set([
            "gamesBeforeBreak", "breakMinutes", "maxGamesPerHour",
            "maxMovesPerHour", "maxGamesPerSession", "riskPauseAt", "postPauseDwellMs"
        ]);

        const G = {
            cfg: { ...DEFAULTS },
            inited: false,
            ctx: null,
            manualPaused: false,
            pauseReason: "",
            breakUntil: 0,
            breakStartedAt: 0,
            gameCount: 0,
            sessionGames: 0,
            lastSessionSeq: null,
            samples: [],
            gameStarts: [],
            hiddenBlocks: 0,
            hourBucket: new Date().getHours(),
            prevFen: "",
            prevSide: "",
            turnSeenAt: 0,
            lastHiddenCountTurn: 0,
            lastRisk: 0,
            lastRiskLevel: "low",
            highRiskSince: 0,
            riskStats: { meanMs: 0, cv: 1, gamesHour: 0, moves: 0 },
            plan: null,
            blockedAt: 0,
            resumedAt: 0,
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
            for (const [k, [lo, hi]] of Object.entries(NUM_LIMITS)) {
                let v = Number(G.cfg[k]);
                if (!Number.isFinite(v)) v = DEFAULTS[k];
                G.cfg[k] = INT_KEYS.has(k) ? clamp(Math.round(v), lo, hi) : clamp(v, lo, hi);
            }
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
            try {
                const untilEpoch = Number(gmRead(BREAK_KEY, 0));
                if (Number.isFinite(untilEpoch) && untilEpoch > Date.now()) {
                    G.breakUntil = performance.now() + (untilEpoch - Date.now());
                    G.breakStartedAt = performance.now();
                    G.pauseReason = "break";
                } else if (untilEpoch) {
                    gmWrite(BREAK_KEY, 0);
                }
            } catch (_) {}
        }

        function emit() {
            const snap = getStatus();
            for (const fn of G.subscribers) {
                try { fn(snap); } catch (_) {}
            }
        }

        function canAutomate() {
            if (G.manualPaused) return false;
            const now = performance.now();
            if (G.breakUntil > now) return false;
            if (G.cfg.maxGamesPerHour > 0 && G.riskStats.gamesHour >= G.cfg.maxGamesPerHour) return false;
            if (G.cfg.maxGamesPerSession > 0 && G.sessionGames >= G.cfg.maxGamesPerSession) return false;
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
            G.resumedAt = performance.now();
            emit();
        }

        function togglePause() {
            if (G.manualPaused) resume();
            else pause("manual");
        }

        function rollBreakMinutes(minutes) {
            let mins = clamp(Number(minutes) || 1, 1, 180);
            const v = G.cfg.breakVariancePct || 0;
            if (v > 0) {
                const factor = 1 + (Math.random() * 2 - 1) * (v / 100);
                mins = Math.max(1, Math.round(mins * factor));
            }
            return mins;
        }

        function takeBreak(minutes) {
            const mins = rollBreakMinutes(minutes);
            const now = performance.now();
            G.breakUntil = now + mins * 60000;
            G.breakStartedAt = now;
            G.gameCount = 0;
            G.pauseReason = "break";
            try { gmWrite(BREAK_KEY, Date.now() + mins * 60000); } catch (_) {}
            emit();
            return mins;
        }

        function resetStats() {
            G.samples = [];
            G.gameStarts = [];
            G.hiddenBlocks = 0;
            G.lastRisk = 0;
            G.lastRiskLevel = "low";
            G.highRiskSince = 0;
            G.gameCount = 0;
            G.sessionGames = 0;
            G.breakUntil = 0;
            G.plan = null;
            G.blockedAt = 0;
            G.resumedAt = 0;
            G.riskStats = { meanMs: 0, cv: 1, gamesHour: 0, moves: 0 };
            try { gmWrite(BREAK_KEY, 0); } catch (_) {}
            emit();
        }

        // ---- statistical timing helpers -----------------------------------
        let _spare = null;
        function gauss() {
            if (_spare !== null) { const s = _spare; _spare = null; return s; }
            let u = 0, v = 0;
            while (u === 0) u = Math.random();
            while (v === 0) v = Math.random();
            const mag = Math.sqrt(-2 * Math.log(u));
            _spare = mag * Math.sin(2 * Math.PI * v);
            return mag * Math.cos(2 * Math.PI * v);
        }

        function logNorm(median, sigma) {
            return median * Math.exp(clamp(sigma, -2, 2) * gauss());
        }

        function clockScale(st) {
            if (!G.cfg.adaptiveTiming) return 1;
            let myMs = null;
            try {
                const cfg = require("core/config.js");
                const clocks = require("analysis/clocks.js").readRawClocks(cfg.getActiveGame?.(), st.lastSeenFEN || "");
                if (clocks) myMs = st.playingAs === 2 ? clocks.bMs : clocks.wMs;
            } catch (_) {}
            if (myMs === null || !Number.isFinite(myMs)) return 1;
            if (myMs < 12000) return 0.55;
            if (myMs < 30000) return 0.72;
            if (myMs < 60000) return 0.88;
            if (myMs > 180000) return 1.12;
            return 1;
        }

        function movesThisHour() {
            const cutoff = Date.now() - 3600000;
            let n = 0;
            for (let i = G.samples.length - 1; i >= 0; i--) {
                if (G.samples[i].t >= cutoff) n++;
            }
            return n;
        }

        function recomputeRisk(now) {
            const nowMs = Date.now();
            G.samples = G.samples.filter((s) => nowMs - s.t < 3600000).slice(-600);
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
            if (G.cfg.maxMovesPerHour > 0 && G.riskStats.moves > G.cfg.maxMovesPerHour) risk += 10;
            if (G.cfg.maxGamesPerSession > 0 && G.sessionGames > G.cfg.maxGamesPerSession) risk += 10;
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
                    G.sessionGames++;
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
                G.resumedAt = now;
                if (G.pauseReason === "break") G.pauseReason = "";
                try { gmWrite(BREAK_KEY, 0); } catch (_) {}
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

        function delayVerdict(st, now, wait) {
            if (st && G.turnSeenAt > 0) G.plan = { turn: G.turnSeenAt, untilPerf: now + wait };
            if (st) {
                st.moveTargetTime = now + wait;
                st.calculatedDelay = (wait / 1000).toFixed(2);
            }
            return { delay: true, waitMs: wait };
        }

        function beforeMove(move, isManual) {
            if (!G.inited || !G.ctx) return { allow: true };
            try {
                if (G.ctx.isPuzzlePage()) return { allow: true };
            } catch (_) {}
            if (isManual) return { allow: true };
            const now = performance.now();
            const st = G.ctx.state;

            if (G.breakUntil > now) {
                G.blockedAt = G.blockedAt || now;
                return { block: true, reason: "break" };
            }

            if (G.cfg.pauseHidden && document.hidden) {
                if (G.lastHiddenCountTurn !== G.turnSeenAt) {
                    G.lastHiddenCountTurn = G.turnSeenAt;
                    G.hiddenBlocks++;
                }
                G.blockedAt = G.blockedAt || now;
                return { block: true, reason: "hidden" };
            }

            if (G.manualPaused) {
                G.blockedAt = G.blockedAt || now;
                return { block: true, reason: G.pauseReason || "paused" };
            }

            if (G.cfg.maxGamesPerHour > 0 && G.riskStats.gamesHour >= G.cfg.maxGamesPerHour) {
                G.blockedAt = G.blockedAt || now;
                return { block: true, reason: "games-hour" };
            }

            if (G.cfg.maxMovesPerHour > 0 && movesThisHour() >= G.cfg.maxMovesPerHour) {
                G.blockedAt = G.blockedAt || now;
                return { block: true, reason: "moves-hour" };
            }

            if (G.cfg.maxGamesPerSession > 0 && G.sessionGames >= G.cfg.maxGamesPerSession) {
                if (!G.manualPaused) pause("session-cap");
                G.blockedAt = G.blockedAt || now;
                return { block: true, reason: "session-cap" };
            }

            const turnKey = G.turnSeenAt || 0;
            let rolled = false;
            if (G.plan && turnKey > 0 && G.plan.turn === turnKey) {
                if (now < G.plan.untilPerf) {
                    const rem = Math.max(1, Math.round(G.plan.untilPerf - now));
                    st.moveTargetTime = G.plan.untilPerf;
                    st.calculatedDelay = (rem / 1000).toFixed(2);
                    return { delay: true, waitMs: rem };
                }
                rolled = true;
                G.plan = null;
            }

            let wait = 0;
            const dwellMs = G.cfg.postPauseDwellMs || 0;
            if (dwellMs > 0) {
                if (G.resumedAt) {
                    const rem = G.resumedAt + dwellMs - now;
                    if (rem > 0) wait = Math.max(wait, rem);
                    else G.resumedAt = 0;
                }
                if (G.blockedAt) {
                    const rem = G.blockedAt + dwellMs - now;
                    if (rem > 0) wait = Math.max(wait, rem);
                    else G.blockedAt = 0;
                }
            }

            const scale = clockScale(st);
            const since = G.turnSeenAt ? (now - G.turnSeenAt) : Infinity;
            if (Number.isFinite(since)) {
                if (!rolled) {
                    let floor = G.cfg.minReactionMs * scale;
                    if (G.cfg.logNormalTiming) floor *= clamp(logNorm(1, 0.28), 0.35, 2.6);
                    if (since < floor) wait += Math.round(floor - since);
                    if (Math.random() < G.cfg.jitterRate) {
                        let j = G.cfg.jitterMs;
                        if (j > 0) {
                            j = G.cfg.logNormalTiming ? logNorm(j, 0.45) : j * (0.4 + Math.random() * 1.6);
                            wait += Math.round(clamp(j, 0, 4000));
                        }
                    }
                    const microPct = G.cfg.microHesitationPct || 0;
                    if (microPct > 0 && Math.random() < microPct / 100) {
                        wait += Math.round(350 + Math.random() * 1050);
                    }
                }
            }

            if (wait > 0) {
                wait = Math.max(1, Math.round(wait));
                return delayVerdict(st, now, wait);
            }

            if (Number.isFinite(since) && since > 0) {
                G.samples.push({ t: Date.now(), ms: Math.round(since) });
                if (G.samples.length > 600) G.samples.shift();
            }
            G.turnSeenAt = 0;
            G.plan = null;
            G.blockedAt = 0;
            G.resumedAt = 0;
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
                movesHour: movesThisHour(),
                sessionGames: G.sessionGames,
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
            G._timers.push(setInterval(() => emit(), 1500));
        }

        Object.assign(exports, {
            G,
            DEFAULTS,
            NUM_LIMITS,
            init,
            saveCfg,
            togglePause,
            pause,
            resume,
            takeBreak,
            rollBreakMinutes,
            resetStats,
            beforeMove,
            canAutomate,
            getStatus,
            subscribe,
            startTimers,
            emit,
            clamp,
            gauss,
            logNorm
        });
    });


    // ------------------------------------------------------------------------
    // upgrade/stealth.js — native-call masking, headless fingerprint scrub,
    // automation globals cleanup, WebGL vendor spoof, pointer enrichment
    // ------------------------------------------------------------------------
    __BC.define("upgrade/stealth.js", function (module, exports, require) {
        const nativeMap = new WeakMap();
        const installed = {
            nativeMask: false,
            webdriver: false,
            env: false,
            webgl: false,
            globals: false,
            pointer: false
        };
        const scrubStats = { removed: 0, runs: 0, lastAt: 0 };
        let detectedMarker = { active: false, webdriver: false, headlessUA: false, pluginsMissing: false };
        let scrubTimer = null;
        let envInstalledWithActive = false;

        const AUTOMATION_GLOBALS = [
            "__playwright", "_playwright", "__pw_manual", "__pw_inspect",
            "domAutomation", "domAutomationController",
            "_Selenium_IDE_Recorder", "_selenium", "__selenium_unwrapped",
            "__webdriver_evaluate", "__selenium_evaluate", "__fxdriver_evaluate",
            "__driver_evaluate", "__webdriver_unwrapped", "__driver_unwrapped",
            "__fxdriver_unwrapped", "_phantom", "callPhantom", "__phantomas",
            "__nightmare", "__puppeteer_evaluation_script__"
        ];
        const AUTOMATION_GLOBAL_RE = /^(?:__playwright|__pw_|__webdriver_|__selenium_|__driver_|__fxdriver_|__puppeteer_|cdc_|\$cdc_|\$wdc_|_phantom$|callPhantom$|domAutomation|_Selenium_IDE_Recorder|__nightmare)/;
        const DOC_AUTOMATION_RE = /^\$?(?:cdc_|wdc_)|^__(?:playwright|pw_|webdriver_|selenium_|driver_|fxdriver_|puppeteer_)/i;

        function cfg() {
            try { return require("upgrade/guard.js").G.cfg; } catch (_) { return {}; }
        }

        function cfgMod() {
            return require("core/config.js");
        }

        function nativeText(name) {
            return `function ${name}() { [native code] }`;
        }

        function markNative(fn, name) {
            if (typeof fn !== "function") return fn;
            try {
                const cleanName = name || fn.name || "anonymous";
                nativeMap.set(fn, nativeText(cleanName));
                if (/^get /.test(cleanName)) {
                    try { Object.defineProperty(fn, "name", { value: cleanName.slice(4), configurable: true }); } catch (_) {}
                } else {
                    try { Object.defineProperty(fn, "name", { value: cleanName, configurable: true }); } catch (_) {}
                }
            } catch (_) {}
            return fn;
        }

        function detectAutomation() {
            const out = { active: false, webdriver: false, headlessUA: false, pluginsMissing: false };
            try {
                const p = cfgMod()._pageWin;
                const nav = p && p.navigator;
                if (!nav) return out;
                const ua = String(nav.userAgent || "");
                out.webdriver = nav.webdriver === true;
                out.headlessUA = /HeadlessChrome|Headless/i.test(ua);
                const pluginCount = nav.plugins ? Number(nav.plugins.length) || 0 : 0;
                out.pluginsMissing = /Chrome\//.test(ua) && pluginCount === 0;
                out.active = Boolean(out.webdriver || out.headlessUA || out.pluginsMissing);
            } catch (_) {}
            return out;
        }

        function installNativeMask() {
            if (installed.nativeMask) return;
            installed.nativeMask = true;
            try {
                const mod = cfgMod();
                const pageWin = mod._pageWin;
                const assignPageFn = mod.assignPageFn;
                const targets = [
                    [pageWin, "requestAnimationFrame", "requestAnimationFrame"],
                    [pageWin, "cancelAnimationFrame", "cancelAnimationFrame"],
                    [pageWin, "fetch", "fetch"],
                    [pageWin.WebSocket && pageWin.WebSocket.prototype, "send", "send"],
                    [pageWin.XMLHttpRequest && pageWin.XMLHttpRequest.prototype, "open", "open"],
                    [pageWin.XMLHttpRequest && pageWin.XMLHttpRequest.prototype, "send", "send"],
                    [pageWin.XMLHttpRequest && pageWin.XMLHttpRequest.prototype, "setRequestHeader", "setRequestHeader"],
                    [pageWin.EventTarget && pageWin.EventTarget.prototype, "addEventListener", "addEventListener"],
                    [pageWin.EventTarget && pageWin.EventTarget.prototype, "removeEventListener", "removeEventListener"],
                    [pageWin.EventTarget && pageWin.EventTarget.prototype, "dispatchEvent", "dispatchEvent"],
                    [pageWin.Element && pageWin.Element.prototype, "setPointerCapture", "setPointerCapture"],
                    [pageWin.Element && pageWin.Element.prototype, "releasePointerCapture", "releasePointerCapture"],
                    [pageWin.Navigator && pageWin.Navigator.prototype, "sendBeacon", "sendBeacon"],
                    [pageWin.History && pageWin.History.prototype, "pushState", "pushState"],
                    [pageWin.History && pageWin.History.prototype, "replaceState", "replaceState"]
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
                    markNative(origToString, "toString");
                    assignPageFn(pageFP, "toString", wrappedToString);
                }
            } catch (_) {}
        }

        function defineGetter(proto, prop, getter, label) {
            try {
                const desc = Object.getOwnPropertyDescriptor(proto, prop);
                markNative(getter, label || ("get " + prop));
                Object.defineProperty(proto, prop, {
                    configurable: true,
                    enumerable: desc ? Boolean(desc.enumerable) : true,
                    get: getter
                });
                return true;
            } catch (_) {
                return false;
            }
        }

        function installWebdriverSpoof() {
            if (installed.webdriver) return;
            installed.webdriver = true;
            try {
                const p = cfgMod()._pageWin;
                const navProto = p.Navigator && p.Navigator.prototype;
                if (!navProto) return;
                let current = null;
                try { current = p.navigator.webdriver; } catch (_) {}
                if (current !== true) return;
                defineGetter(navProto, "webdriver", function () { return false; });
            } catch (_) {}
        }

        function makePluginObject(p, name, filename, description, mimeType, mimeDescription) {
            const plugin = {};
            const mime = {
                type: mimeType,
                suffixes: "pdf",
                description: mimeDescription
            };
            plugin.name = name;
            plugin.filename = filename;
            plugin.description = description;
            plugin.length = 1;
            plugin[0] = mime;
            plugin.item = function item(i) { return Number(i) === 0 ? mime : null; };
            plugin.namedItem = function namedItem(n) { return n === mime.type ? mime : null; };
            mime.enabledPlugin = plugin;
            return { plugin, mime };
        }

        function buildFakePluginLists(p) {
            const specs = [
                ["PDF Viewer", "internal-pdf-viewer", "Portable Document Format", "application/pdf"],
                ["Chrome PDF Viewer", "internal-pdf-viewer", "Portable Document Format", "application/pdf"],
                ["Chromium PDF Viewer", "internal-pdf-viewer", "Portable Document Format", "application/pdf"],
                ["Microsoft Edge PDF Viewer", "internal-pdf-viewer", "Portable Document Format", "application/pdf"],
                ["WebKit built-in PDF", "internal-pdf-viewer", "Portable Document Format", "application/pdf"]
            ];
            const plugins = [];
            let firstMime = null;
            for (const s of specs) {
                const made = makePluginObject(p, s[0], s[1], s[2], s[3], s[2]);
                plugins.push(made.plugin);
                if (!firstMime) firstMime = made.mime;
            }
            const mime2 = { type: "text/pdf", suffixes: "pdf", description: "Portable Document Format", enabledPlugin: plugins[0] };
            const mimes = [firstMime, mime2];
            const makeList = (items, protoOwner, isMime) => {
                let list;
                try { list = Object.create(protoOwner && protoOwner.prototype ? protoOwner.prototype : Object.prototype); }
                catch (_) { list = {}; }
                items.forEach((it, i) => {
                    try { Object.defineProperty(list, i, { value: it, enumerable: true, configurable: true }); } catch (_) { list[i] = it; }
                    const key = isMime ? it.type : it.name;
                    if (key) try { Object.defineProperty(list, key, { value: it, enumerable: false, configurable: true }); } catch (_) {}
                });
                const defs = {
                    length: { value: items.length, enumerable: false, configurable: true },
                    item: { value: function item(i) { return items[Number(i) || 0] || null; }, enumerable: false, configurable: true },
                    namedItem: { value: function namedItem(n) { return items.find((it) => (isMime ? it.type : it.name) === n) || null; }, enumerable: false, configurable: true },
                    refresh: { value: function refresh() {}, enumerable: false, configurable: true }
                };
                for (const [k, d] of Object.entries(defs)) {
                    try { Object.defineProperty(list, k, d); } catch (_) {}
                }
                return list;
            };
            return {
                plugins: makeList(plugins, p.PluginArray, false),
                mimeTypes: makeList(mimes, p.MimeTypeArray, true)
            };
        }

        function installEnvSpoof(marker) {
            if (installed.env) return;
            installed.env = true;
            const markerNow = marker || detectedMarker || detectAutomation();
            if (!markerNow || !markerNow.active) return;
            envInstalledWithActive = true;
            try {
                const p = cfgMod()._pageWin;
                const nav = p.navigator;
                const navProto = p.Navigator && p.Navigator.prototype;
                if (!nav || !navProto) return;

                if (markerNow.headlessUA) {
                    const uaDesc = Object.getOwnPropertyDescriptor(navProto, "userAgent");
                    const avDesc = Object.getOwnPropertyDescriptor(navProto, "appVersion");
                    const cleanUA = (s) => String(s || "").replace(/HeadlessChrome/g, "Chrome").replace(/Headless/g, "");
                    if (uaDesc && typeof uaDesc.get === "function") {
                        const origUAGet = uaDesc.get;
                        defineGetter(navProto, "userAgent", function () {
                            try { return cleanUA(origUAGet.call(nav)); } catch (_) { return cleanUA(nav.userAgent); }
                        }, "get userAgent");
                    }
                    if (avDesc && typeof avDesc.get === "function") {
                        const origAVGet = avDesc.get;
                        defineGetter(navProto, "appVersion", function () {
                            try { return cleanUA(origAVGet.call(nav)); } catch (_) { return cleanUA(nav.appVersion); }
                        }, "get appVersion");
                    }
                    try {
                        const uadDesc = Object.getOwnPropertyDescriptor(navProto, "userAgentData");
                        const uad = nav.userAgentData;
                        if (uadDesc && typeof uadDesc.get === "function" && uad && Array.isArray(uad.brands)) {
                            const origUAD = uadDesc.get;
                            defineGetter(navProto, "userAgentData", function () {
                                const data = origUAD.call(nav);
                                try {
                                    const brands = data.brands.map((b) => ({ brand: String(b.brand || "").replace(/HeadlessChrome/g, "Google Chrome"), version: b.version }));
                                    const full = Array.isArray(data.fullVersionList) ? data.fullVersionList.map((b) => ({ brand: String(b.brand || "").replace(/HeadlessChrome/g, "Google Chrome"), version: b.version })) : undefined;
                                    const clone = { brands, mobile: data.mobile, platform: data.platform };
                                    if (full) clone.fullVersionList = full;
                                    Object.defineProperty(clone, "getHighEntropyValues", {
                                        value: function getHighEntropyValues(hints) {
                                            return data.getHighEntropyValues(hints).then((res) => {
                                                try {
                                                    if (Array.isArray(res.brands)) res.brands = res.brands.map((b) => ({ brand: String(b.brand || "").replace(/HeadlessChrome/g, "Google Chrome"), version: b.version }));
                                                    if (Array.isArray(res.fullVersionList)) res.fullVersionList = res.fullVersionList.map((b) => ({ brand: String(b.brand || "").replace(/HeadlessChrome/g, "Google Chrome"), version: b.version }));
                                                } catch (_) {}
                                                return res;
                                            });
                                        },
                                        enumerable: false,
                                        configurable: true
                                    });
                                    return clone;
                                } catch (_) { return data; }
                            }, "get userAgentData");
                        }
                    } catch (_) {}
                }

                try {
                    if (!Array.isArray(nav.languages) || nav.languages.length === 0) {
                        const langs = Object.freeze(["en-US", "en"]);
                        defineGetter(navProto, "languages", function () { return langs; });
                        const langDesc = Object.getOwnPropertyDescriptor(navProto, "language");
                        if (!langDesc || nav.language !== "en-US") {
                            defineGetter(navProto, "language", function () { return "en-US"; });
                        }
                    }
                } catch (_) {}

                try {
                    const pluginCount = nav.plugins ? nav.plugins.length : 0;
                    const mimeCount = nav.mimeTypes ? nav.mimeTypes.length : 0;
                    if (pluginCount === 0 || mimeCount === 0) {
                        const fake = buildFakePluginLists(p);
                        if (pluginCount === 0) defineGetter(navProto, "plugins", function () { return fake.plugins; });
                        if (mimeCount === 0) defineGetter(navProto, "mimeTypes", function () { return fake.mimeTypes; });
                    }
                } catch (_) {}

                try {
                    if (nav.deviceMemory === undefined) {
                        defineGetter(navProto, "deviceMemory", function () { return 8; });
                    }
                    const hc = Number(nav.hardwareConcurrency) || 0;
                    if (hc < 2) {
                        defineGetter(navProto, "hardwareConcurrency", function () { return 8; });
                    }
                } catch (_) {}

                try {
                    if (!p.chrome || typeof p.chrome !== "object") {
                        const nowSec = () => performance.now() / 1000;
                        const chromeObj = {
                            app: {
                                isInstalled: false,
                                InstallState: { DISABLED: "disabled", INSTALLED: "installed", NOT_INSTALLED: "not_installed" },
                                RunningState: { CANNOT_RUN: "cannot_run", READY_TO_RUN: "ready_to_run", RUNNING: "running" }
                            },
                            runtime: {},
                            csi: function csi() {
                                const n = performance.now();
                                return { onloadT: n, startE: 0, pageT: n, tran: 15 };
                            },
                            loadTimes: function loadTimes() {
                                const n = nowSec();
                                return {
                                    requestTime: n, startLoadTime: n, commitLoadTime: n,
                                    finishDocumentLoadTime: n, finishLoadTime: n,
                                    firstPaintTime: n, firstPaintAfterLoadTime: 0,
                                    navigationType: "Other", wasFetchedViaSpdy: true,
                                    wasNpnNegotiated: true, npnNegotiatedProtocol: "h2",
                                    wasAlternateProtocolAvailable: false, connectionInfo: "h2"
                                };
                            }
                        };
                        markNative(chromeObj.csi, "csi");
                        markNative(chromeObj.loadTimes, "loadTimes");
                        try {
                            Object.defineProperty(p, "chrome", {
                                value: chromeObj, writable: true, enumerable: true, configurable: true
                            });
                        } catch (_) {}
                    }
                } catch (_) {}

                try {
                    const N = p.Notification;
                    if (N) {
                        const permDesc = Object.getOwnPropertyDescriptor(N, "permission");
                        const curPerm = (() => { try { return permDesc && permDesc.get ? permDesc.get.call(N) : N.permission; } catch (_) { return null; } })();
                        if (curPerm === "denied") {
                            defineGetter(N, "permission", function () { return "default"; }, "get permission");
                        }
                    }
                } catch (_) {}

                try {
                    const permProto = p.Permissions && p.Permissions.prototype;
                    const origQuery = permProto && permProto.query;
                    if (typeof origQuery === "function" && !origQuery.__upgCloaked) {
                        const wrappedQuery = function query(desc) {
                            const pr = origQuery.call(this, desc);
                            try {
                                if (!desc || desc.name !== "notifications") return pr;
                                return Promise.resolve(pr).then((st) => {
                                    try {
                                        if (st && st.state === "denied") {
                                            const Prox = p.Proxy || Proxy;
                                            return new Prox(st, {
                                                get(t, prop) {
                                                    if (prop === "state") return "default";
                                                    const v = Reflect.get(t, prop, t);
                                                    return typeof v === "function" ? v.bind(t) : v;
                                                }
                                            });
                                        }
                                    } catch (_) {}
                                    return st;
                                });
                            } catch (_) { return pr; }
                        };
                        try {
                            Object.defineProperty(wrappedQuery, "__upgCloaked", { value: true, enumerable: false, configurable: false });
                        } catch (_) {}
                        markNative(wrappedQuery, "query");
                        cfgMod().assignPageFn(permProto, "query", wrappedQuery);
                    }
                } catch (_) {}
            } catch (_) {}
        }

        function installWebglSpoof() {
            if (installed.webgl) return;
            installed.webgl = true;
            try {
                const p = cfgMod()._pageWin;
                const SPOOF_VENDOR = "Google Inc. (Intel)";
                const SPOOF_RENDERER = "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)";
                const softwareRe = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|mesa offscreen|test driver/i;
                for (const ctorName of ["WebGLRenderingContext", "WebGL2RenderingContext"]) {
                    const ctor = p[ctorName];
                    const proto = ctor && ctor.prototype;
                    const orig = proto && proto.getParameter;
                    if (typeof orig !== "function" || orig.__upgCloaked) continue;
                    const wrapped = function getParameter(param) {
                        const val = orig.call(this, param);
                        if (typeof val === "string" && softwareRe.test(val)) {
                            if (param === 37445 || param === 7936) return SPOOF_VENDOR;
                            if (param === 37446 || param === 7937) return SPOOF_RENDERER;
                            return SPOOF_RENDERER;
                        }
                        return val;
                    };
                    try {
                        Object.defineProperty(wrapped, "__upgCloaked", { value: true, enumerable: false, configurable: false });
                    } catch (_) {}
                    markNative(wrapped, "getParameter");
                    cfgMod().assignPageFn(proto, "getParameter", wrapped);
                }
            } catch (_) {}
        }

        function scrubNow() {
            let removed = 0;
            try {
                const p = cfgMod()._pageWin;
                if (!p) return 0;
                let keys = [];
                try { keys = Object.getOwnPropertyNames(p); } catch (_) {}
                for (const k of keys) {
                    const exact = AUTOMATION_GLOBALS.includes(k);
                    if (!exact && !AUTOMATION_GLOBAL_RE.test(k)) continue;
                    let gone = false;
                    try { gone = delete p[k]; } catch (_) {}
                    if (!gone) {
                        try { p[k] = undefined; } catch (_) {}
                    }
                    try {
                        if (!(k in p) || p[k] === undefined) removed++;
                    } catch (_) {}
                }
                try {
                    const doc = p.document;
                    if (doc) {
                        const dkeys = Object.getOwnPropertyNames(doc);
                        for (const k of dkeys) {
                            if (!DOC_AUTOMATION_RE.test(k)) continue;
                            try { if (delete doc[k]) removed++; } catch (_) {}
                        }
                    }
                } catch (_) {}
            } catch (_) {}
            scrubStats.removed += removed;
            scrubStats.runs++;
            scrubStats.lastAt = Date.now();
            return removed;
        }

        function installGlobalScrub() {
            if (installed.globals) return;
            installed.globals = true;
            scrubNow();
            try {
                if (!scrubTimer) scrubTimer = setInterval(() => { try { scrubNow(); } catch (_) {} }, 2500);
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
            const origMove = SimCursor.makeMouseInit;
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
                            twist: 0,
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
                    let safeInit = init;
                    if (cfg().pointerEnrich !== false && init && typeof init === "object") {
                        const btns = Number(init.buttons) || 0;
                        safeInit = { ...init, button: type === "mousemove" ? (init.button ?? 0) : (init.button ?? 0), buttons: btns };
                    }
                    return origMouse.call(this, type, safeInit);
                };
                markNative(wrappedMouse, "createMouseEvent");
                SimCursor.createMouseEvent = wrappedMouse;
            }
            if (typeof origMove === "function") {
                const wrappedMove = function makeMouseInit(x, y, buttons, bubble) {
                    const base = origMove.call(this, x, y, buttons, bubble);
                    if (cfg().pointerEnrich === false || !base) return base;
                    const seed = getPointSeed(x, y);
                    return {
                        ...base,
                        screenX: Math.round((base.screenX || 0) + (seed - 0.5) * 2),
                        screenY: Math.round((base.screenY || 0) + (seed * 3 % 1 - 0.5) * 2)
                    };
                };
                markNative(wrappedMove, "makeMouseInit");
                SimCursor.makeMouseInit = wrappedMove;
            }
        }

        function hardScrub() {
            const fresh = detectAutomation();
            if (fresh.active) detectedMarker = fresh;
            // Panic path: re-run every sanitizer now so late page markers are stripped.
            try { installNativeMask(); } catch (_) {}
            try { installWebdriverSpoof(); } catch (_) {}
            if ((fresh.active || (detectedMarker && detectedMarker.active)) && !envInstalledWithActive) {
                installed.env = false;
                installEnvSpoof(fresh.active ? fresh : detectedMarker);
            }
            try { installWebglSpoof(); } catch (_) {}
            try { installGlobalScrub(); } catch (_) {}
            const removed = scrubNow();
            return { removed, stats: { ...scrubStats } };
        }

        function getStealthStatus() {
            return {
                enabled: {
                    maskNative: cfg().maskNative !== false,
                    spoofWebdriver: cfg().spoofWebdriver !== false,
                    spoofHeadlessUA: cfg().spoofHeadlessUA !== false,
                    spoofEnv: cfg().spoofEnv !== false,
                    spoofWebgl: cfg().spoofWebgl !== false,
                    cleanGlobals: cfg().cleanGlobals !== false,
                    pointerEnrich: cfg().pointerEnrich !== false
                },
                installed: { ...installed },
                marker: { ...detectedMarker },
                scrub: { ...scrubStats }
            };
        }

        function install(requireRef) {
            detectedMarker = detectAutomation();
            const c = cfg();
            if (c.maskNative !== false) installNativeMask();
            if (c.spoofWebdriver !== false) installWebdriverSpoof();
            if (c.spoofHeadlessUA !== false || c.spoofEnv !== false) {
                if (detectedMarker.active) installEnvSpoof(detectedMarker);
                else installed.env = true;
            }
            if (c.spoofWebgl !== false) installWebglSpoof();
            if (c.cleanGlobals !== false) installGlobalScrub();
        }

        Object.assign(exports, {
            install,
            installNativeMask,
            installWebdriverSpoof,
            installEnvSpoof,
            installWebglSpoof,
            installGlobalScrub,
            scrubNow,
            hardScrub,
            enrichSimCursor,
            getStealthStatus,
            detectAutomation,
            markNative
        });
    });


    // ------------------------------------------------------------------------
    // upgrade/ui-skin.js — modern skin, Guard v2 pane, stealth suite, palette
    // ------------------------------------------------------------------------
    __BC.define("upgrade/ui-skin.js", function (module, exports, require) {
        const CSS = `
/* ===== BestChess v19.10 Upgrade Skin ===== */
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
#enginePanel[data-tab="guard"] #panelGrid { display: none !important; }
#enginePanel[data-tab="guard"] #upgGuardPane { display: flex; }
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
    display: flex; flex-direction: column; gap: 7px;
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
.upg-field { display: flex; flex-direction: column; gap: 3px; font-size: 10.5px; color: var(--bot-t-sec, #8b949e); font-weight: 600; min-width: 0; }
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
    box-sizing: border-box;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.upg-field input:focus { border-color: var(--upg-accent) !important; box-shadow: 0 0 0 2px rgba(88,166,255,0.18); }
.upg-readonly { height: 26px; display: flex; align-items: center; padding: 0 7px; border-radius: 7px; background: rgba(0,0,0,0.22); border: 1px solid rgba(255,255,255,0.08); font-size: 11px; color: var(--bot-t, #f0f6fc); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.upg-toggle {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    font-size: 11.5px; font-weight: 600; color: var(--bot-t, #f0f6fc);
    cursor: pointer; user-select: none; padding: 1px 0;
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
.upg-pal-list { max-height: 300px; overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.upg-pal-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: 8px; font-size: 12px; cursor: pointer; color: #dfe6ee; }
.upg-pal-item small { color: #8b949e; font-size: 10px; }
.upg-pal-item.active, .upg-pal-item:hover { background: rgba(88,166,255,0.18); color: #fff; }
.upg-pal-foot { display: flex; gap: 14px; padding: 7px 12px; border-top: 1px solid rgba(255,255,255,0.07); font-size: 10px; color: #8b949e; }
`;

        let installedRefs = null;
        let palIndex = 0;
        let palFiltered = [];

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

        function bindStopDrag(el) {
            ["pointerdown", "mousedown", "touchstart"].forEach((t) => {
                el.addEventListener(t, (e) => { e.stopPropagation(); }, { passive: true });
            });
        }

        function getPanel() {
            const { state } = require("core/state.js");
            return { state, panel: state.ui?.panel, shadow: state.shadow };
        }

        function setPanelTab(tab) {
            const { state, panel, shadow } = getPanel();
            if (!panel || !shadow) return;
            const cur = panel.dataset.tab || state.activeMainTab || "engine";
            if (tab === "guard" && cur !== "guard") {
                state._upgLastMainTab = (cur === "features" ? "features" : "engine");
            }
            state.activeMainTab = tab;
            panel.dataset.tab = tab;
            const map = { engine: "tabEngine", features: "tabFeatures", guard: "upgTabGuard" };
            for (const [k, id] of Object.entries(map)) {
                const el = shadow.getElementById(id);
                if (el) el.classList.toggle("active", k === tab);
            }
        }

        function toggleGuardTab() {
            const { panel } = getPanel();
            if (!panel) return;
            const { state } = getPanel();
            if (panel.dataset.tab === "guard") setPanelTab(state._upgLastMainTab || "engine");
            else setPanelTab("guard");
        }

        function syncTabButtons() {
            const { state, panel, shadow } = getPanel();
            if (!shadow || !panel) return;
            const tab = panel.dataset.tab || state.activeMainTab || "engine";
            const map = { engine: "tabEngine", features: "tabFeatures", guard: "upgTabGuard" };
            for (const [k, id] of Object.entries(map)) {
                const el = shadow.getElementById(id);
                if (el) el.classList.toggle("active", k === tab);
            }
        }

        function refreshGuardUI() {
            if (!installedRefs) return;
            const r = installedRefs;
            const { state } = require("core/state.js");
            const guard = require("upgrade/guard.js");
            const stealth = require("upgrade/stealth.js");
            const s = guard.getStatus();
            const c = s.cfg;

            if (r.guardPane) {
                r.riskNum.textContent = s.risk;
                r.riskFill.style.width = Math.max(3, s.risk) + "%";
                const riskColor = s.level === "high" ? "#f85149" : (s.level === "medium" ? "#d29922" : "#3fb950");
                r.riskNum.style.color = riskColor;
                r.statMean.textContent = s.meanMs ? (s.meanMs + " ms") : "–";
                r.statCv.textContent = s.moves >= 5 ? s.cv.toFixed(2) : "–";
                r.statGph.textContent = s.gamesHour + (c.maxGamesPerHour > 0 ? " / " + c.maxGamesPerHour : "");
                r.statMph.textContent = s.movesHour + (c.maxMovesPerHour > 0 ? " / " + c.maxMovesPerHour : "");
                r.statSess.textContent = s.sessionGames + (c.maxGamesPerSession > 0 ? " / " + c.maxGamesPerSession : "");
                r.statBlocked.textContent = s.hiddenBlocks;

                let detail = "Active";
                let pillClass = "upg-pill upg-pill-good";
                let pillText = "Active";
                if (s.breakActive) {
                    detail = "Break · " + fmtDuration(s.breakRemainingMs);
                    pillClass = "upg-pill upg-pill-warn";
                    pillText = "Break";
                } else if (s.paused) {
                    const whyMap = { risk: "Auto-paused (risk)", "session-cap": "Paused (session cap)", manual: "Paused" };
                    detail = whyMap[s.pauseReason] || "Paused";
                    pillClass = "upg-pill upg-pill-warn";
                    pillText = "Paused";
                }
                r.guardDetail.textContent = detail;
                r.guardStatePill.className = pillClass;
                r.guardStatePill.textContent = pillText;
                r.btnPause.textContent = s.paused ? "Resume automation" : "Pause automation";
                r.btnPause.classList.toggle("upg-btn-danger", s.paused);

                try {
                    const st = stealth.getStealthStatus();
                    r.stealthHint.textContent =
                        "Automation markers: " + (st.marker.active ? "detected → spoofed" : "none") +
                        " · Scrub runs: " + st.scrub.runs +
                        " · Markers removed: " + st.scrub.removed +
                        " · Native mask: " + (st.installed.nativeMask ? "on" : "off");
                } catch (_) {}
            }

            // Header badge
            if (r.riskBadge) {
                r.riskBadge.classList.toggle("is-good", s.level === "low");
                r.riskBadge.classList.toggle("is-warn", s.level === "medium");
                r.riskBadge.classList.toggle("is-bad", s.level === "high");
                const lbl = r.riskBadge.querySelector(".lbl");
                if (lbl) lbl.textContent = "RISK " + s.risk;
            }

            if (!r.guardPane) return;
            const activeInGuard = (() => {
                try {
                    const ae = state.shadow && state.shadow.activeElement;
                    return Boolean(ae && r.guardPane.contains(ae));
                } catch (_) { return false; }
            })();
            if (activeInGuard) return;

            r.inMinReact.value = c.minReactionMs;
            r.inJitterMs.value = c.jitterMs;
            r.inJitterRate.value = Math.round(c.jitterRate * 100);
            r.inMicroHes.value = c.microHesitationPct;
            r.inDwellMs.value = c.postPauseDwellMs;
            r.inMaxGph.value = c.maxGamesPerHour;
            r.inMaxMph.value = c.maxMovesPerHour;
            r.inMaxGps.value = c.maxGamesPerSession;
            r.inRiskPause.value = c.riskPauseAt;
            r.inGamesBreak.value = c.gamesBeforeBreak;
            r.inBreakMin.value = c.breakMinutes;
            r.inBreakVar.value = c.breakVariancePct;
            r.chkPauseHidden.checked = c.pauseHidden;
            r.chkAutoPause.checked = c.autoPause;
            r.chkBreaks.checked = c.breakEnabled;
            r.chkAdaptive.checked = c.adaptiveTiming;
            r.chkLogNormal.checked = c.logNormalTiming;
            r.chkMaskNative.checked = c.maskNative;
            r.chkSpoofWd.checked = c.spoofWebdriver;
            r.chkHeadlessUA.checked = c.spoofHeadlessUA;
            r.chkSpoofEnv.checked = c.spoofEnv;
            r.chkSpoofWebgl.checked = c.spoofWebgl;
            r.chkCleanGlobals.checked = c.cleanGlobals;
            r.chkPtrEnrich.checked = c.pointerEnrich;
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
                const { settings } = require("core/state.js");
                const guard = require("upgrade/guard.js");
                const stealth = require("upgrade/stealth.js");
                const st = guard.getStatus();
                const toggleSetting = (key) => {
                    settings[key] = !settings[key];
                    try { require("ui/update-ui.js").syncAllUI(); } catch (_) {}
                };
                actions = [
                    { label: "Open Engine tab", hint: "tab", run: () => setPanelTab("engine") },
                    { label: "Open Features tab", hint: "tab", run: () => setPanelTab("features") },
                    { label: "Open Session Guardian", hint: "tab", run: () => setPanelTab("guard") },
                    { label: st.paused ? "Resume automation" : "Pause automation", hint: "guard", run: () => guard.togglePause() },
                    { label: "Take a 5-minute break", hint: "guard", run: () => { const m = guard.takeBreak(5); toast("Break started: " + m + " min", "warn"); } },
                    { label: "Reset risk statistics", hint: "guard", run: () => guard.resetStats() },
                    { label: "Panic scrub (anti-detect)", hint: "stealth", run: () => { const res = stealth.hardScrub(); toast("Panic scrub: " + res.removed + " markers removed", res.removed ? "good" : "warn"); } },
                    { label: (settings.autoMove ? "Disable" : "Enable") + " Auto-Move", hint: "toggle", run: () => toggleSetting("autoMove") },
                    { label: (settings.autoRun ? "Disable" : "Enable") + " Auto-Analyze", hint: "toggle", run: () => toggleSetting("autoRun") },
                    { label: (settings.humanMode ? "Disable" : "Enable") + " Human Mode", hint: "toggle", run: () => toggleSetting("humanMode") },
                    { label: (settings.simulateMouse ? "Disable" : "Enable") + " Simulated Mouse", hint: "toggle", run: () => toggleSetting("simulateMouse") },
                    { label: (settings.streamerMode ? "Disable" : "Enable") + " Streamer Mode", hint: "toggle", run: () => toggleSetting("streamerMode") }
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
            if (state._upgUiInstalled && installedRefs &&
                installedRefs.shadow === state.shadow &&
                installedRefs.panel && installedRefs.panel.isConnected) {
                try { refreshGuardUI(); } catch (_) {}
                return;
            }
            if (state._upgUiInstalled) {
                try { if (typeof state._upgCleanup === "function") state._upgCleanup(); } catch (_) {}
            }
            state._upgUiInstalled = true;

            const shadow = state.shadow;
            const panel = state.ui.panel;

            const oldStyle = shadow.getElementById("upgStyles");
            if (oldStyle) { try { oldStyle.remove(); } catch (_) {} }
            const style = document.createElement("style");
            style.id = "upgStyles";
            style.textContent = CSS;
            shadow.appendChild(style);

            // Header badge
            const headerRight = panel.querySelector("#panelHeader .header-right");
            let riskBadge = null;
            if (headerRight && !headerRight.querySelector("#upgRiskBadge")) {
                riskBadge = document.createElement("button");
                riskBadge.type = "button";
                riskBadge.id = "upgRiskBadge";
                riskBadge.className = "upg-hdr-badge";
                riskBadge.title = "Toggle Session Guardian";
                riskBadge.innerHTML = `<span class="dot"></span><span class="lbl">RISK 0</span>`;
                bindStopDrag(riskBadge);
                riskBadge.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); toggleGuardTab(); });
                headerRight.insertBefore(riskBadge, headerRight.firstChild);
            } else if (headerRight) {
                riskBadge = headerRight.querySelector("#upgRiskBadge");
            }

            // Tabs
            const tabs = panel.querySelector("#panelTabs");
            let tabGuard = tabs ? tabs.querySelector("#upgTabGuard") : null;
            if (tabs && !tabGuard) {
                tabGuard = document.createElement("button");
                tabGuard.type = "button";
                tabGuard.id = "upgTabGuard";
                tabGuard.className = "seg-btn upg-tab";
                tabGuard.textContent = "Guard";
                tabs.appendChild(tabGuard);
            }
            if (tabGuard) tabGuard.onclick = () => toggleGuardTab();

            // Keep original tab buttons in sync when clicked
            const origTabE = panel.querySelector("#tabEngine");
            const origTabF = panel.querySelector("#tabFeatures");
            if (origTabE) origTabE.addEventListener("click", () => setTimeout(syncTabButtons, 0));
            if (origTabF) origTabF.addEventListener("click", () => setTimeout(syncTabButtons, 0));

            // Panes
            const inner = panel.querySelector("#panelInner") || panel.querySelector("#panelContent");
            const oldPane = panel.querySelector("#upgGuardPane");
            if (oldPane) { try { oldPane.remove(); } catch (_) {} }
            const guardPane = document.createElement("div");
            guardPane.id = "upgGuardPane";
            guardPane.className = "upg-pane";
            guardPane.innerHTML = `
                <div class="upg-pane-head">
                    <div>
                        <div class="upg-pane-title">Session Guardian</div>
                        <div class="upg-pane-sub">Adaptive pacing · session limits · risk monitor · anti-detection suite</div>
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
                        <span>Moves/h <b id="upgStatMph">0</b></span>
                        <span>Session games <b id="upgStatSess">0</b></span>
                        <span>Hidden blocks <b id="upgStatBlocked">0</b></span>
                    </div>
                </div>
                <div class="upg-card">
                    <div class="upg-card-title">Adaptive timing</div>
                    <div class="upg-grid2">
                        <label class="upg-field"><span>Min reaction (ms)</span><input type="number" id="upgInMinReact" min="0" max="2000" step="10"></label>
                        <label class="upg-field"><span>Jitter base (ms)</span><input type="number" id="upgInJitterMs" min="0" max="3000" step="20"></label>
                        <label class="upg-field"><span>Jitter chance (%)</span><input type="number" id="upgInJitterRate" min="0" max="100" step="5"></label>
                        <label class="upg-field"><span>Micro-hesitation (%)</span><input type="number" id="upgInMicroHes" min="0" max="100" step="1"></label>
                        <label class="upg-field"><span>Post-pause dwell (ms)</span><input type="number" id="upgInDwellMs" min="0" max="10000" step="100"></label>
                    </div>
                    <label class="upg-toggle"><span>Clock-aware pacing</span><input type="checkbox" id="upgChkAdaptive"><i></i></label>
                    <label class="upg-toggle"><span>Log-normal timing curve</span><input type="checkbox" id="upgChkLogNormal"><i></i></label>
                    <div class="upg-hint">Clock-aware pacing compresses thinking time under 60s/30s/12s and relaxes it with a comfortable clock. Log-normal timing keeps reaction variance human instead of flat. Micro-hesitation adds an occasional 0.35–1.4s think pause before committing.</div>
                </div>
                <div class="upg-card">
                    <div class="upg-card-title">Session limits &amp; breaks</div>
                    <label class="upg-toggle"><span>Pause automation while tab is hidden</span><input type="checkbox" id="upgChkPauseHidden"><i></i></label>
                    <label class="upg-toggle"><span>Enforce session breaks</span><input type="checkbox" id="upgChkBreaks"><i></i></label>
                    <label class="upg-toggle"><span>Auto-pause when risk is high</span><input type="checkbox" id="upgChkAutoPause"><i></i></label>
                    <div class="upg-grid2">
                        <label class="upg-field"><span>Games before break</span><input type="number" id="upgInGamesBreak" min="1" max="50" step="1"></label>
                        <label class="upg-field"><span>Break length (min)</span><input type="number" id="upgInBreakMin" min="1" max="120" step="1"></label>
                        <label class="upg-field"><span>Break variance (±%)</span><input type="number" id="upgInBreakVar" min="0" max="80" step="5"></label>
                        <label class="upg-field"><span>Max games / hour</span><input type="number" id="upgInMaxGph" min="0" max="60" step="1"></label>
                        <label class="upg-field"><span>Max moves / hour</span><input type="number" id="upgInMaxMph" min="0" max="600" step="10"></label>
                        <label class="upg-field"><span>Max games / session (0=off)</span><input type="number" id="upgInMaxGps" min="0" max="100" step="1"></label>
                        <label class="upg-field"><span>Auto-pause threshold</span><input type="number" id="upgInRiskPause" min="40" max="100" step="1"></label>
                        <label class="upg-field"><span>Status</span><div id="upgGuardDetail" class="upg-readonly">Active</div></label>
                    </div>
                    <div class="upg-btn-row">
                        <button type="button" id="upgBtnPause" class="upg-btn">Pause automation</button>
                        <button type="button" id="upgBtnBreak" class="upg-btn">Take 5-min break</button>
                        <button type="button" id="upgBtnPanic" class="upg-btn upg-btn-primary">Panic scrub</button>
                        <button type="button" id="upgBtnResetRisk" class="upg-btn upg-btn-ghost">Reset stats</button>
                    </div>
                </div>
                <div class="upg-card">
                    <div class="upg-card-title">Anti-detection suite</div>
                    <label class="upg-toggle"><span>Mask injected functions as native</span><input type="checkbox" id="upgChkMaskNative"><i></i></label>
                    <label class="upg-toggle"><span>Neutralize navigator.webdriver</span><input type="checkbox" id="upgChkSpoofWd"><i></i></label>
                    <label class="upg-toggle"><span>Spoof headless User-Agent / UA-CH</span><input type="checkbox" id="upgChkHeadlessUA"><i></i></label>
                    <label class="upg-toggle"><span>Spoof plugins, languages, chrome, permissions, memory</span><input type="checkbox" id="upgChkSpoofEnv"><i></i></label>
                    <label class="upg-toggle"><span>Spoof WebGL software renderers</span><input type="checkbox" id="upgChkSpoofWebgl"><i></i></label>
                    <label class="upg-toggle"><span>Scrub automation globals continuously</span><input type="checkbox" id="upgChkCleanGlobals"><i></i></label>
                    <label class="upg-toggle"><span>Enrich synthetic pointer / mouse events</span><input type="checkbox" id="upgChkPtrEnrich"><i></i></label>
                    <div class="upg-hint" id="upgStealthHint">Loading stealth status…</div>
                    <div class="upg-hint">Environment spoofs only rewrite values that expose automation (HeadlessChrome UA, missing plugins, denied Notification permission, SwiftShader WebGL), so normal browser fingerprints stay untouched. Toggles apply immediately; turn off and reload to fully revert an active spoof.</div>
                </div>`;
            inner.appendChild(guardPane);

            // Toasts
            let toasts = panel.querySelector("#upgToasts");
            if (!toasts) {
                toasts = document.createElement("div");
                toasts.id = "upgToasts";
                panel.appendChild(toasts);
            }

            const refs = {
                shadow, panel, guardPane, riskBadge, toasts,
                guardStatePill: guardPane.querySelector("#upgGuardStatePill"),
                riskNum: guardPane.querySelector("#upgRiskNum"),
                riskFill: guardPane.querySelector("#upgRiskFill"),
                statMean: guardPane.querySelector("#upgStatMean"),
                statCv: guardPane.querySelector("#upgStatCv"),
                statGph: guardPane.querySelector("#upgStatGph"),
                statMph: guardPane.querySelector("#upgStatMph"),
                statSess: guardPane.querySelector("#upgStatSess"),
                statBlocked: guardPane.querySelector("#upgStatBlocked"),
                guardDetail: guardPane.querySelector("#upgGuardDetail"),
                stealthHint: guardPane.querySelector("#upgStealthHint"),
                inMinReact: guardPane.querySelector("#upgInMinReact"),
                inJitterMs: guardPane.querySelector("#upgInJitterMs"),
                inJitterRate: guardPane.querySelector("#upgInJitterRate"),
                inMicroHes: guardPane.querySelector("#upgInMicroHes"),
                inDwellMs: guardPane.querySelector("#upgInDwellMs"),
                inMaxGph: guardPane.querySelector("#upgInMaxGph"),
                inMaxMph: guardPane.querySelector("#upgInMaxMph"),
                inMaxGps: guardPane.querySelector("#upgInMaxGps"),
                inRiskPause: guardPane.querySelector("#upgInRiskPause"),
                inGamesBreak: guardPane.querySelector("#upgInGamesBreak"),
                inBreakMin: guardPane.querySelector("#upgInBreakMin"),
                inBreakVar: guardPane.querySelector("#upgInBreakVar"),
                chkPauseHidden: guardPane.querySelector("#upgChkPauseHidden"),
                chkAutoPause: guardPane.querySelector("#upgChkAutoPause"),
                chkBreaks: guardPane.querySelector("#upgChkBreaks"),
                chkAdaptive: guardPane.querySelector("#upgChkAdaptive"),
                chkLogNormal: guardPane.querySelector("#upgChkLogNormal"),
                chkMaskNative: guardPane.querySelector("#upgChkMaskNative"),
                chkSpoofWd: guardPane.querySelector("#upgChkSpoofWd"),
                chkHeadlessUA: guardPane.querySelector("#upgChkHeadlessUA"),
                chkSpoofEnv: guardPane.querySelector("#upgChkSpoofEnv"),
                chkSpoofWebgl: guardPane.querySelector("#upgChkSpoofWebgl"),
                chkCleanGlobals: guardPane.querySelector("#upgChkCleanGlobals"),
                chkPtrEnrich: guardPane.querySelector("#upgChkPtrEnrich"),
                btnPause: guardPane.querySelector("#upgBtnPause"),
                btnBreak: guardPane.querySelector("#upgBtnBreak"),
                btnPanic: guardPane.querySelector("#upgBtnPanic"),
                btnResetRisk: guardPane.querySelector("#upgBtnResetRisk")
            };
            installedRefs = refs;

            const guard = requireRef("upgrade/guard.js");
            const stealth = requireRef("upgrade/stealth.js");

            const bindNumber = (el, key, transform) => {
                if (!el) return;
                el.addEventListener("change", () => {
                    const raw = Number(el.value);
                    if (!Number.isFinite(raw)) return;
                    guard.G.cfg[key] = transform ? transform(raw) : raw;
                    guard.saveCfg();
                    refreshGuardUI();
                });
            };
            const bindCheck = (el, key, after) => {
                if (!el) return;
                el.addEventListener("change", () => {
                    guard.G.cfg[key] = Boolean(el.checked);
                    guard.saveCfg();
                    if (after) { try { after(); } catch (_) {} }
                    refreshGuardUI();
                });
            };

            bindNumber(refs.inMinReact, "minReactionMs", (v) => guard.clamp(v, 0, 2000));
            bindNumber(refs.inJitterMs, "jitterMs", (v) => guard.clamp(v, 0, 3000));
            bindNumber(refs.inJitterRate, "jitterRate", (v) => guard.clamp(v, 0, 100) / 100);
            bindNumber(refs.inMicroHes, "microHesitationPct", (v) => guard.clamp(Math.round(v), 0, 100));
            bindNumber(refs.inDwellMs, "postPauseDwellMs", (v) => guard.clamp(Math.round(v), 0, 10000));
            bindNumber(refs.inMaxGph, "maxGamesPerHour", (v) => guard.clamp(Math.round(v), 0, 60));
            bindNumber(refs.inMaxMph, "maxMovesPerHour", (v) => guard.clamp(Math.round(v), 0, 600));
            bindNumber(refs.inMaxGps, "maxGamesPerSession", (v) => guard.clamp(Math.round(v), 0,100));
            bindNumber(refs.inRiskPause, "riskPauseAt", (v) => guard.clamp(Math.round(v), 40, 100));
            bindNumber(refs.inGamesBreak, "gamesBeforeBreak", (v) => guard.clamp(Math.round(v), 1, 50));
            bindNumber(refs.inBreakMin, "breakMinutes", (v) => guard.clamp(Math.round(v), 1, 120));
            bindNumber(refs.inBreakVar, "breakVariancePct", (v) => guard.clamp(Math.round(v), 0, 80));

            bindCheck(refs.chkPauseHidden, "pauseHidden");
            bindCheck(refs.chkAutoPause, "autoPause");
            bindCheck(refs.chkBreaks, "breakEnabled");
            bindCheck(refs.chkAdaptive, "adaptiveTiming");
            bindCheck(refs.chkLogNormal, "logNormalTiming");
            bindCheck(refs.chkMaskNative, "maskNative", () => { if (guard.G.cfg.maskNative) stealth.installNativeMask(); });
            bindCheck(refs.chkSpoofWd, "spoofWebdriver", () => { if (guard.G.cfg.spoofWebdriver) stealth.installWebdriverSpoof(); });
            bindCheck(refs.chkHeadlessUA, "spoofHeadlessUA", () => { if (guard.G.cfg.spoofHeadlessUA) stealth.installEnvSpoof(stealth.detectAutomation()); });
            bindCheck(refs.chkSpoofEnv, "spoofEnv", () => { if (guard.G.cfg.spoofEnv) stealth.installEnvSpoof(stealth.detectAutomation()); });
            bindCheck(refs.chkSpoofWebgl, "spoofWebgl", () => { if (guard.G.cfg.spoofWebgl) stealth.installWebglSpoof(); });
            bindCheck(refs.chkCleanGlobals, "cleanGlobals", () => { if (guard.G.cfg.cleanGlobals) stealth.installGlobalScrub(); });
            bindCheck(refs.chkPtrEnrich, "pointerEnrich");

            refs.btnPause.addEventListener("click", () => { guard.togglePause(); refreshGuardUI(); });
            refs.btnBreak.addEventListener("click", () => {
                const m = guard.takeBreak(5);
                toast("Break started: " + m + " min", "warn");
                refreshGuardUI();
            });
            refs.btnPanic.addEventListener("click", () => {
                const res = stealth.hardScrub();
                toast("Panic scrub: " + res.removed + " markers removed", res.removed ? "good" : "warn");
                refreshGuardUI();
            });
            refs.btnResetRisk.addEventListener("click", () => { guard.resetStats(); toast("Risk stats reset", "good"); refreshGuardUI(); });

            const palette = buildPalette(shadow);
            state._upgPaletteOpen = () => { try { palette.open(); } catch (_) {} };

            guard.subscribe(() => { try { refreshGuardUI(); } catch (_) {} });
            state._upgCleanup = () => {
                try { palette.close(); } catch (_) {}
                state._upgPaletteOpen = null;
            };

            refreshGuardUI();
            syncTabButtons();
            const timer = setInterval(() => {
                try {
                    if (!panel.isConnected) { clearInterval(timer); return; }
                    refreshGuardUI();
                    syncTabButtons();
                } catch (_) {}
            }, 500);
            state._upgUiTimer = timer;
        }

        Object.assign(exports, { install, toast, fmtDuration, setPanelTab, toggleGuardTab });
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

        function panicScrub() {
            if (!ensurePanel()) return;
            const stealth = require("upgrade/stealth.js");
            const res = stealth.hardScrub();
            try {
                require("upgrade/ui-skin.js").toast("Panic scrub: " + res.removed + " markers removed", res.removed ? "good" : "warn");
            } catch (_) {}
        }

        function diagnostics() {
            const { state } = require("core/state.js");
            const ver = require("upgrade/store.js").UPGRADE_VERSION;
            let guardStatus = null;
            let stealthStatus = null;
            try { guardStatus = require("upgrade/guard.js").getStatus(); } catch (_) {}
            try { stealthStatus = require("upgrade/stealth.js").getStealthStatus(); } catch (_) {}
            const report = {
                upgradeVersion: ver,
                panelMounted: Boolean(state.ui?.panel),
                panelHidden: Boolean(state.ui?.panel?.classList?.contains("ui-hidden")),
                guard: guardStatus ? {
                    risk: guardStatus.risk,
                    level: guardStatus.level,
                    paused: guardStatus.paused,
                    pauseReason: guardStatus.pauseReason,
                    breakActive: guardStatus.breakActive,
                    gamesHour: guardStatus.gamesHour,
                    movesHour: guardStatus.movesHour,
                    sessionGames: guardStatus.sessionGames
                } : null,
                stealth: stealthStatus
            };
            try { console.log("[BestChess] Diagnostics", report); } catch (_) {}
            if (ensurePanel()) {
                require("upgrade/ui-skin.js").toast("v" + ver + " · unlocked · risk " + (guardStatus ? guardStatus.risk : 0), "good");
            }
        }

        function registerAll() {
            if (registered) return;
            registered = true;
            const commands = [
                ["BestChess: Session Guardian", () => openTab("guard"), "g"],
                ["BestChess: Panic Scrub (anti-detect)", panicScrub, "p"],
                ["BestChess: Show / Hide Panel (Alt+H)", togglePanel, "h"],
                ["BestChess: Command Palette (Ctrl+K)", openPalette, "k"],
                ["BestChess: Diagnostics", diagnostics, "d"]
            ];
            const results = commands.map(([label, fn, key]) => Boolean(register(label, fn, key)));
            const ok = results.some(Boolean);
            if (!ok) {
                try { console.warn("[BestChess-Upgrade] Menu commands unavailable; grant GM_registerMenuCommand to enable."); } catch (_) {}
            }
        }

        Object.assign(exports, { registerAll, ensurePanel, panicScrub });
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
                    if (!state._upgUiInstalled || !state._upgUiTimer) require("upgrade/ui-skin.js").install(require);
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

                const stealth = require("upgrade/stealth.js");
                stealth.install(require);

                // Menu entries (Violentmonkey/Tampermonkey toolbar menu).
                require("upgrade/menu.js").registerAll();

                // Self-heal: mount the panel even if the base timer was throttled or delayed.
                startWatchdog();

                console.log("[BestChess] Upgrade " + require("upgrade/store.js").UPGRADE_VERSION + " loaded (Guard v2 + Stealth suite).");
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
        // The dev live loader re-evaluates this chunk; never stack a second wrapper.
        if (orig.__upgPatched) return;
        const wrapped = function (module, exports, require) {
            orig(module, exports, require);
            try {
                after(module.exports, require);
            } catch (err) {
                console.warn("[BestChess-Upgrade] Patch failed for " + id + ":", err);
            }
        };
        wrapped.__upgPatched = true;
        __BC.defs[id] = wrapped;
    }

    // 1. Move executor: Session Guardian gate + adaptive pacing delay.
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

    // 2. Auto-queue: zero out queueing while locked, paused, on break, or capped.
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
