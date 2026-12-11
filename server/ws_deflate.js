// The permessage-deflate settings of the game's WebSocket (server/main.js; tools/perf_units.mjs measures with the same).
//
// Every message the server sends is deflated (with context takeover ws ignores `threshold`: a message left out would break
// the stream's window), and the server's deflate stream keeps its window from one message to the
// next (context takeover, which the page's WebSocket does by default). A snapshot is mostly what the one before was with
// a few numbers changed, so a stream that remembers the last snapshot sends about half of what a fresh deflate does
// (issue #134, 100 tanks: raw 5.1 to 5.6 KB, deflated per message 1.6 to 1.8 KB, with takeover 0.8 to 1.0 KB). Messages
// of the page to the server are small and rare: those keep no context.
export const WS_DEFLATE = { serverNoContextTakeover: false, clientNoContextTakeover: true };
