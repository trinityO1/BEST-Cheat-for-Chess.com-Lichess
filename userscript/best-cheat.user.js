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
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/01-core.js#sha256=M1s9P+K2u6GOmSTaaN6AIGf5B4CazyboBuRNMRh4bGY=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/02-hooks.js#sha256=Le/UhkZ43Ix+8SvcNGL9xmdGBJDjin8GUX/1WeHt/3E=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/03-i18n.js#sha256=0nt0MlKVEexh+IyZmbcMpn+kHk0uiziFRvjhnvg4BjE=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/04-chess.js#sha256=a6zdlYrxeiVCysJQrls8BS4BVCmUm/5dDvEjOcbafro=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/05-features.js#sha256=3Q3b/clhgUT6H86eDAGhiQlK2fEG3zBLzmNtafFN67U=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/06-openings.js#sha256=wzj7NKZVd6G9p6MlQ5ZTvyiRr2ko8sirX2wfDmPawaY=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/07-visuals.js#sha256=tamTO2/dgsmnuSF0OkUZSAbT38LU87U8gcaKutxC1hQ=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/08-engines.js#sha256=UeteBJ9w9y3s7XcU39MVtSwMGxzktghWQ4wGI4yGB7Y=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/09-analysis.js#sha256=DKV7naG0jX9A/7PXtbc4Rn5iaSNcRKSSlAD4LVWvR+E=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/10-puzzles-automation.js#sha256=R3hUOxf8hjUh65Oey0L5JDLv2VKog2/yun14hFE/pbs=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/11-ui.js#sha256=ZsGkjRoDyVmGJR+3fLtg7WJfx1cFN24DAc7kwEAfeFU=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/12-main.js#sha256=sEHIDHLCNF50Scm7MT5VdMgjbI7b6UDCsq/VaYoTWYI=
// @require       https://cdn.jsdelivr.net/gh/trinityO1/BEST-Cheat-for-Chess.com-Lichess@0d36eadf5dac0e26e31dbf6d306a0ab4f323aa4a/dist/13-upgrade.js#sha256=Hx5Qa3MEKiWilsVoZISNLHuiYrEOOWE6wVDcco29h8M=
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
