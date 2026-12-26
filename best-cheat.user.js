// ==UserScript==
// @name          BEST Cheat for Chess.com & Lichess (NEW Stockfish 19, Maia-3 & Humanization)
// @namespace     http://tampermonkey.net/
// @version       19.8.0
// @description   High-performance Chess.com & Lichess assistant with all newest and most powerful models, countless customization options, and the most advanced Chess.com/Lichess engine analysis system ever created.
// @author        Ech0
// @copyright     2026, Ech0
// @license       All Rights Reserved
// @match         https://www.chess.com/*
// @match         https://lichess.org/*
// @connect       chess-api.com
// @connect       stockfish.online
// @connect       chessvox.com
// @connect       tablebase.lichess.ovh
// @connect       unpkg.com
// @connect       cdnjs.cloudflare.com
// @connect       cdn.jsdelivr.net
// @connect       fastly.jsdelivr.net
// @connect       gcore.jsdelivr.net
// @connect       raw.githubusercontent.com
// @connect       github.com
// @connect       release-assets.githubusercontent.com
// @connect       objects.githubusercontent.com
// @connect       esm.sh
// @connect       huggingface.co
// @connect       hf.co
// @connect       cdn-lfs.hf.co
// @connect       us.aws.cdn.hf.co
// @connect       explorer.lichess.ovh
// @connect       api.chess.com
// @connect       api.audius.co
// @connect       discoveryprovider.audius.co
// @connect       api.openverse.org
// @connect       archive.org
// @connect       de1.api.radio-browser.info
// @connect       fi1.api.radio-browser.info
// @connect       at1.api.radio-browser.info
// @connect       all.api.radio-browser.info
// @connect       www.youtube.com
// @connect       api.invidious.io
// @connect       127.0.0.1
// @connect       localhost
// @connect       *
// @grant         GM_getResourceText
// @grant         GM_getValue
// @grant         GM_setValue
// @grant         GM_xmlhttpRequest
// @grant         GM_registerMenuCommand
// @grant         GM.registerMenuCommand
// @grant         GM.getResourceText
// @grant         GM.getValue
// @grant         GM.setValue
// @grant         GM.xmlHttpRequest
// @grant         unsafeWindow
// @resource      stockfish.js https://unpkg.com/stockfish@19.0.1/bin/stockfish-19-lite-single.js
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/01-core.js#sha256=3VIhpFojLju/crdCCoPa9onavboEs3gaKNk6fHJFHeM=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/02-hooks.js#sha256=+2T5DJVJSFWwtlvznKGm4FXpDojMGOoyetuk0IH/qQ8=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/03-i18n.js#sha256=kz0VjMMwQoE0QK8uZQ0YA33g5fGGFShpVFsgguTf7FE=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/04-chess.js#sha256=N3K5VPz5tHgCLYwra6Z6Vox8KJYaLid/Ahfdkho1Ccc=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/05-features.js#sha256=6KWh2ORhNBDeJ+NRV731DrBpRMoIVp4RWBA8rBNpCTI=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/06-openings.js#sha256=cg4H1fftPNr8IiOvGwKZ2Y1hS76QoBPkFJr+GH95f1A=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/07-visuals.js#sha256=7qjkkmswR3e1XSWLZlH8E+Wvmq8NHynW5H6JiwvSH1g=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/08-engines.js#sha256=R0uTYR9bxApJf2l9fzRNV2GmAL4/Nra6EEqR3vm2jZw=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/09-analysis.js#sha256=S8w7blylxFSZkRiJsPu+i/vbRLpUbt7Kctv1yqi0jUA=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/10-puzzles-automation.js#sha256=aCWhNfd3iWc/WBCPbwyt2vwe8LNaShlYDkw5oOrJmVI=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/11-ui.js#sha256=LdeSie2Jx4Z4dU5f19d4tyL5wVvSISHZ9lBwAQJX45k=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/12-main.js#sha256=+508Az+b1igGnLIkKbG9if5K1VQE4ccpyW7woVnwbGE=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@2dd34a7394e7042fb3501fb05b41286b748f6a61/dist/13-upgrade.js#sha256=6d1ZViXMokuwSCzSaVfi6RCXk/+3NmZDMbgop7jyVTg=
// @antifeature   tracking Counts total live active users via a lightweight WebSocket (1-byte "p" keepalive ping every 10m only; zero usernames, cookies, IP logs, or game data sent or stored). Live graph: https://ech0.greasyfork.workers.dev
// @run-at        document-start
// @downloadURL https://raw.githubusercontent.com/trinityO1/BEST-Cheat-for-Chess.com-Lichess/main/best-cheat.user.js
// @updateURL https://raw.githubusercontent.com/trinityO1/BEST-Cheat-for-Chess.com-Lichess/main/best-cheat.meta.js
// ==/UserScript==

(function () {
    "use strict";
    try {
        const reg = (typeof globalThis !== "undefined" ? globalThis : window).__BEST_CHESS_MODULES__;
        if (!reg) {
            console.error("[BestChess] Module registry missing; ensure all @require modules loaded cleanly.");
            return;
        }
        reg.require("main/bootstrap.js").boot();
    } catch (err) {
        console.error("[BestChess] Bootstrap error:", err);
    }
})();
