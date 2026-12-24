// The iOS app from the command line (see the iOS section of app/README.md).
//
//   node scripts/ios.mjs build    a Debug build for the connected iPhone, signed with the owner's team
//   node scripts/ios.mjs check-team  fails at once without WOLFRAM_IOS_TEAM (ios:build runs it before cap sync)
//   node scripts/ios.mjs run      installs that build on the connected iPhone and launches it
//   node scripts/ios.mjs sim      a Debug build for the Simulator (no signing), installed and launched
//
// build needs WOLFRAM_IOS_TEAM: the team id of the Apple ID signed in under Xcode > Settings >
// Accounts (a free personal team is enough), so no team id is committed. run picks the one
// connected iPhone, or the device named by WOLFRAM_IOS_DEVICE (a name, identifier or udid from
// `xcrun devicectl list devices`). sim uses WOLFRAM_IOS_SIM (a simulator name), else the first
// available iPhone. Xcode is used from /Applications/Xcode.app when xcode-select points at the
// Command Line Tools, so no sudo is needed.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const project = path.join(appDir, 'ios/App/App.xcodeproj');
const derived = path.join(appDir, 'ios/App/build');
const BUNDLE_ID = JSON.parse(fs.readFileSync(path.join(appDir, 'capacitor.config.json'), 'utf8')).appId;

function fail(message) {
  console.error(`ios: ${message}`);
  process.exit(1);
}

function developerEnv() {
  const env = { ...process.env };
  if (!env.DEVELOPER_DIR) {
    let selected = '';
    try { selected = execFileSync('xcode-select', ['-p'], { encoding: 'utf8' }).trim(); } catch { /* none */ }
    if (!selected.includes('.app/')) env.DEVELOPER_DIR = '/Applications/Xcode.app/Contents/Developer';
  }
  if (env.DEVELOPER_DIR && !fs.existsSync(env.DEVELOPER_DIR)) fail(`Xcode not found at ${env.DEVELOPER_DIR}; install Xcode or set DEVELOPER_DIR`);
  return env;
}

const env = developerEnv();
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', env });

function xcodebuild(sdk, destination, extra = []) {
  const args = ['-project', project, '-scheme', 'App', '-configuration', 'Debug',
    '-sdk', sdk, '-destination', destination, '-derivedDataPath', derived, ...extra, 'build'];
  // stderr streams to the terminal and is tee'd to a log, so the hint can scan it without a buffer limit
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-xcodebuild-')), 'stderr.log');
  const r = spawnSync('/bin/bash', ['-c', 'exec xcodebuild "$@" 2> >(tee "$WOLFRAM_XCODEBUILD_LOG" >&2)', 'xcodebuild', ...args],
    { stdio: 'inherit', env: { ...env, WOLFRAM_XCODEBUILD_LOG: log } });
  if (r.status !== 0) {
    let stderr = '';
    try { stderr = fs.readFileSync(log, 'utf8'); } catch { /* no log */ }
    if (/Unable to find a destination/.test(stderr)) console.error('ios: hint: Developer Mode must be on (Settings > Privacy & Security > Developer Mode) and the iPhone unlocked.');
    process.exit(r.status ?? 1);
  }
  const product = path.join(derived, `Build/Products/Debug-${sdk}/App.app`);
  if (!fs.existsSync(product)) fail(`the build gave no ${product}`);
  return product;
}

function devices() {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-ios-')), 'devices.json');
  execFileSync('xcrun', ['devicectl', 'list', 'devices', '--json-output', out], { stdio: ['ignore', 'ignore', 'inherit'], env });
  const list = JSON.parse(fs.readFileSync(out, 'utf8')).result?.devices ?? [];
  return list.filter((d) => d.hardwareProperties?.platform === 'iOS');
}

function pickDevice() {
  const wanted = process.env.WOLFRAM_IOS_DEVICE;
  const all = devices();
  let found;
  if (wanted) {
    found = all.filter((d) => d.identifier === wanted || d.hardwareProperties?.udid === wanted || d.deviceProperties?.name === wanted);
  } else {
    found = all.filter((d) => d.connectionProperties?.tunnelState === 'connected' || d.connectionProperties?.transportType === 'wired');
    if (!found.length) { // a paired phone can list as tunnelState disconnected and still be buildable
      const paired = all.filter((d) => d.hardwareProperties?.reality === 'physical' && d.connectionProperties?.pairingState === 'paired');
      if (paired.length === 1) found = paired;
    }
  }
  // devicectl takes its own identifier; xcodebuild's -destination wants the hardware udid.
  if (found.length === 1) return { id: found[0].identifier, udid: found[0].hardwareProperties?.udid };
  const names = all.map((d) => `${d.deviceProperties?.name} (${d.identifier}, ${d.connectionProperties?.tunnelState})`).join('\n  ');
  fail(`${found.length ? 'more than one' : 'no'} ${wanted ? 'connected' : 'connected or paired'} iPhone${wanted ? ` matches ${wanted}` : ''}; set WOLFRAM_IOS_DEVICE. Devices:\n  ${names || '(none)'}`);
}

function pickSimulator() {
  const wanted = process.env.WOLFRAM_IOS_SIM;
  const { devices: byRuntime } = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '--json'], { encoding: 'utf8', env }));
  const sims = Object.entries(byRuntime).filter(([rt]) => rt.includes('iOS')).flatMap(([, list]) => list);
  const sim = wanted ? sims.find((s) => s.name === wanted || s.udid === wanted) : sims.find((s) => s.name.startsWith('iPhone'));
  if (!sim) fail(`no available iOS simulator${wanted ? ` named ${wanted}` : ''}; install one with \`xcodebuild -downloadPlatform iOS\``);
  return sim;
}

function teamId() {
  const team = process.env.WOLFRAM_IOS_TEAM;
  if (!team) fail('set WOLFRAM_IOS_TEAM to your team id (Xcode > Settings > Accounts, or the OU of your "Apple Development" certificate)');
  return team;
}

const command = process.argv[2];
if (command === 'check-team') {
  teamId(); // ios:build runs this before cap sync, so a missing team fails at once
} else if (command === 'build') {
  const team = teamId();
  // A free personal team gets a provisioning profile only for registered devices, so build for
  // the connected iPhone (and register it) rather than for any iOS device.
  const device = pickDevice();
  xcodebuild('iphoneos', `id=${device.udid}`, ['-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration',
    `DEVELOPMENT_TEAM=${team}`, 'CODE_SIGN_STYLE=Automatic']);
} else if (command === 'run') {
  const product = path.join(derived, 'Build/Products/Debug-iphoneos/App.app');
  if (!fs.existsSync(product)) fail('no device build yet; run `npm run ios:build` first');
  const { id } = pickDevice();
  run('xcrun', ['devicectl', 'device', 'install', 'app', '--device', id, product]);
  run('xcrun', ['devicectl', 'device', 'process', 'launch', '--terminate-existing', '--device', id, BUNDLE_ID]);
} else if (command === 'sim') {
  const sim = pickSimulator();
  const product = xcodebuild('iphonesimulator', `id=${sim.udid}`);
  if (sim.state !== 'Booted') run('xcrun', ['simctl', 'boot', sim.udid]);
  run('xcrun', ['simctl', 'install', sim.udid, product]);
  run('xcrun', ['simctl', 'launch', '--terminate-running-process', sim.udid, BUNDLE_ID]);
  console.log(`launched on ${sim.name} (${sim.udid}); open -a Simulator to see it`);
} else {
  fail('usage: node scripts/ios.mjs build|run|sim');
}
