# Wolfram Valley for Android and iOS

A Capacitor 8 shell around the game, one project for both platforms (`android/`, `ios/`). The APK
(and the iOS app) carries a copy of the game's browser files (the
live-update bundle: `index.html`, `style.css`, `src/`, `vendor/`, `assets/`, `levels/<name>/` of every level in `src/net/levels.js`,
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

- `appId` `nl.mycreativity.wolframvalley`. It is permanent after the first Play upload.
- `capacitor.config.json`: LiveUpdate `readyTimeout` 30000 (slow phones: `ready()` comes after the module graph and the level load), `autoBlockRolledBackBundles`,
  `autoDeleteBundles`, `autoUpdateStrategy: "none"` (the game drives the updates itself). SystemBars
  is hidden with `insetsHandling: "css"`, which gives full screen with no native code.
- `AndroidManifest.xml`: `sensorLandscape`, plus the `VIBRATE` permission, which
  `navigator.vibrate` needs. The wake lock is `navigator.wakeLock` and needs no permission.
  `allowBackup="false"`: Auto Backup could restore the plugin's preferences without its bundle
  folders.
- Links (#412): `wolframvalley://i/<code>`, and `https://<APP_SERVER>/i/<code>` where the phone can verify the server's
  `/.well-known/assetlinks.json` (`adb shell pm get-app-links nl.mycreativity.wolframvalley` says `verified`; the
  keys are `APP_KEYS` in `server/invite_page.js`, so an APK signed on another laptop needs its key there).
  `@capacitor/app` hands a link to `src/platform/app_links.js`, `@capacitor/share` opens the share sheet
  (`src/platform/share.js`). A shell without them (1.0) runs the same game: sharing copies the link, or uses the
  WebView's own sheet, and a link opens the page. `disableBackButtonHandler`: the back button is `MainActivity`'s.
  Try a link: `adb shell am start -a android.intent.action.VIEW -d wolframvalley://i/<code>`, and on the simulator
  `xcrun simctl openurl booted wolframvalley://i/<code>`.
- `versionCode` (`android/app/build.gradle`) is the shell version that `APP_MIN_SHELL` in
  `server/app_bundle.js` is compared with.
- The server address is `APP_SERVER` in `src/platform/app.js`.

## Test on a phone

1. On the phone, enable USB debugging, connect it, and check that `adb devices` lists it.
2. `npm run apk`, then `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`.
3. The phone must reach `APP_SERVER` (LAN or VPN). The app opens landscape and full screen on
   valley_01. "Play the computer" starts a bot match.
4. Debug builds can be inspected from `chrome://inspect` on the laptop. Without Chrome, run
   `adb forward tcp:9222 localabstract:webview_devtools_remote_$(adb shell pidof nl.mycreativity.wolframvalley)`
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

## iOS (development only)

The same project, `ios/`, made with `@capacitor/ios` 8.6.3 and Swift Package Manager (no
CocoaPods). It uses the same `capacitor.config.json` and the same live-update bundle. There is no
TestFlight and no App Store: the app is installed from Xcode's command-line tools onto the owner's
iPhone.

### Prerequisites

- A Mac with Xcode (App Store). Open it once to accept the licence and install the iOS platform.
  If `xcode-select -p` still points at the Command Line Tools, the scripts use
  `/Applications/Xcode.app` anyway (`DEVELOPER_DIR`), so `sudo xcode-select -s` is not needed.
- Node, then `npm ci` in `app/` (Swift Package Manager reads the live-update plugin from
  `node_modules/`).
- An Apple ID signed in under Xcode > Settings > Accounts. A free personal team is enough, with
  limits: the app must be re-signed (built and installed again) every 7 days, and at most 3 apps
  can be installed this way at a time.
- The team id in `WOLFRAM_IOS_TEAM`, so no team id is committed. Xcode shows it under Settings >
  Accounts > the team; it is also the `OU` of the "Apple Development" certificate:
  `security find-certificate -c "Apple Development" -p | openssl x509 -noout -subject`.
- The iPhone connected by USB (or paired over Wi-Fi in Xcode > Devices and Simulators), trusted,
  with Developer Mode on (Settings > Privacy & Security > Developer Mode, then a restart).

### Scripts

| Script | What it does |
|---|---|
| `npm run ios:sync` | `copy`, then `cap sync ios` (copies `www/` into `ios/App/App/public`). |
| `npm run ios:build` | `ios:sync`, then a Debug build for the connected iPhone with automatic signing (`xcodebuild -allowProvisioningUpdates -allowProvisioningDeviceRegistration`, `DEVELOPMENT_TEAM=$WOLFRAM_IOS_TEAM`). Output: `ios/App/build/Build/Products/Debug-iphoneos/App.app`. |
| `npm run ios:run` | Installs that build on the connected iPhone and launches it (`xcrun devicectl`). |
| `npm run ios:sim` | `ios:sync`, then a Debug build for the iOS Simulator (no signing), installed and launched there. |

Run `npm run ios:sync` before you open `ios/App/App.xcodeproj` in Xcode: `ios/App/App/public/`,
`ios/App/App/capacitor.config.json` and `ios/App/App/config.xml` are generated by it and git-ignored,
so a fresh checkout has none of them.

All of them are in `scripts/ios.mjs`. With more than one iPhone connected, set `WOLFRAM_IOS_DEVICE`
to a name or identifier from `xcrun devicectl list devices`; `WOLFRAM_IOS_SIM` picks a simulator.

`scripts/make-ios-icons.py` (needs Pillow) draws the 1024 px app icon from `assets/icons/icon.svg`
(full bleed and opaque; iOS rounds the corners) and the launch images.

### Fixed settings (iOS)

- `Info.plist`: landscape left and right only (also on iPad), `UIRequiresFullScreen`,
  `UIStatusBarHidden` with `UIViewControllerBasedStatusBarAppearance` off, and
  `NSLocalNetworkUsageDescription`: the first time the app reaches the LAN server, iOS asks for
  Local Network access; tap Allow. No App Transport Security exceptions: the server is https.
- The page is served from `capacitor://localhost` (Android: `https://localhost`). The server's
  `/app/*` answers with `Access-Control-Allow-Origin: *`, so both work.
- `CURRENT_PROJECT_VERSION` (the build number, `ios/App/App.xcodeproj`) is the shell version that
  the plugin's `getVersionCode()` returns and that `APP_MIN_SHELL` in `server/app_bundle.js` is
  compared with, like `versionCode` on Android. Keep the two equal.
- Updates switch in-process on iOS too, outside a match only, as on Android (#304,
  `src/platform/live_update.js`). Before the reload the old page lets go of its WebGL contexts and
  waits a moment, because #120 saw a white page, a rollback and a blocked bundle after an
  in-process switch (wiki `Research-iOS-live-update-reload`). A switch that still rolls back gets
  one more chance: the bundle is unblocked, downloaded again and applied at the next start, with
  "Update ready: close and reopen the app". If it also fails at that start it stays blocked.
- iOS checks for an update only when the app starts and downloads it without asking, whatever the
  size. A redeploy during play does not check; a server on another protocol does, because the old
  version cannot play there.
- An iPhone cannot vibrate from a web page; the settings sheet hides the Haptics switch there.

### Test on the iPhone

1. `export WOLFRAM_IOS_TEAM=<team id>`, then `npm run ios:build` and `npm run ios:run`.
2. The first launch of a free-team build is refused until the developer is trusted: Settings >
   General > VPN & Device Management > the Apple ID > Trust.
3. The iPhone must reach `APP_SERVER` (LAN or VPN). Allow Local Network access when asked. The app
   opens landscape and full screen on valley_01; "Play the computer" starts a bot match.
4. Inspect the page with Safari on the Mac: enable Settings > Apps > Safari > Advanced > Web
   Inspector on the iPhone, then Safari > Develop > the iPhone > the app (Debug builds are
   inspectable).
5. A live update: once a commit that changes `style.css` is deployed (`version.txt` shows it),
   restart the app. It downloads only the manifest and `style.css` and reloads into the new bundle
   by itself. The full check of the switch (several modules, a broken bundle, a match) is in the
   wiki page `Research-iOS-live-update-reload`.

#### Troubleshooting

- `codesign` asks for the `login` keychain password and your Mac password is refused: test it with
  `security unlock-keychain ~/Library/Keychains/login.keychain-db`. On managed Macs the keychain
  often still has an older password. Enter that one, then choose Always Allow.
- A free team gets one development certificate. It cannot be revoked in Xcode, so a second Mac
  (or a lost private key) cannot sign until the first certificate is gone; use the Mac that made it.
- `Unable to find a destination`: Developer Mode must be on (Settings > Privacy & Security >
  Developer Mode) and the phone unlocked; the script prints this hint too.
- With no `WOLFRAM_IOS_DEVICE`, the script takes the one paired physical iPhone even when
  `devicectl` shows its tunnel as disconnected. `WOLFRAM_IOS_DEVICE` also matches the hardware udid.
- The home indicator is hidden by `SystemBars` `hidden: true` in `capacitor.config.json` (Capacitor's own
  override, which cannot be subclassed); `GameViewController.swift` (the root of `SceneDelegate`) defers the screen-edge gestures,
  so the first swipe from an edge only reveals the indicator.

In the Simulator (`npm run ios:sim`), the console of the page shows with
`xcrun simctl launch --console-pty booted nl.mycreativity.wolframvalley`, and
`xcrun simctl io booted screenshot shot.png` takes a screenshot.

