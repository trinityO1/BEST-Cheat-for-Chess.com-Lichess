// ==UserScript==
// @name          BEST Cheat for Chess.com & Lichess (NEW Stockfish 19, Maia-3 & Humanization)
// @namespace     http://tampermonkey.net/
// @version       19.6.0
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
// @grant         GM.getResourceText
// @grant         GM.getValue
// @grant         GM.setValue
// @grant         GM.xmlHttpRequest
// @grant         unsafeWindow
// @resource      stockfish.js https://unpkg.com/stockfish@19.0.1/bin/stockfish-19-lite-single.js
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/01-core.js#sha256=lSiFRYkvJY70zsCYfKBZiwSc+28gAefjDBJ9MvEEf/g=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/02-hooks.js#sha256=fcICD1CAb6bfpgeHXTagDTShZ2TdfmiL0Wa1I5eFeYY=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/03-i18n.js#sha256=wK+UeSs2NNUMsCOnSnJsBeHhk4r+avJLEe3cyiaNSR8=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/04-chess.js#sha256=t5PLErQzok2wRyXToaiwQdmtLzfDvYQn1R2SRKuoDxs=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/05-features.js#sha256=XSsBan1zhrbGNUXw2Q6GAGPXYDb2XO7Sde+c7OQLvvU=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/06-openings.js#sha256=+38DN2EaGAcM2RwpL5FBH4HjZn2xHfo/DRoukWYQQ9U=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/07-visuals.js#sha256=denuVOXPukEY7N9XZnw2fz2y8u4OJeW1zXleXRNeVrw=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/08-engines.js#sha256=CQ6F6ExnDzXX4nj02LBCNSjFAWeECbnmtcR8jJCxgp8=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/09-analysis.js#sha256=7ZfdKpA8R/cuNgmCNKB4lxTdb5tNlH99tHo+pj2dlxU=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/10-puzzles-automation.js#sha256=4gPIPDL5fpSstFGI49xBeAaIj3Y+EGo5eCXrfsdyv4Q=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/11-ui.js#sha256=3hFPT07qZ3oBJVB9lqanOTqoE4UusiSkp8+oH+UNuqc=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/12-main.js#sha256=JIfqYPx38Clwkf6CNEVjAoGJ0VFizLKyyt7RgHEAqog=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@80471222cc8b4223891b5a3528443a2a5e920f16/dist/13-upgrade.js#sha256=qgZPojl8g4AGbjmnVDS2TpeIV0QNvvuxsSZAgTx/YOE=
// @antifeature   tracking Counts total live active users via a lightweight WebSocket (1-byte "p" keepalive ping every 10m only; zero usernames, cookies, IP logs, or game data sent or stored). Live graph: https://ech0.greasyfork.workers.dev
// @run-at        document-start
// @downloadURL https://raw.githubusercontent.com/trinityO1/BEST-Cheat-for-Chess.com-Lichess/main/userscript/best-cheat.user.js
// @updateURL https://raw.githubusercontent.com/trinityO1/BEST-Cheat-for-Chess.com-Lichess/main/userscript/best-cheat.meta.js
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
