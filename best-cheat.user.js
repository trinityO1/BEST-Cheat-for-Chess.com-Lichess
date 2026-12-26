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
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/01-core.js#sha256=0TqBWyq0EzrIHexylt7v3yTcwtOO9/XpQAXSVniHmww=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/02-hooks.js#sha256=YCdN77bAq83pa1qXjIRr6G+wTtOaOztGqIeqHIeBB+c=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/03-i18n.js#sha256=+KXGkv7ME3jK5dtNzEvDoQL1Lu4Qr3noRxTDtR3/VdY=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/04-chess.js#sha256=IEQ9/whBIUij2sIRv5nzFeR8/Dt9KkOx1b+y2VBTRd4=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/05-features.js#sha256=x67hUQz+olB6dZmt7JsuVN8oXhdXsKWXmw9Rgl9Zxyk=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/06-openings.js#sha256=9+g524XMLN46wA6LPSwsD+fgPxXx+IFmVfBnit7oZgM=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/07-visuals.js#sha256=jJ8Zmmi0p3a1twKmUcAnnzzWh6qtphxPAI7xpv9yOJI=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/08-engines.js#sha256=ravqevkg5IPSM/m4ZuBiWDsYQbPdKoReUBugK8Dp87s=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/09-analysis.js#sha256=WRrICcmIwjY9nnG5+sKvjnwYGLyTtXMDpQBlYFsDO2s=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/10-puzzles-automation.js#sha256=w1mJkcNg51I0R6ACX+3tU9GOjTqHcd0oNE69yp95dGk=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/11-ui.js#sha256=z4rb2HQla7PrIG4AoBPqNh4Q8xyjo0YKezTbbd8y3C4=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/12-main.js#sha256=vhpjcpR/V5JaqDTz1HgYBYfkgufGFIKE8RGfJXIxovo=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@6c49343378ec24562e03788d6a08c053275bd29c/dist/13-upgrade.js#sha256=VVXe3KsSCEPC7bftJi6JL4LkySINRpYD9WFQFpM9kek=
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
