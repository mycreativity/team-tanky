# Team Tanky for Android

A Capacitor 8 shell around the game. The APK carries a copy of the game's browser files (the
live-update bundle: `index.html`, `style.css`, `src/`, `vendor/`, `assets/`, `levels/island_03/`,
see `server/app_bundle.js`). After that, it updates them from the server with
`@capawesome/capacitor-live-update` in manifest mode. Only changed files are downloaded. The game
checks once at start, after the level has loaded. If that check finishes outside a match (start
screen or lobby), the app reloads into the new bundle at once. Otherwise the bundle is set as the
next one and applies at the next app start. When the server restarts (a redeploy) or changes
protocol, the game checks again and reloads; the match is gone by then anyway. A bundle that does
not call `ready()` within 30 s is rolled back to the built-in copy and blocked
(`src/platform/live_update.js`).

Nothing here is part of the game or the server. The root `npm test` and the Docker image leave
`app/` alone, and the root `package.json` gets no dependency from it.

## Prerequisites

- Node (as for the game), then `npm ci` in `app/`.
- JDK 21: `export JAVA_HOME=$(/usr/libexec/java_home -v 21)`.
- The Android SDK. On a Mac: `brew install --cask android-commandlinetools`, then
  `sdkmanager "platform-tools" "platforms;android-36" "build-tools;37.0.0"`. Gradle fetches the rest.
  Point Gradle at the SDK in `app/android/local.properties` (git-ignored):
  `sdk.dir=/opt/homebrew/share/android-commandlinetools`.
- Only to regenerate the icons: Python 3 with Pillow (`pip install pillow`).

## Scripts (run in `app/`, or `npm --prefix app run <script>` from the root)

| Script | What it does |
|---|---|
| `npm run copy` | Empties `www/`, copies the bundle into it and writes `capawesome-live-update-manifest.json` byte for byte as the server builds it. Prints the file count, size and `bundleId`. |
| `npm run sync` | `copy`, then `cap sync android` (copies `www/` into the Android project). |
| `npm run apk` | `sync`, then a debug APK: `android/app/build/outputs/apk/debug/app-debug.apk`. |

The game hashes its own manifest file to learn which bundle it runs. If the file in `www/` is not
the server's text exactly, the app downloads its own bundle again on every start. So always
build through `copy`, never by copying files by hand.

`scripts/make-icons.py` (needs Pillow) builds the launcher icons and splash screens from
`assets/icons/`. Run it again when those icons change.

## Fixed settings

- `appId` `nl.mycreativity.teamtanky`. It is permanent after the first Play upload.
- `capacitor.config.json`: LiveUpdate `readyTimeout` 30000 (slow phones: `ready()` comes after the module graph and the level load), `autoBlockRolledBackBundles`,
  `autoDeleteBundles`, `autoUpdateStrategy: "none"` (the game drives the updates itself). SystemBars
  is hidden with `insetsHandling: "css"`, which gives full screen with no native code.
- `AndroidManifest.xml`: `sensorLandscape`, plus the `VIBRATE` permission, which
  `navigator.vibrate` needs. The wake lock is `navigator.wakeLock` and needs no permission.
  `allowBackup="false"`: Auto Backup could restore the plugin's preferences without its bundle
  folders.
- `versionCode` (`android/app/build.gradle`) is the shell version that `APP_MIN_SHELL` in
  `server/app_bundle.js` is compared with.
- The server address is `APP_SERVER` in `src/platform/app.js`.

## Test on a phone

1. On the phone, enable USB debugging, connect it, and check that `adb devices` lists it.
2. `npm run apk`, then `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`.
3. The phone must reach `APP_SERVER` (LAN or VPN). The app opens landscape and full screen on
   island_03. "Play the computer" starts a bot match.
4. Debug builds can be inspected from `chrome://inspect` on the laptop. Without Chrome, run
   `adb forward tcp:9222 localabstract:webview_devtools_remote_$(adb shell pidof nl.mycreativity.teamtanky)`
   and use the DevTools protocol on `http://127.0.0.1:9222/json`.

### Test a live update against the laptop

Do this in a scratch copy of the repository, never in a commit:

1. Set `APP_SERVER` in `src/platform/app.js` to `http://<laptop LAN IP>:<port>`. On the
   emulator, use `http://10.0.2.2:<port>`.
2. Add `"android": {"allowMixedContent": true}` to `capacitor.config.json`. The page is
   `https://localhost`, and the WebView blocks an `http` fetch from it without this setting.
   Debug builds already allow cleartext traffic (`android/app/src/debug/AndroidManifest.xml`).
3. Run `npm run apk` and install the APK. Then start the server from the copy:
   `PORT=<port> node server/main.js`.
4. Change a colour in `style.css` and restart the server (it builds the manifest once per
   process). Then restart the app. It downloads only the manifest and `style.css`, and reloads
   with the new colour.
5. Put a syntax error in `src/main.js` and restart the server and the app. The app downloads the
   new bundle and reloads into it. After 30 s it rolls back to the built-in bundle (`LiveUpdate:
   App is not ready. Rolling back` in `adb logcat`) and never downloads that bundle again.

In such a build the WebSocket (`wss://` to an `http` host) cannot connect. That is expected, and
the update path does not need it.
