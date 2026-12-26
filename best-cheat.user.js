// ==UserScript==
// @name          BEST Cheat for Chess.com & Lichess (NEW Stockfish 19, Maia-3 & Humanization)
// @namespace     http://tampermonkey.net/
// @version       19.10.0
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
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/01-core.js#sha256=zpCt1bouJhFUIBJwpNv0lrOG3ok2F2kHEqvaHQ96hy0=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/02-hooks.js#sha256=hsoXdCaF6LpApi416UfkRM82ObUapsd0ap/M5cZ0zD8=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/03-i18n.js#sha256=KfXpfKLEvw5IF1uUQInNIF3YQLZxbxPWP2iwlDoYo60=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/04-chess.js#sha256=VCUE2vsZjmCBsV4orUGGqTTr12lzeKGBkrBcoyyhUe4=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/05-features.js#sha256=sUNoznnwFcu9U1CzMb7BLJa7kmn/nMPPAzcawWayTeo=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/06-openings.js#sha256=HUsKzJ253qIE+/MUY+rWmWH60Mxfc1BVl7IuvOc2+Kg=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/07-visuals.js#sha256=OuCn7zLmHCkZUchJhoTyXtc4M46TD0aHoHnbEnXx3aQ=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/08-engines.js#sha256=NMSCqFkXE2Xk+KXKqrup/LxAqeFs6xpU1axq1+vHsz0=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/09-analysis.js#sha256=ZsDPnDR3F6jSME3P6179OC3M/o6VMD4mUghQhYEW16k=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/10-puzzles-automation.js#sha256=gzgw+/5gNI6z6ynsIufni0l5HtLlCTXm5F0KKTouAXY=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/11-ui.js#sha256=uKlJdth7aSpp3j2Cr9QD2HK+g3LhYEvD0mzlmdlm2LQ=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/12-main.js#sha256=XiafOo6BAeVHxJM58gvrRbVBLagCj3eF4moBCNO1uno=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@3407075336f2389457a756c2ca9437deaca90cbf/dist/13-upgrade.js#sha256=QAFWsA2VQrANreu480ShGjH57aZ4B+pjvQsK1IFuLmM=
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
