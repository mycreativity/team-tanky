# 12 App identity

**Model:** Sonnet 5.5. Small and well specified, but the icons must be rendered without a build tool and checked on two phone platforms.

**Story:** As a player, I want the game to have its own icon and name on my home screen and in my browser tab, so that it opens like an app.

**Read first:** `docs/polish/README.md`, `art/BRAND.md` and the SVG files in `art/brand/` (from task 10), `index.html`, `server/static.js` (which files are served, and its tests).

## Today

`index.html` has the title "team-tanky", a theme colour and the meta tags for running from the home screen, but no icon and no manifest.

## Scope

1. **Icons** from the brand's mark, in `assets/icons/`: an SVG favicon, a 32 px PNG fallback, a 180 px `apple-touch-icon` with an opaque background, and 192 px and 512 px PNGs, one of them maskable with the mark inside the safe zone. Add a small script in `tools/` that renders them from the SVG, so they can be rebuilt: with headless Chrome over the DevTools protocol, as `tools/screenshot.mjs` does, and no new packages.
2. **Web app manifest** `assets/manifest.webmanifest`: the name and short name from the brand, `display: fullscreen`, `orientation: landscape`, the theme and background colours from the brand's tokens, the icons, and a start URL of `/`.
3. **`index.html`:** the title and `apple-mobile-web-app-title` from the brand, links to the icons and the manifest, the theme colour, and a short description.
4. **Server:** make sure the manifest is served with the right content type. Extend `server/static.js` and its tests if needed.

## Acceptance criteria

- [ ] The browser tab shows the icon and the game's name.
- [ ] "Add to Home Screen" on an iPhone and "Install app" on Android give the right icon and name, and the game opens in landscape without browser bars.
- [ ] The maskable icon is not cropped inside a circle mask.
- [ ] The icon script rebuilds identical files.
- [ ] `npm test` passes, including a test that the manifest and an icon are served.

**Depends on:** 10 (the owner's choice).
