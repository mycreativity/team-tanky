# T27 mode choice

Start card: [Play online] ({type:'play'}, unchanged) and [Play the computer] ({type:'playBot'}, closed match).

- server/lobby.js: `closed` flag, set by playBot's bot match, cleared with the seats; a match started by the botWait is never closed. Closed: visitor standing is 'full', play/playBot/rematch never take over. Header comment rewritten.
- Client: play_overlay.js `button2` (id playbot-button) + online_game.js `join(type)`; ?bot=now makes [Play online] send playBot. Rematch is unchanged (stays a computer match server-side).
- README + protocol.js comment updated; style.css `.play-bot`.
- Tests: 2 new in tests/lobby_bot.test.js, play_overlay.test.js updated. npm test: 925 pass, 0 fail.
- Shots: shots/start_844x390.png, shots/start_1440x900.png (taken on PORT=8097: 8080 is held by another process here).
