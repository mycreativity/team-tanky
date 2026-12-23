// The page behind an invite link (#412, design J11g): GET /i/<code>, for a device without the app. With the app the link opens the app.
// It says who challenges you and offers the app; it runs no script and loads none of the game. Opening it changes nothing: the invite is
// used by the app (invite.open, server/journey/friends.js). Of the sender it shows the name and the rank's picture, no more.
//
// GET /.well-known/assetlinks.json lets an Android phone verify that this app may open these links by itself.

import { rankInfo } from '../src/journey/data/ranks.js';
import { createLimiter } from './journey/ask.js';

export const APP_ID = 'nl.mycreativity.wolframvalley';
const OLD_APP_ID = 'nl.mycreativity.teamtanky'; // the app from before the new name (#475): links to the old address still open it
export const APP_SCHEME = 'wolframvalley';
/** The keys the Android app is signed with (`apksigner verify --print-certs downloads/wolfram-valley.apk`). A store release adds its own. */
export const APP_KEYS = ['28:5B:CD:E6:30:2D:D6:2B:C6:44:A4:6D:21:A1:34:D1:89:2D:28:10:70:FB:19:3B:1F:56:4A:F9:D6:97:0C:0C'];
export const PAGE_LIMIT = { burst: 60, per: 1 }; // by address: nobody finds codes by trying

const CODE = /^[A-Za-z0-9]{6,32}$/;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** 'android' | 'iphone' | 'other', from the user agent. */
export const deviceOf = (agent = '') => (/Android/i.test(agent) ? 'android' : /iPhone|iPad|iPod/i.test(agent) ? 'iphone' : 'other');

/** The address of the button Open Wolfram Valley. On Android without the app (or with one from before the links) it leads back to `back`, this page. */
export function openUrl(device, code, back) {
  const path = code ? `i/${code}` : 'i';
  return device === 'android' ? `intent://${path}#Intent;scheme=${APP_SCHEME};package=${APP_ID};S.browser_fallback_url=${encodeURIComponent(back)};end` : `${APP_SCHEME}://${path}`;
}

const CSS = `
@font-face{font-family:Big;src:url(/assets/fonts/BigShouldersDisplay-VF.woff2) format("woff2");font-weight:100 900;font-display:swap}
@font-face{font-family:Chivo;src:url(/assets/fonts/Chivo-VF.woff2) format("woff2");font-weight:100 900;font-display:swap}
*{box-sizing:border-box;margin:0}
html{background:#101112;color:#f4efe4;font:16px/1.25 Chivo,system-ui,sans-serif;-webkit-text-size-adjust:100%}
body{position:relative;isolation:isolate;overflow-x:hidden;min-height:100vh;min-height:100dvh;padding:calc(24px + env(safe-area-inset-top)) calc(24px + env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) calc(24px + env(safe-area-inset-left))}
body::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(#0a0b0c99,#0a0b0c99),url(/assets/ui/keyart/forged.jpg) center/cover}
h1,h2,.go{font-family:Big,Impact,sans-serif;font-weight:800;text-transform:uppercase;line-height:1}
.mark{display:block;width:58px;height:58px}
h1{margin-top:8px;font-size:min(56px,12.6vw);letter-spacing:.01em}
h1 span{color:#f5c400}
main{margin-top:clamp(20px,17vh,144px);max-width:380px}
.who{display:flex;gap:16px;align-items:center;margin-bottom:24px}
.who img{width:64px;height:64px;border:1px solid #6b7780;clip-path:polygon(6px 0,58px 0,100% 6px,100% 58px,58px 100%,6px 100%,0 58px,0 6px)}
h2{font-size:38px;overflow-wrap:anywhere}
.who h2+p{margin-top:4px}
.gone{font-size:34px;line-height:1.18;margin-bottom:12px}
.line{font-size:15px}
nav{margin-top:32px;max-width:380px}
.go{position:relative;isolation:isolate;display:grid;place-items:center;height:66px;margin-bottom:14px;color:#f4efe4;font-size:24px;letter-spacing:.035em;text-decoration:none;text-shadow:0 1px 2px #000d,0 0 5px #0008}
.go::before{content:"";position:absolute;inset:0;z-index:-1;border:solid #2a3038;border-width:0 90.14px;border-image:url(/assets/ui/journey/plate-steel-l.webp) 0 295 fill stretch;filter:drop-shadow(0 3px 4px #0009)}
.go::after{content:"";position:absolute;inset:0 90px;z-index:-1;background:url(/assets/ui/journey/plate-steel-bolts.webp) center/auto 100% space}
.main{color:#121212;text-shadow:0 1px 0 #ffffff40}
.main::before{border-color:#f5c400;border-width:0 81.28px;border-image:url(/assets/ui/journey/plate-yellow-l.webp) 0 266 fill stretch}
.main::after{inset:0 60px;background:url(/assets/ui/journey/plate-yellow-bolts.webp) center/auto 100% space,url(/assets/ui/journey/plate-yellow-face.webp) center/auto 100% no-repeat;-webkit-mask-image:linear-gradient(90deg,#0000,#000 12px calc(100% - 12px),#0000);mask-image:linear-gradient(90deg,#0000,#000 12px calc(100% - 12px),#0000)}
.go:active{translate:0 1px}
.go:focus-visible{outline:3px solid #f4efe4;outline-offset:2px}
small{display:block;margin-top:2px;color:#a8a296;font-size:13px;text-align:center}
@media (max-height:620px) and (min-width:560px){
  header{display:flex;gap:10px;align-items:center} h1{margin:0}
  body{display:grid;grid-template-columns:minmax(0,380px) minmax(0,352px);grid-template-rows:auto 1fr;column-gap:40px}
  header{grid-column:1/-1} main,nav{margin-top:38px}
}`;

/**
 * The page. `from` {name, rank} the one who sent the link, or null: the link no longer works. `device` as deviceOf; `code`; `url` the page's
 * own address, for the preview in a chat and the way back.
 */
export function invitePage({ from, device, code, url }) {
  const name = from && esc(from.name), base = new URL(url).origin;
  const title = from ? `${name} challenges you in Wolfram Valley` : 'Wolfram Valley';
  const line = !from ? 'Ask your friend for a new link. You can play without one too.' : device === 'other' ? 'Open this link on your phone.' : `You become friends and ${name} hears that you are ready to play.`;
  const open = (main) => `<a class="go${main ? ' main' : ''}" href="${esc(openUrl(device, from ? code : null, url))}">Open Wolfram Valley</a>`;
  const buttons = device === 'android' ? `<a class="go main" href="/downloads/wolfram-valley.apk">Install</a>${open(false)}${from ? '<small>Installed? Come back here and tap Open.</small>' : ''}`
    : device === 'iphone' ? `${open(true)}<small>The iPhone app cannot be downloaded yet.</small>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#101112">
<title>${title}</title>
<meta property="og:title" content="${title}">
<meta property="og:description" content="${esc(from ? 'Open the link and play.' : line)}">
<meta property="og:image" content="${esc(base)}/assets/ui/keyart/forged.jpg">
<meta property="og:url" content="${esc(url)}">
<link rel="icon" href="/assets/icons/favicon-32.png">
<style>${CSS}</style>
</head>
<body>
<header><img class="mark" src="/assets/ui/mark.svg" alt=""><h1>Wolfram <span>Valley</span></h1></header>
<main>${from ? `<div class="who"><img src="/${rankInfo(from.rank).portrait}" alt=""><div><h2>${name}</h2><p>challenges you</p></div></div>` : '<h2 class="gone">This invite no longer works</h2>'}
<p class="line">${line}</p></main>
${buttons ? `<nav>${buttons}</nav>` : ''}
</body>
</html>
`;
}

const assetLinks = JSON.stringify([APP_ID, OLD_APP_ID].map((id) => ({ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: id, sha256_cert_fingerprints: APP_KEYS } })));

/** Who fetches a link to show a preview of it in a chat: not somebody who opened it. */
const PREVIEW = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|skype|curl|wget/i;

/** `inviteFrom(code)` async {name, rank} | null; `addressOf(req)`; `now()` seconds. The handler answers whether the request was its own. */
export function createInvitePage({ inviteFrom, addressOf, now, log = () => {}, opened = () => {} }) {
  const limiter = createLimiter(now);
  return function handle(req, res) {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { return false; }
    const links = url.pathname === '/.well-known/assetlinks.json', m = /^\/i(?:\/([^/]*))?\/?$/.exec(url.pathname);
    if (!links && !m) return false;
    const send = (status, type, body, more = {}) => {
      res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...more });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const plain = (status, words, more) => send(status, 'text/plain; charset=utf-8', `${words}\n`, more);
    if (req.method !== 'GET' && req.method !== 'HEAD') { plain(405, 'Method not allowed', { Allow: 'GET, HEAD' }); return true; }
    if (links) { send(200, 'application/json', assetLinks); return true; }
    if (!limiter.take(addressOf(req), PAGE_LIMIT)) { plain(429, 'Too many tries. Wait a moment.', { 'Retry-After': '10' }); return true; }
    const code = CODE.test(m[1] ?? '') ? m[1] : null, host = /^[\w.:[\]-]+$/.test(req.headers.host ?? '') ? req.headers.host : 'localhost';
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    Promise.resolve(code && inviteFrom(code)).then((from) => {
      if (from && req.method === 'GET' && !PREVIEW.test(req.headers['user-agent'] ?? '')) opened(); // #460: only a number
      send(from ? 200 : 404, 'text/html; charset=utf-8', invitePage({ from: from || null, device: deviceOf(req.headers['user-agent']), code, url: `${proto}://${host}/i${code ? `/${code}` : ''}` }), {
        Vary: 'User-Agent', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; font-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      });
    }).catch((err) => { log(`invite page: ${err.message}`, 'invite.failed', { err }); if (!res.headersSent) plain(503, 'Try again in a moment.', { 'Retry-After': '5' }); else res.destroy(); });
    return true;
  };
}
