// Entry point: loads a level folder (levels/<name>/, built by tools/blender) and shows it with
// a camera you can pan (drag) and zoom (pinch or wheel).
//
// Without ?sandbox the page is the online duel (net/online_game.js): the game server (server/main.js,
// WebSocket /ws on the page's own host) runs the match, and this page draws its snapshots and sends
// the orders. The player journey (src/journey, #266) imports it for a battle and lends it `wolframHost`;
// since #283 there is no start screen of its own: index.html opens it directly only for the tool
// pages below and for ?journey=0, a page that watches the island (?bot=now: a seat against the
// computer). The camera starts at the player's own base; there is no side switch.
//
// Zoom limits (render/quality.js ZOOM_LIMITS, owner decision): on a phone (the same test as for
// the preset, quality.js isPhone) the view is 30 m wide at the closest and 350 m at the widest
// on anything else 40 m to the whole level; on a level with a "field" 50 to 200 m everywhere (#229). They follow the device, not the preset, and
// ?view=overview on a phone starts at the 350 m limit.
//
// URL options:
//   ?sandbox                a whole duel runs in this page (mode 'duel', no server; milestone 1's
//                           single-device mode, later a test tool): both sides' tanks at their
//                           bases, and you order either side. Tap your tank to select it (again:
//                           deselect; a double-tap selects every tank of its kind on screen), tap
//                           the ground to send the selected tanks there, tap an enemy to attack it
//                           (an amber ring on it; a refused order the red ring); a tap on your HQ or
//                           HQ extension opens its menu (story 15), the West / East switch (bottom left)
//                           picks the side you order (and whose view the HUD shows) and moves the
//                           camera to it (behind its start on a level with "camera": "behind"). Without ?view the camera starts on the west side's
//                           tanks. The match steps on a fixed-step clock (sim/drive.js
//                           createClock) in the render loop, every frame drawn, as long as
//                           matchBusy says stepping changes something: in a duel the whole match
//                           until its result (its clock runs). After the result the page draws
//                           on demand again once the last smoke has gone; the frozen shells are
//                           not drawn. The tanks leave permanent tracks (render/wear_map.js, at
//                           the `tracks` quality layer's resolution) and throw spray while they
//                           drive (render/spray_view.js); combat is drawn by
//                           render/combat_view.js (shells, flashes, explosions, smoke,
//                           craters and scorch into the wear map; a destroyed unit leaves no wreck, #294). The match HUD (ui/match_hud.js) shows the clock,
//                           the side row and the end screen, whose [Rematch] starts a fresh
//                           duel (new navigation grid, tracks and craters cleared); health bars
//                           (ui/health_bars.js) float over damaged tanks.
//   /admin (or ?admin)      the balance page (src/admin) in place of the game: edit RULES values, then
//                           [Test starten] opens ?sandbox&vsbot&level=<name> (random side for the page, the computer the other)
//                           with them and a "Testwaarden actief" banner; offline only
//   ?level=<name>           which level folder; on failure the error is shown. Without it the
//                           online page opens on the device's choice or DEFAULT_LEVEL (net/levels.js pageLevel), the sandbox on DEFAULT_LEVEL;
//                           online the match's level wins (the page moves there: online_game.js)
//   ?view=overview          start fully zoomed out
//   ?view=<x>,<z>,<width>   start at that focus and view width, in metres; without ?view the
//                           level's opening view (level.json "view"), else the bay base
//   ?debug                  open the debug panel at load (draw calls, triangles, pixel ratio, presets, quality layers;
//                           with ?sandbox also wolfram.sandbox.place / order / attack / fight / skip / setMoney / buy / hurt / state,
//                           test hooks that drive the duel;
//                           the menu sheet's Developer row opens and closes it at any time, without ?debug;
//                           ?debug also shows the frame-rate readout);
//                           also puts window.wolfram = {renderer, scene, camera, level, terrain, decals, props,
//                           detail, stage, rig, water, effects, render, quality, preset, resolution, ...} for the
//                           console; wolfram.feedFrames(ms, n) feeds n frame times to the adaptive resolution
//                           (a test hook: the same path as real frames)
//                           and wolfram.audio the sound: wolfram.audio.voices (one-shots playing) and
//                           wolfram.audio.play(name, {x, z}) to play any sound of the manifest
//                           (shot_light, shot_heavy, hit_armour, hit_wreck, miss_land, miss_water, destroyed)
//                           wolfram.hints (first-match hints: event('select' | 'move' | 'attack' | 'refused' | 'selectMany'),
//                           reset()) and wolfram.howToPlay.open() reach hint and card states for screenshots;
//                           wolfram.awareness.inject(kind, x, z, seconds?) puts an edge-marker source ('hit', 'lost',
//                           'selected') at a world point, wolfram.awareness.glideTo(x, z) glides the camera
//                           wolfram.moments.state the match moments' {line, name, seq, target} (ui/moments.js)
//   ?sandbox&dragonfly      the sandbox from the Dragonfly trial scene (issue #265, sim/air_trial.js): Airbases, a
//                           Dragonfly on its pad and an enemy base; any ?sandbox sells the trial kinds, online never
//   ?camera=behind          with ?debug: the level as if its level.json said "camera": "behind" (#226), and
//   ?field=<minX>,<maxX>,<minZ>,<maxZ>   its "field": a view from behind the own start on any level
//   ?kit                    the interface kit in place of the game (src/ui/kit.js): every component of style.css in every
//                           state over a light and a dark still of the island, for review and regressions
//   ?sounds (or /admin#sounds) the admin app's Sounds section (admin/sounds_section.js): every sound we have, to listen to
//   ?grid                   debug overlay: the 2 m squares of the driving grid draped on the ground
//                           and a red tint on everything a tank cannot enter (water, steep slopes,
//                           rock, trees); also a toggle in the ?debug panel. Never part of the look.
//   ?preset=low|medium|high quality preset (render/quality.js PRESETS): every layer at once. Remembered on
//                           this device (localStorage, when the browser allows it), so later visits
//                           without ?preset use it too; the preset buttons in the debug panel and the sheet's Quality row do the same.
//                           Without a URL or remembered choice a phone (coarse pointer and a screen whose
//                           shorter side is at most 600 CSS px, quality.js isPhone) starts at medium,
//                           anything else at high. ?preset=auto forgets the remembered choice.
//   ?q=<layer>:<level>,...  quality layers over the preset, e.g. ?q=textures:low,detail:low,shadows:low,
//                           water:low,effects:off,resolution:medium (pixel ratio at most 1 / 1.5 / 2),
//                           geometry:screen (the phone presets: 512 m prop sectors, only the decals in view,
//                           the trees' mid models and coarser contact blobs where they are small on screen;
//                           geometry:full is the laptop's); they win over the preset for their layer; also
//                           buttons in the debug panel
//   ?tanklod=screen         the tanks switch to their far models by size on screen (props_layout.js tankLodDistanceFor,
//                           #117); off by default (the far kit shows less), the switch stays at 300 m
//   ?prewarm=off            no shader prewarm at load (render/prewarm.js, #117), for measuring what it costs
//   ?frames=full|<n>        the frame cap (render/frame_cap.js, #117): by default, while the game draws continuously on a
//                           screen faster than 60 Hz, only every n-th display frame is drawn (120 Hz: 60 fps; 90 Hz: all);
//                           full draws every display frame, a whole number 1-8 forces that divisor (a test hook)
//
// Readout at the top right, hidden unless ?debug or the sheet's "Show frame rate" is on: the frame
// rate, frame time, pixel ratio and preset, for example "58 fps 17.2 ms · 1.5x · medium". The frame rate is measured only while the game draws
// continuously (a finger or mouse button down, the wheel, the debug panel open); idle, it keeps
// the last measured value, or shows a dash before the first.
//
// Both count drawn frames only: with the frame cap (?frames=) a skipped display frame is no frame.
//
// Adaptive resolution (render/adaptive_resolution.js): from the same continuous frames, the
// pixel ratio drops in steps from the preset's cap (`resolution` layer, and never above the
// screen's own ratio) to 1 when 30 fps is missed, and rises again when there is headroom.

import * as THREE from 'three';
import { loadLevel } from './level/load_level.js';
import { progress, expectSizes } from './level/loading.js';
import { createLoadingScreen } from './ui/loading_screen.js';
import { raycastLevel, sampleHeight } from './world/level.js';
import { WATER_LEVEL } from './world/navgrid.js';
import { createStage } from './render/stage.js';
import { createCameraRig } from './render/camera_rig.js';
import { createCameraGround, propShapes } from './render/camera_ground.js';
import { viewAxes, viewYaw, sideNames } from './render/view_yaw.js';
import { FIELD_OVERHANG } from './render/camera_math.js';
import { projectInto, projectToScreen } from './render/screen_point.js';
import { createTerrainView } from './render/terrain_view.js';
import { createFogView } from './render/fog_view.js';
import { samplerCounts } from './render/sampler_count.js';
import { createUnitFade } from './render/unit_fade.js';
import { eventVisibleTo, maskEvent, seesTank, shellVisibleTo, tanksById, visibleTo } from './sim/vision.js';
import { dronesShown, orderDrone, readyOf, waitingOf } from './sim/uav.js';
import { maySeePlace, orderLaunch } from './sim/bomber.js';
import { flightsShown, orderAirstrike, strikeFill, stripLive } from './sim/airstrike.js';
import { emptyOf, orderLoad } from './sim/loading.js';
import { createFogMemory } from './sim/fog_memory.js';
import { networkOf } from './sim/power.js';
import { createDecalsView } from './render/decals_view.js';
import { createPropsView, loadKitModels } from './render/props_view.js';
import { LOD_DISTANCE, MID_EARLY, screenDistanceFor, farDistanceFor, kitModelNames, tankLodDistanceFor, lod3DistancesFor, lodLevelsAt } from './render/props_layout.js';
import { atlasFilesFor, impostorDistanceFor } from './render/impostor_layout.js';
import { createDetailView } from './render/detail_view.js';
import { createWaterView, ANIM_FPS } from './render/water_view.js';
import { loadGroundTextures, loadDecalAtlas, loadGroundTexturesAstc, loadDecalAtlasAstc, makeGroundFarTexture, loadBlastFilm, makeBlastFilmTexture, astcSupported, textureBytes, verifyUpload, makeGroundTexture, makeAtlasTexture } from './render/textures.js';
import { createGestures } from './input/gestures.js';
import {
  formatQuality, createFpsMeter, createAutoDowngrade, lighterTextures, PIXEL_RATIO_CAP, PRESETS, zoomLimits, PIXEL_RATIO_START,
} from './render/quality.js';
import { pageQuality, storePreset, storeAutoTextures, AUTO_TEXTURES_KEY } from './render/preset_choice.js';
import { createResolutionController } from './render/adaptive_resolution.js';
import { createFarTries, loadGroundFar, wantsGroundFar } from './render/ground_far.js';
import { createFrameCap, divisorFor, parseFramesParam } from './render/frame_cap.js';
import { createSpeedSession } from './perf/battle_speed.js';
import { createCardProbe } from './perf/card_probe.js';
import { WEBKIT } from './render/gpu_update.js';
import { createDeviceReader, pageVersion } from './perf/page_facts.js';
import { msaaSamples } from './render/effects_maps.js';
import { TEXTURE_SIZES, ATLAS_SIZES } from './render/textures.js';
import { createDebugPanel } from './ui/debug_panel.js';
import { getSetting, setSetting, onSettingChange } from './ui/settings.js';
import { createSettingsSheet, developerVisible } from './ui/settings_sheet.js';
import { createAndroidGuide } from './ui/android_guide.js';
import { isApp } from './platform/app.js';
import { shouldShowAndroidGuide, isAndroidBrowser, rememberBrowserChoice } from './platform/android_guide.js';
import { createLeaveRow } from './ui/leave_match.js';
import { createLostConnection } from './ui/lost_connection.js';
import { warmSteel } from './ui/steel.js';
import { createBattleBack } from './ui/battle_back.js';
import { pageHistory } from './platform/page_history.js';
import { createEffects } from './render/effects.js';
import { prewarmPrograms } from './render/prewarm.js';
import { buildNavGrid, regionAt } from './world/navgrid.js';
import { baseOf, createMatch, orderMove, orderAttack, orderBuy, matchBusy, stepMatch, drainEvents, groupSlots } from './sim/match.js';
import { createClock, createTank, SIM_DT, gradeAt } from './sim/drive.js';
import { loadKitModel, modelProfile } from './render/props_view.js';
import { DIGITS_NAME, EMBLEMS_NAME, LOD3, UNITS, BUILDINGS } from './render/model_files.js';
import { createTankView, tankModelNames, tankMaskNames, maskFiles, DIGITS_FILE, EMBLEMS_FILE, loadTankMasks, loadTankDigits, loadTankEmblems } from './render/tank_view.js';
import { createBaseView, baseModelNames, baseMaskNames } from './render/base_view.js';
import { createWearMap } from './render/wear_map.js';
import { WEAR_CELL } from './render/wear_stamp.js';
import { createSprayView } from './render/spray_view.js';
import { createSelection, partDisc, ringOf } from './input/selection.js';
import { createHud } from './ui/hud.js';
import { colourOf } from './ui/sides.js';
import { installHelp } from './ui/help.js';
import { createMatchHud, hqLeftInto } from './ui/match_hud.js';
import { createEmoteBar } from './ui/emote_bar.js';
import { PRODUCERS, createBuyPanel } from './ui/buy_panel.js';
import { createOptionsBar, withPower } from './ui/options_bar.js';
import { createStrikeButtons } from './ui/strike_buttons.js';
import { createKestrel } from './ui/kestrel.js';
import { createCondor } from './ui/condor.js';
import { createVulture } from './ui/vulture.js';
import { createLaunchDock } from './ui/launch_dock.js';
import { createCondorMarks } from './render/condor_marks.js';
import { createStrikeMarks } from './render/strike_marks.js';
import { createContactMarks } from './render/contact_marks.js';
import { createOwl, TARGET } from './ui/owl.js';
import { orderContact } from './sim/radar.js';
import { launcherBusy } from './sim/atgm.js';
import { createBuildMode } from './ui/build_mode.js';
import { createPowerHud } from './ui/mule_hud.js';
import { createOpening, createPowerSampler } from './ui/mule_ui.js';
import { orderDeploy } from './sim/artillery.js';
import { createHealthBars, unitBarInto, hiddenTag, BAR_MAX, BAR_ABOVE } from './ui/health_bars.js';
import { createUnitSymbols } from './ui/unit_symbols.js';
import { createSymbolView } from './render/symbol_view.js';
import { keepStepping, stillAt } from './sim/stepping.js';
import { moneyFactor } from './sim/final_phase.js';
import { scoreOf } from './sim/result.js';
import { aftermathBusy, shownTime, stepAftermath, told } from './sim/aftermath.js';
import { fallAfter } from './ui/battle_end.js';
import { doorWanted } from './sim/doors.js';
import { finishedOf, isExtension, isBuildingId } from './sim/structures.js';
import { createStructureView } from './render/structure_view.js';
import { createSandboxBuild } from './ui/sandbox_build.js';
import { createAirView } from './render/air_view.js';
import { AIRSTRIKE_MASK, AIRSTRIKE_MODELS, createAirstrikeView } from './render/airstrike_view.js';
import { DRONE_MODELS, createDroneView } from './render/drone_view.js';
import { fuelShare, isAir, orderBuyAir, orderHome } from './sim/air.js';
import { setupTrial } from './sim/air_trial.js';
import { createCombatView } from './render/combat_view.js';
import { BUSY, EMBERS, emberSpots, frameWait } from './render/result_view.js';
import { createGlide, createResultCamera } from './render/result_camera.js';
import { SHAKE, createShake, felt, glidePoint, glideReach, glideSeconds, glideWidth, GLIDE, bombShake } from './render/hq_climax.js';
import { beamsInto } from './render/beam_look.js';
import { createAudio } from './audio/engine.js';
import { createCues, FADE_S } from './audio/cues.js';
import { createVoice } from './audio/voice.js';
import { showStop } from './ui/messages.js';
import { createHintsView } from './ui/hints_view.js';
import { createBattleLog } from './ui/battle_log.js';
import { createAwareness, pointInView } from './ui/awareness.js';
import { createEdgeMarkers } from './ui/edge_markers.js';
import { createSmallMap } from './ui/small_map.js';
import { createHowToPlay, makeHintRows } from './ui/how_to_play.js';
import { enemyInView, groundEvent, tooCloseText } from './ui/hints.js';
import { ownHqHit, ownBuildingHit, workshopNews, ownAttacks, leadIn } from './ui/moments.js';
import { uphillFactor } from './sim/navpath.js';
import { RULES } from './sim/rules.js';
import { hitChance } from './sim/combat.js';
import { createHaptics } from './ui/haptics.js';
import { createSoundscape } from './audio/soundscape.js';
import { createOnline } from './net/online_game.js';
import { pageLevel, DEFAULT_LEVEL } from './net/levels.js';
import { defaultStorage } from './net/client.js';
import { startLiveUpdates } from './platform/live_update.js';
import { showUpdateNotice } from './platform/update_notice.js';
import { applyStored, snapshot } from './admin/overrides.js';

const RAY_MAX = 20000; // metres
const WHEEL_HOLD_MS = 250; // a wheel turn keeps the game drawing continuously this long
const HUD_INTERVAL_MS = 250; // the on-screen readout is updated at most this often
const AUTO_WARMUP_MS = 2000; // more after the adaptive warm-up before the automatic downgrade samples
const ADAPT_WARMUP_MS = 1000; // no adaptive-resolution samples this long after the first frame (shader compiles)
const HIT_RADIUS_PX = 28; // a tap this close to a tank's projected centre hits it
const DOUBLE_TAP_MS = 350;
const SANDBOX_VIEW_WIDTH = 130; // metres; the sandbox starts on the west side's tanks at this width

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view');
const { phone, preset, quality, autoPinned, autoTextures } = globalThis.wolframHost?.page ?? pageQuality(params); // render/preset_choice.js
// The player journey (#267, src/journey/host.js) runs the battle in its own page: set before this module is imported, it lends the
// renderer, the sound, the socket and the loading bar, starts the battle itself and parks it between two battles. null: the game of always.
const host = globalThis.wolframHost ?? null;

document.addEventListener('gesturestart', (e) => e.preventDefault()); // no Safari page zoom

let botMod = null; // sim/bot.js, loaded for ?vsbot only
const loading = host?.loading ?? createLoadingScreen(progress); // #loading is in index.html: it shows from the first moment

// Android browsers: the install guide (#119) opens at once, before any loading step (it sits over the loading
// screen and takes every tap), until [Play in the browser] is pressed (kept on the device). The settings sheet
// gets a row that opens it again (in main). Never inside the app, in the sandbox or on the kit page.
let androidGuide = null;
if (!host && !params.has('sandbox') && !params.has('kit') && !isApp() && isAndroidBrowser(navigator.userAgent)) {
  const store = (() => { try { return localStorage; } catch { return undefined; } })();
  androidGuide = createAndroidGuide({ onBrowser: () => rememberBrowserChoice(store) });
  if (shouldShowAndroidGuide({ userAgent: navigator.userAgent, isApp: false, storage: store })) androidGuide.open();
}

if (!host) main().catch((err) => {
  if (!loading.fail(err.message || String(err))) showMessage(err.message || String(err));
  document.documentElement.dataset.state = 'error'; // tools/screenshot.sh waits for a state
});

export { main as startBattle }; // for the host; resolves {enter, park}
async function main() {
  if (params.has('kit')) { // the interface kit in place of the game (src/ui/kit.js): every component in every state
    const { openKitPage } = await import('./ui/kit.js');
    loading.finish();
    await openKitPage();
    document.documentElement.dataset.state = 'ready'; // tools/screenshot.sh waits for a state
    return;
  }
  if (params.has('admin') || params.has('sounds') || /^\/admin\/?$/.test(location.pathname)) { // the balance page in place of the game (src/admin): nothing else loads
    const { openAdminPage } = await import('./admin/admin_page.js');
    loading.finish();
    openAdminPage({ storage: defaultStorage(), section: params.has('sounds') ? 'sounds' : null }); // the pages: #overview, #rules, ... (#462)
    return;
  }
  // The whole level is loaded and checked before anything is drawn: never half a world.
  // The painted ground and the decal atlas load alongside (textures:high or medium); if they cannot
  // be loaded the ground falls back to flat colours, with a console note.
  const painted = quality.textures !== 'low';
  const levelName = host?.level ?? pageLevel(params, defaultStorage(), DEFAULT_LEVEL); // a battle of the journey: the one the server chose (#500)
  // The size lists are fetched alongside the first files, not before them (no extra round trip): the
  // progress model takes sizes registered late (the total grows, the bar waits), and the lists
  // are awaited before the models are chosen.
  // compression:astc (#135): the ground and atlas as ASTC where the GPU has it (only at the medium size;
  // textures:high keeps the JPG/PNG); anything else, or a failed load, takes the JPG/PNG. astcSupported is a
  // first guess on a canvas of its own (the renderer comes later): the renderer's own check and a test upload
  // decide once the stage exists (below, verifyUpload).
  const astc = painted && quality.compression === 'astc' && quality.textures !== 'high' && astcSupported();
  const sizesKnown = expectSizes(levelName, { textures: painted, compressed: astc }); // never rejects
  const art = painted ? loadArt(quality.textures, astc) : Promise.resolve({ ground: null, atlas: null, line: 'flat colours' });
  const level = await loadLevel(levelName);
  if (params.has('debug')) { // ?camera=behind and ?field: see the header
    if (params.get('camera') === 'behind') level.camera = 'behind';
    const f = (params.get('field') ?? '').split(',').map(Number);
    if (f.length === 4 && f.every(Number.isFinite) && f[0] < f[1] && f[2] < f[3]) level.field = { minX: f[0], maxX: f[1], minZ: f[2], maxZ: f[3] };
  }
  // The app (platform/live_update.js): the island loaded, so this bundle works: ready() now
  // (well inside the plugin's 30 s readyTimeout, not after the models), then the check for a new
  // bundle. It runs alongside the loading; the online game may not exist yet, hence `online`.
  // Outside the app it does nothing.
  let online = null, playHeld = false;
  if (!host) startLiveUpdates({
    getLobbyState: () => online?.lobbyState ?? null,
    notice: (text) => showUpdateNotice(document, text),
    closeSocket: () => online?.closeSocket(),
    holdPlay: () => { playHeld = true; online?.holdPlay(); },
  }).catch((err) => console.warn('live update:', err));
  await sizesKnown;
  // a missing model warns and leaves its props out; the trees' mid models only with geometry:screen
  const kitOpts = { mid: quality.geometry === 'screen' };
  progress.only('models', [
    ...[...kitModelNames(level, kitOpts), ...tankModelNames(), ...AIRSTRIKE_MODELS, ...baseModelNames()].map((n) => `assets/models/${n}.glb`),
    ...maskFiles([...tankMaskNames(), AIRSTRIKE_MASK, ...baseMaskNames()]), DIGITS_FILE, EMBLEMS_FILE, // the paint masks, the digit atlas and the emblem atlas load with the models (below)
    ...(quality.trees === 'impostors' ? atlasFilesFor(level).map((f) => `assets/models/${f}`) : []), // the far trees' atlases (createPropsView)
  ]);
  const models = loadKitModels(level, kitOpts);
  let { ground, atlas, line: textureLine } = await art;
  await loading.step('Preparing the ground');
  const bounds = { minX: level.minX, minZ: level.minZ, maxX: level.minX + level.width, maxZ: level.minZ + level.depth };

  // With effects:on the MSAA of the effects target follows the ratio (effects.js resize), so the
  // controller skips a step that would only turn it on; with effects off the canvas MSAA is fixed.
  const resolution = createResolutionController({
    devicePixelRatio: window.devicePixelRatio || 1, cap: PIXEL_RATIO_CAP[quality.resolution], start: PIXEL_RATIO_START[preset.name],
    samplesAt: quality.effects === 'on' ? msaaSamples : undefined,
    mayRaise: (ratio) => terrain.farSwitch.keepsAt(ratio / resolution.ratio), // never back to the slower ground by a raise alone (#213)
  });
  const stage = createStage(canvas, {
    renderer: host?.renderer,
    sun: level.sun, shadows: quality.shadows, shadowLevel: level, shadowMap: quality.shadowMap, shadowTaps: quality.shadowTaps, groundShadow: quality.groundShadow, maxPixelRatio: resolution.max, antialias: quality.effects !== 'on',
  });
  stage.renderer.setPixelRatio(resolution.ratio); // where the preset starts (#444); the stage sized its shadow map by the cap
  // The compressed textures (#135) count only once this renderer took them: its own context has ASTC and a
  // test upload leaves no GL error. Otherwise (a context without the extension, a driver that refuses it,
  // out of memory) the JPG/PNG load now, before anything is made from the art, so the wear map, the ground,
  // the decals and a restored context all use them.
  if (ground?.compressed) {
    const test = [makeGroundTexture(ground), ...(atlas?.compressed ? [makeAtlasTexture(atlas)] : [])];
    const failed = params.has('debug') && params.get('astc') === 'fail' ? 'forced by ?astc=fail' : verifyUpload(stage.renderer, test);
    for (const t of test) t.dispose();
    if (failed) {
      console.warn(`Compressed textures not usable (${failed}), the JPG/PNG are used`);
      progress.settle('ground'); // the compressed files are done; the JPG/PNG count as they start
      ({ ground, atlas, line: textureLine } = await loadArt(quality.textures, false));
      textureLine += ` (ASTC refused: ${failed})`;
    }
  }
  console.info(`textures: ${textureLine}`); // which path loaded (#135); also the debug panel's "ground" line
  // The wear map (permanent tracks and scorch, read by the ground and the decals) at the
  // `tracks` layer's resolution, for the sandbox and the online match alike.
  const sandbox = params.has('sandbox');
  // ?admin's balance values: the offline match only (online play and the server never read them).
  // Constants derived from RULES at module load would not see them: match.js START_GAP and
  // SPAWN_CLEAR, audio/board.js SHELL_SPEED and audio/mix.js CRATER_* now read RULES at use.
  if (params.has('vsbot')) {
    botMod = await import('./sim/bot.js'); // only the test match needs the computer (hand-written rules since #298: no model to fetch)
  }
  const overridden = sandbox ? applyStored(defaultStorage(), RULES, snapshot(RULES)) : 0;
  const wear = createWearMap(level, { renderer: stage.renderer, cell: WEAR_CELL[quality.tracks], atlas });
  const terrain = createTerrainView(level, stage.renderer, quality, ground, { wear, far: wantsGroundFar(quality), groundShadow: stage.groundShadow });
  // The far bake (#213, render/ground_far.js) loads after the first frame, so a slow or stalled download never holds up
  // the start; until it is there (or for good, with a console note) the ground shader draws every zoom.
  let farWhy = 'not loaded yet', farSide = null, farSerial = 0; // farSide: the side whose bake is loaded or on its way
  const farTries = createFarTries();
  /**
   * The far bake of the view's side: a level with a turned camera has one bake per yaw (#221, groundFarFile), the page loads
   * only its own. Called after the first frame (the seat is not known online: side 0's view, which an onlooker keeps), and
   * again by turnView when the seat turns the view (farWanted: not before the seat is known); the old bake draws until the new one is there.
   */
  /**
   * A level with one bake per side (a turned camera) loads none for the start screen, and online waits until a match is
   * up, so the seat (or the onlooker's side 0) is known: a page never downloads both sides' bakes. Other levels: always.
   */
  const farWanted = () => sandbox || !level.camera || !play || play.lobbyState === 'playing' || play.lobbyState === 'ended';
  async function loadFar() {
    if (!terrain.farMaterial) return;
    const side = level.camera && rig.yaw === viewYaw(level, 1) && rig.yaw !== viewYaw(level, 0) ? 1 : 0;
    if (side === farSide) return;
    farSide = side;
    const mine = ++farSerial;
    let asked = false;
    try {
      if (!stage.renderer.extensions.has('WEBGL_compressed_texture_astc')) throw new Error('this GPU has no ASTC');
      asked = true;
      const far = await loadGroundFar(levelName, { side, level, maxTexture: stage.renderer.capabilities.maxTextureSize });
      if (!far) throw new Error(`${levelName} has none`);
      const gl = stage.renderer.getContext();
      for (;;) { // a context lost now or during the upload: again once three.js has set itself up anew
        if (gl.isContextLost()) await new Promise((r) => canvas.addEventListener('webglcontextrestored', r, { once: true }));
        if (mine !== farSerial) return; // the view turned again meanwhile: that bake is the one wanted
        const texture = makeGroundFarTexture(far, !!level.field), t0 = performance.now();
        const failed = params.has('debug') && params.get('astc') === 'fail' ? 'forced by ?astc=fail' : verifyUpload(stage.renderer, [texture]);
        if (!failed) {
          console.info(`far bake of the ground ready, uploaded in ${(performance.now() - t0).toFixed(1)} ms`);
          terrain.setFar(far, texture);
          requestRender();
          return;
        }
        texture.dispose();
        if (!gl.isContextLost()) throw new Error(`ASTC refused: ${failed}`);
      }
    } catch (err) {
      farWhy = err.message || String(err);
      if (asked && mine === farSerial) { farSide = null; farTries.failed(); } // a failed download: again at the next match start
      console.warn(`groundFar:baked: no far bake (${farWhy}), the ground shader draws at every zoom`);
    }
  }
  /** The film of the explosions (#355, render/blast_film.js): after the first frame too, as ASTC where the GPU has it, else the PNG; without it the particles of old. */
  let filmAsked = false;
  async function loadFilm() {
    if (filmAsked) return;
    filmAsked = true;
    for (const astc of stage.renderer.extensions.has('WEBGL_compressed_texture_astc') ? [true, false] : [false]) {
      try {
        const film = await loadBlastFilm(astc), texture = makeBlastFilmTexture(film), t0 = performance.now();
        if (astc) { const failed = verifyUpload(stage.renderer, [texture]); if (failed) { texture.dispose(); throw new Error(`ASTC refused: ${failed}`); } }
        else stage.renderer.initTexture(texture);
        play.combat.setFilm({ texture, meta: film.meta });
        console.info(`film of the explosions ready (${astc ? 'ASTC' : 'PNG'}), uploaded in ${(performance.now() - t0).toFixed(1)} ms`);
        requestRender();
        return;
      } catch (err) { console.warn(`no film of the explosions${astc ? ' as ASTC' : ''}: ${err.message || err}`); }
    }
  }
  /** The far bake's part of the debug panel's ground line (#213): its memory, and whether the current zoom draws it. */
  const farLine = () => {
    const f = terrain.farInfo();
    if (!f) return terrain.farMaterial ? `; far bake none (${farWhy})` : '';
    return `; far bake ASTC ${f.block} ${f.width} x ${f.height} ${(f.bytes / 1048576).toFixed(1)} MB, ${f.inUse ? 'in use' : 'not in use'} (finest pixel ${f.ratio.toFixed(2)} texels)`;
  };
  /** The debug panel's shadow line: the sun's map, and the ground shadow mask's size, memory and passes (#214). */
  const shadowLine = () => {
    if (stage.shadows === 'off') return 'off';
    const { mapSize, taps } = stage.shadowInfo, m = stage.groundShadow;
    return `sun map ${mapSize}, ${taps} taps; ground ${m ? `mask ${m.size} x ${m.size} R8 ${(m.bytes / 1048576).toFixed(1)} MB, drawn ${m.passes}x (map ${stage.shadowRedraws}x)` : 'taps, no mask'}`;
  };
  stage.scene.add(terrain.group);
  const water = createWaterView(level, quality);
  stage.scene.add(water.group);
  const decals = atlas ? createDecalsView(level, atlas, quality, terrain) : null;
  if (decals) stage.scene.add(decals.group);
  // The props are in place before the first frame, so `ready` (screenshots) includes them.
  // The tank models load alongside the props (a missing one is drawn as boxes).
  // Their masks (camo, markings, wear) load with them, into the same map (maskName(UNITS, kind, 1); a missing one is null: plain paint),
  // and the unit numbers' digit atlas (model_files.js DIGITS_NAME; null: no numbers) and the emblem atlas (EMBLEMS_NAME, #111; null: no emblems).
  const tankModels = Promise.all([loadModels([...tankModelNames(), ...DRONE_MODELS, ...AIRSTRIKE_MODELS]), loadTankMasks([...tankMaskNames(), AIRSTRIKE_MASK]), loadTankDigits(), loadTankEmblems()]).then(([m, masks, digits, emblems]) => new Map([...m, ...masks, [DIGITS_NAME, digits], [EMBLEMS_NAME, emblems]]));
  const baseModels = Promise.all([loadModels(baseModelNames()), loadTankMasks(baseMaskNames()), tankModels]).then(([m, masks, units]) => new Map([...m, ...masks, [EMBLEMS_NAME, units.get(EMBLEMS_NAME)]])); // the HQs' model and paint mask, and the emblems for their flags
  const kitModels = await models;
  await loading.step('Placing trees and rocks');
  const props = await createPropsView(level, quality, {
    terrain, models: kitModels, onChange: stage.invalidateShadow, staticCaster: stage.staticCaster,
    shadowPass: () => stage.shadowPass, addMover: stage.addMover, dropCaster: stage.dropCaster,
  });
  stage.scene.add(props.group);
  stage.setPropHidden = props.setHidden; // a placed building clears the trees under it (structure_view.js)
  stage.setTreeFalls = props.setFalls; // the pines felled by tanks and shells (issue #33), sandbox and online
  stage.treesFalling = () => props.falling;
  const detail = createDetailView(level, quality, { models: props.models, terrain, staticCaster: stage.staticCaster });
  stage.scene.add(detail.group);
  const bases = createBaseView(stage, level, await baseModels);
  stage.scene.add(bases.group);
  // The sound (audio/engine.js): no AudioContext until a tap on [Play], [Rematch] or the map; the files
  // load in the background after the first frame.
  const audio = host?.audio ?? createAudio({ phone, settings: { getSetting, onSettingChange } });
  // The interface cues (audio/cues.js): a sound and a haptic for taps, orders, point and tank events, the
  // last minute and the end card. Haptics follow the Haptics setting and do nothing without navigator.vibrate.
  const haptics = createHaptics({ vibrate: navigator.vibrate ? (pattern) => navigator.vibrate(pattern) : undefined, getSetting });
  // The commander (audio/voice.js): lines for building and warnings, on the interface bus; the Voice setting and the Sound level silence it.
  const voice = createVoice({ play: (name) => audio.play(name), length: (name) => audio.length(name), enabled: () => getSetting('voice') && getSetting('sound') > 0 });
  const cues = createCues({
    voice,
    play: (name) => audio.play(name),
    buzz: (name) => !document.hidden && haptics.buzz(name),
    soundOn: () => getSetting('sound') > 0,
    fadePhrases: (seconds) => audio.fadePhrases(seconds),
    has: (sound) => audio.has(sound), // a cue asked before its file is decoded plays when it is (the first click)
  });
  // First-match hints (ui/hints_view.js) and the How to play card (ui/how_to_play.js, opened from the sheet; in the journey from its settings).
  const hintsView = createHintsView({ getSetting, onSettingChange, onAnswer: () => play?.strikes?.hush(), onMove: () => marks?.measure() }); // the newest answer stays: this one, or the one beside a strike button
  const hints = hintsView.model;
  const howToPlay = createHowToPlay();
  // Every button answers with a plain click (Play, Rematch, island choice, the sheet's buttons). A buy button (data-own-cue) the buy or refused cue. After the button's own handler (which
  // unlocks the audio), so the first click plays once the sounds are decoded (cues.js has).
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button');
    if (b && !b.disabled && !host?.parked && b.id !== 'select-box' && !('ownCue' in b.dataset)) cues.fire('button');
  });
  // Sea, wind, forest and the tank engines (audio/soundscape.js): the loops wait for the tap and the files.
  // The beds follow the camera; the engines are updated from the frame and, once frames stop, from a
  // timer until they have settled (no canvas frame is asked for).
  const soundscape = createSoundscape({
    audio,
    heightAt: level.field // beside a level closed in by slopes the ground goes on as at its edge: no surf out there
      ? (x, z) => sampleHeight(level, Math.min(Math.max(x, bounds.minX), bounds.maxX), Math.min(Math.max(z, bounds.minZ), bounds.maxZ))
      : (x, z) => sampleHeight(level, x, z),
    sea: !level.field, // a level closed in by slopes has no sea (its pools are inland water): no surf at a pool
  });
  const soundFocus = { x: 0, z: 0, width: 1, yaw: 0 }, NO_UNITS = [];
  let soundTimer = 0;
  // The hint line moves to the top while a selected tank would be under it (ui/hints_view.js).
  const hintP = { x: 0, y: 0, z: 0 }, hintS = { x: 0, y: 0, r: 0, onScreen: false };
  function hintClear() {
    hintsView.begin();
    const sel = play.selection;
    for (let i = 0, n = sel.count(); i < n; i++) {
      const c = play.tanks.centreOf(sel.idAt(i));
      if (!c) continue;
      hintP.x = c.x; hintP.y = c.y; hintP.z = c.z;
      if (projectInto(rig.camera, hintP, size, hintS) && hintS.onScreen) hintsView.covers(hintS.x, hintS.y);
    }
    const { marks, count } = play.owl.look; // the Owl's targets: a line of its own never lies on one (J08t)
    for (let i = 0; i < count; i++) {
      if (marks[i].kind !== TARGET) continue;
      hintP.x = marks[i].x; hintP.z = marks[i].z; hintP.y = sampleHeight(level, hintP.x, hintP.z);
      if (projectInto(rig.camera, hintP, size, hintS) && hintS.onScreen) hintsView.target(hintS.x, hintS.y);
    }
    hintsView.place();
  }
  // Battle awareness (ui/awareness.js, ui/edge_markers.js): markers on the screen's edge for your tanks under
  // fire or lost, your selected tanks, and the Condor's trucks while its button is armed (#446), when out of view.
  // One call per drawn frame after play.frame; nothing allocated. marks is made with the match HUD (below).
  const awareness = createAwareness({ heightAt: (x, z) => sampleHeight(level, x, z) });
  let marks = null, smallMap = null, emoteBar = null;
  const viewProj = new THREE.Matrix4();
  const alertVP = new THREE.Matrix4();
  /** True when the world point is on screen (the attack alert, #280 J08f, is for an attack outside the view). */
  function alertInView(x, z) {
    alertVP.multiplyMatrices(rig.camera.projectionMatrix, rig.camera.matrixWorldInverse);
    return pointInView(alertVP.elements, x, sampleHeight(level, x, z), z);
  }
  const markIn = {
    now: 0, side: null, units: null, events: null, selected: (id) => play.selection.has(id),
    trucks: (id) => play.condor.pointsAt(id), // those of an armed [Condor] (J08ai), in the sandbox and online
    matrix: viewProj.elements, width: 0, height: 0, ring: null, keepouts: null, keepCount: 0,
  };
  function markFrame() {
    if (play.newMatch) awareness.reset(); // online: a rematch, or a reconnect into one (tank ids repeat)
    const side = play.markSide; // null outside a running match: nothing shows
    markIn.side = side;
    markIn.ring = null;
    if (side === 0 || side === 1) {
      if (play.barChanged) { play.barChanged = false; marks.measure(); } // the options bar and the bar while placing are keep-outs
      const lay = marks.layout();
      viewProj.multiplyMatrices(rig.camera.projectionMatrix, rig.camera.matrixWorldInverse);
      markIn.now = performance.now() / 1000; markIn.units = play.units; markIn.events = play.events;
      markIn.width = size.width; markIn.height = size.height;
      markIn.ring = lay.ring; markIn.keepouts = lay.keepouts; markIn.keepCount = lay.keepCount;
    }
    marks.update(awareness.markers, awareness.update(markIn), side);
  }
  // The small map of an own Owl (ui/small_map.js, #390): from the last frame's units, buildings and radar.
  const mapIn = { side: 0, owl: null, units: null, seen: null, structures: null, corners: null };
  const screenCorners = () => [[0, 0], [size.width, 0], [size.width, size.height], [0, size.height]].map(([x, y]) => rig.focusPlanePoint(x, y, size.width, size.height)).filter(Boolean);
  function smallMapFrame(time) {
    mapIn.owl = play.owl.map; mapIn.side = play.owl.map.side; mapIn.units = play.units; mapIn.seen = play.isSeen ?? null; mapIn.structures = play.structures; // online the units are only those the side sees
    if (smallMap.update(mapIn, time, screenCorners)) play.barChanged = true; // it came or went: a keep-out of the edge markers
  }
  // The battle log (ui/battle_log.js): lines for the frame's events, bottom left; open or closed is remembered.
  const NO_STRUCTURES = Object.freeze([]);
  const battleLog = createBattleLog({ isOn: () => getSetting('battleLog') });
  const logCtx = { side: null, ended: false, now: 0, time: 0, structures: NO_STRUCTURES, kindOf: (id) => play.unitKind(id), sideOf: (id) => play.unitSide(id) };
  const logEnd = []; // the deciding step's events after the result: only an HQ's fall is public (the sandbox stops the fog filter there)
  function logFrame() {
    if (play.newMatch) { battleLog.reset(); voice.reset(); }
    const side = play.logSide; // the side in a match, also after its result (the lines stay for the end card); null outside one
    logCtx.side = side; logCtx.ended = side !== null && play.markSide === null;
    logCtx.now = performance.now() / 1000; logCtx.time = play.matchTime;
    logCtx.structures = play.structures ?? NO_STRUCTURES;
    let events = play.events;
    if (logCtx.ended && events.length) { logEnd.length = 0; for (const e of events) if (e.type === 'destroyed' && e.kind === 'hq' && !e.after) logEnd.push(e); events = logEnd; }
    battleLog.update(events, logCtx, size);
  }
  function soundFrame(time) {
    if (ended && !ended.burning) return; // the last fire behind the result is out: silence
    soundFocus.x = rig.focus.x; soundFocus.z = rig.focus.z; soundFocus.width = rig.viewWidth; soundFocus.yaw = rig.yaw;
    const units = ended && ended.t > BUSY ? null : play?.engineUnits; // the server says nothing any more: no engine runs on behind the result
    soundscape.frame(time, soundFocus, units ?? NO_UNITS, !!units, play?.inSight);
    if (soundscape.settling && !soundTimer) soundTimer = setInterval(() => soundFrame(performance.now()), 50);
    else if (!soundscape.settling && soundTimer) { clearInterval(soundTimer); soundTimer = 0; }
  }
  // The tanks are drawn from the first frame, so `ready` (screenshots) includes them.
  await loading.step('Getting the tanks ready');
  const play = sandbox ? createSandbox(level, stage, terrain, await tankModels, wear, preset.name, audio, cues, hints, bases, alertInView) : startOnline(await tankModels);
  const showRangeCircles = (on) => { play?.tanks.setRangeCircles(on); play?.structView.setRangeCircles(on); }; // #524
  const fog = createFogView(level); // fog of war: the vision texture the island's materials sample (render/fog_view.js)
  // ---- Online play (default page, no ?sandbox): net/online_game.js, with the same interface
  // as the sandbox's `play`. It moves the camera to the own base (rig, below) and asks for
  // frames as messages come; both callbacks run only later, from network events.
  function startOnline(models) {
    return online = createOnline(level, stage, terrain, models, wear, {
      host,
      keepView: params.has('view'),
      playBot: params.get('bot') === 'now', // a test hook (README)
      difficulty: params.get('difficulty'), // #302: ?bot=now&difficulty=easy|normal|hard
      bases, // a destroyed HQ's ruin
      levelName, // the match's level may differ: the page then moves to it
      held: playHeld, // the app's live update found a broken server bundle before the online game existed
      moveTo: (href) => { // the loading screen, then the reload; an end phrase still playing fades first, it is not cut
        loading.show('Building the arena…');
        if (cues.fadePhrases()) setTimeout(() => location.replace(href), FADE_S * 1000 + 50); else location.replace(href);
      },
      preset: preset.name, // the combat effects' size (combat_view.js FX_SCALE)
      audio,
      cues,
      hints,
      inView: alertInView, // #280: an attack alert is for what is out of view
      requestRender: () => requestRender(),
      turnView: (side) => turnView(side), // the seat is known, or gone: from behind that side's start (#226)
      focus(x, z, width) { rig.focus.x = x; rig.focus.z = z; rig.viewWidth = width; rig.update(); requestRender(); },
    });
  } // ---- end of the online block
  if (overridden) { // ?admin's values are in use: say so, with the way back
    const b = document.body.appendChild(document.createElement('a'));
    b.href = `${location.pathname}?admin`; b.textContent = 'Testwaarden actief';
    b.id = 'test-flag'; b.className = 'sticker'; // style.css: a paper sticker at the top centre
  }

  let size = stage.resize();
  // geometry:screen: the distance where a prop is as small on this canvas (at the preset's
  // largest pixel ratio) as on the laptop at the LOD switch (props_layout.js screenDistanceFor).
  // trees:impostors: where a far pine has no more pixels than its atlas cell (impostor_layout.js impostorDistanceFor).
  // farProps:screen (#210): the props' near-to-far switch by size on screen too (props_layout.js farDistanceFor).
  const anyLod3 = LOD3[UNITS].length + LOD3[BUILDINGS].length > 0; // a unit or building with a medium level (model_files.js LOD3); none yet
  const lodSwitch = { mid: Infinity, far: 0, imp: Infinity, tank: 0, lod3: null }; // the switches below, for the frame-rate readout (#211); lod3 {mid, far} only while some model has three levels
  const setScreenDistance = () => {
    const h = size.height * resolution.max;
    lodSwitch.far = farDistanceFor(quality.farProps, h);
    const screenDistance = screenDistanceFor(quality.geometry, h);
    lodSwitch.mid = screenDistance * MID_EARLY; // what the read-out says; the props view does the shares itself, by kind (midShareOf, #357)
    lodSwitch.imp = impostorDistanceFor(quality.trees, h, lodSwitch.far);
    lodSwitch.tank = tankLodDistanceFor(params.get('tanklod'), h); // #117: 300 m unless ?tanklod=screen
    props.setScreenDistance(screenDistance);
    if (quality.geometry === 'screen') detail.setFadeScale(Math.min(1, screenDistance / LOD_DISTANCE)); // small things go as soon as they are as small as on the laptop at 300 m
    props.setLodDistance(lodSwitch.far);
    props.setImpostorDistance(lodSwitch.imp);
    play?.tanks?.setLodDistance?.(lodSwitch.tank);
    // #238: units and buildings with an lod3 switch by size on screen (props_layout.js lod3DistancesFor); the others keep the tanks' 300 m
    const lod3 = lod3DistancesFor(quality.geometry, h, size.width / size.height);
    if (anyLod3) lodSwitch.lod3 = lod3;
    play?.tanks?.setLod3Distances?.(lod3.mid, lod3.far);
    play?.structView?.setLod3Distances?.(lod3.mid, lod3.far);
    play?.aircraft?.setLod3Distances(lod3.mid, lod3.far);
    bases.setLod3Distances(lod3.mid, lod3.far);
  };
  setScreenDistance();
  const zoom = zoomLimits(phone, level);
  // At close zoom the camera focuses on the ground under it and stays clear of the terrain
  // and the props (camera_rig.js), from the shapes of their real models.
  const profiles = new Map();
  const profileOf = (kind) => {
    if (!profiles.has(kind)) { const m = props.models.get(kind); profiles.set(kind, m ? modelProfile(m) : null); }
    return profiles.get(kind);
  };
  const rig = createCameraRig(size.width / size.height, bounds, {
    focusY: meanLandHeight(level),
    focusBounds: level.field ?? bounds, // the focus stays on the level, or on its field
    overhang: level.field ? FIELD_OVERHANG : undefined, // and the view stops just past the field's edge
    minViewWidth: zoom.min, maxViewWidth: zoom.max,
    yaw: viewYaw(level, sandbox ? play.side : null), // online the seat is not known yet (turnView)
    ground: createCameraGround(level, propShapes(level.props, profileOf)),
  });
  /** The view from behind `side`'s start (null: an onlooker's) on a level that asks for it (render/view_yaw.js, #226). */
  function turnView(side) {
    const yaw = viewYaw(level, side), turned = yaw !== rig.yaw;
    if (turned) {
      rig.setYaw(yaw);
      terrain.setViewYaw(yaw);
    }
    // the bake of this yaw (only once the first one was asked for: after the first frame), or the one that failed to download
    if (farWanted() && ((turned && farSide !== null) || farTries.again())) loadFar();
    if (turned) requestRender();
  }
  terrain.setViewYaw(rig.yaw);
  if (sandbox) { // whoever switches the side (the West / East switch, wolfram.sandbox.setSide): the view turns with it
    const setSide = play.setSide;
    play.setSide = (side) => { setSide(side); turnView(side); };
  }
  applyViewParam(rig, level, params.get('view'), play ? play.startView() : null);
  // Screen effects (tilt-shift, contact shadows, veil, sun glow); effects:off draws the plain path.
  const effects = quality.effects === 'on'
    ? createEffects(stage.renderer, stage.scene, rig.camera, quality, {
      focusDistance: () => rig.distance(),
      checkHide: play ? [play.tanks.group, play.combat.group] : [], // the ?debug colour check: tank edges differ by MSAA alone
    }) : null;

  const debug = params.has('debug');
  let grid = params.has('grid');
  terrain.setGrid(grid);
  let panel = null; // built on first open (the sheet's Developer row, or ?debug)
  let panelOpen = false;
  const setGrid = (on) => { grid = on; terrain.setGrid(on); if (panel) panel.setGrid(on); requestRender(); };
  const meter = createFpsMeter();
  const frameCap = createFrameCap({ force: parseFramesParam(params.get('frames')) }); // #117: render/frame_cap.js
  const hud = createFpsReadout();
  const speed = host?.onSpeed ? speedRecorder() : null; // #384: how fast each battle ran, for the server
  // The readout is for phone performance reports: on with the "Show frame rate" setting or ?debug.
  const readoutOn = () => debug || getSetting('showFps');
  hud.element.hidden = !readoutOn();

  // Continuous rendering: while a finger or mouse button is down, a wheel turn is recent or the
  // debug panel is open, every frame asks for the next one. Only the intervals between two
  // such frames are frame times (the meter and the adaptive resolution); idle frames are on
  // demand and the sea's run at ANIM_FPS, and their gaps say nothing about speed.
  const pointersDown = new Set();
  let wheelUntil = 0;
  // A tap on an edge marker glides the camera there (render/result_camera.js createGlide); a pan or a zoom stops it.
  const glide = createGlide(rig);
  function glideTo(x, z, width = null, dur = null) {
    glide.to(x, z, width, dur, performance.now() / 1000);
    requestRender();
  }
  // An HQ that goes up (render/hq_climax.js, #355): its blasts come out of base_view.js one by one. The camera glides there; with a finger on the
  // screen it waits until that is lifted, at most until the big blast. The ground shakes it for a moment; each blast is heard, and the big one felt in the hand. With
  // reduced motion the picture is there at once and nothing shakes.
  const shake = createShake(), shakeBy = { x: 0, y: 0 };
  const calm = () => params.get('reduced') === '1' || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let shaking = false, bound = null, fallen = null; // the HQ the view still has to go to; the one it went to ({x, z, reach}), until the player moves the view
  function climax(beats, now) {
    const quiet = calm();
    let near = Infinity;
    for (const b of beats) {
      const d = Math.hypot(b.hq.x - rig.focus.x, b.hq.z - rig.focus.z);
      if (b.t === 0 && d < near) { near = d; bound = b.hq; } // both at once: the nearer one
      if (!quiet) shake.kick(now, (b.big ? SHAKE.big : SHAKE.small) * felt(b, rig.focus, rig.viewWidth));
      audio.play(b.big ? 'hq_blast' : 'destroyed_building', b, b.big ? 1 : 0.6);
      if (b.big && !document.hidden) haptics.buzz('long');
    }
    if (!bound || pointersDown.size) return;
    const { x, z, side } = bound, axes = viewAxes(rig.yaw), reach = glideReach(bound, (play.structures ?? []).filter((s) => s.side === side && isExtension(s.kind) && !s.ruin), axes); // its halls go up next
    const at = glidePoint(bound, axes, 0, reach);
    glideTo(at.x, at.z, glideWidth(rig.viewWidth, reach), quiet ? 0 : glideSeconds(beats.at(-1).t));
    fallen = { x, z, reach }; bound = null;
  }
  // The result stands over the battlefield until the player goes on (render/result_view.js, #454): the view goes to what was destroyed, beside the card, moves on
  // very slowly, and less and less is drawn. The view is not the player's any more: the card covers it.
  const resultCamera = createResultCamera(rig, glide);
  let ended = null; // {t: seconds it has been drawn (a page that is put away stands still, and goes on where it was), at: of the last frame (ms), burning}
  /** The result's card lies from `from` to `to` over the screen (shares of its width): said when it comes, and again when the screen has turned. */
  function beside(from, to) {
    const first = !ended;
    if (first) {
      const marks = play.marks, ruins = marks.structures.filter((s) => s.ruin);
      const hq = fallen ?? ruins.filter((s) => s.kind === 'hq').map((s) => ({ x: s.x, z: s.z, reach: 0 })).sort((a, b) => Math.hypot(a.x - rig.focus.x, a.z - rig.focus.z) - Math.hypot(b.x - rig.focus.x, b.z - rig.focus.z))[0];
      const worst = resultCamera.open(from, to, hq, { ruins, scorch: marks.scorch, craters: marks.craters });
      ended = { t: 0, at: performance.now(), burning: true };
      play.combat.embers(true, worst ? emberSpots({ ruins, scorch: marks.scorch }, worst) : []);
      document.documentElement.dataset.battle = 'over'; // journey.css: the battle's own interface goes
    } else resultCamera.turn(from, to);
    bound = null;
    resultCamera.glide(calm() || !first ? 0 : GLIDE.seconds, performance.now() / 1000);
    requestRender();
  }
  /** One frame behind the result: the slow movement once the glide is there, and the fires burn out in time. */
  function resultFrame() {
    const at0 = performance.now(), t = ended.t += Math.min(0.25, (at0 - ended.at) / 1000);
    ended.at = at0;
    if (ended.burning && t >= EMBERS) { ended.burning = false; play.combat.embers(false); soundscape.quiet(); }
    if (!glide.on && !calm()) resultCamera.drift(t);
  }
  const continuous = () => (ended && ended.t > BUSY ? panelOpen || glide.on : inMotion());
  const inMotion = () => panelOpen || glide.on || shaking || pointersDown.size > 0 || performance.now() < wheelUntil || (play?.busy() ?? false) || fog.animating;
  let lastFrameAt = 0; // rAF time of the previous frame, when it was drawn continuously; else 0

  // Weak GPU (preset 'auto' only): a sustained low rate steps the textures layer down. The layer is read when the
  // scene is built, so the step is remembered and applies at the next load; the player gets a word now (hints.js 'note').
  const autoDown = createAutoDowngrade();
  let autoStep = autoTextures; // the level stepped to (this visit or remembered), for ?debug
  function autoStepDown() {
    const next = lighterTextures(autoStep ?? quality.textures);
    if (!next) return;
    autoStep = next;
    try { localStorage.setItem(AUTO_TEXTURES_KEY, JSON.stringify({ level: next, at: Date.now() })); } catch { /* private mode: this visit only */ }
    hints.event('note', 'Lighter ground from the next start'); // a word (#492): it applies by itself, nothing to tap
  }

  let adaptFrom = Infinity; // set at the first frame: ADAPT_WARMUP_MS later
  /** One frame time from continuous rendering: the readout, then the adaptive resolution. */
  function frameTime(ms, now = Infinity) {
    meter.frame(ms);
    if (now < adaptFrom) return;
    // Auto downgrade: only real frames (feedFrames has no clock, so it never stores a step), after the shader
    // compiles, and only once the adaptive resolution is at its floor: a ratio cut may be fix enough.
    if (preset.source === 'auto' && !autoPinned && Number.isFinite(now) && now >= adaptFrom + AUTO_WARMUP_MS
        && resolution.ratio === resolution.steps[resolution.steps.length - 1] && autoDown.frame(ms, now)) autoStepDown();
    const ratio = resolution.frame(ms);
    if (ratio !== null) setPixelRatio(ratio);
  }

  /** Draws at another pixel ratio from the next frame on: canvas and render targets follow. */
  function setPixelRatio(ratio) {
    autoDown.reset(); // the window measured the old ratio
    stage.renderer.setPixelRatio(ratio); // three.js resizes the drawing buffer at the same CSS size
    if (effects) effects.resize();
    hudTime = 0;
    requestRender();
  }

  let hudTime = 0;
  function updateHud(now) {
    if (hud.element.hidden || now - hudTime < HUD_INTERVAL_MS) return;
    hudTime = now;
    const len = hud.element.textContent.length;
    const d = rig.distance();
    hud.set({ fps: meter.fps, ms: meter.ms, ratio: stage.renderer.getPixelRatio(), preset: preset.name, distance: d, lod: lodLevelsAt(d, lodSwitch) });
    if (hud.element.textContent.length !== len) marks?.measure(); // its width changed: it is an edge-marker keep-out
  }

  let pending = false;
  let seaTimer = 0;
  let firstFrameOk = false; // no frame (the loading screen fades out at the first) until everything above is set up (below)
  function requestRender() {
    if (pending || !firstFrameOk || host?.parked) return;
    pending = true;
    requestAnimationFrame(render);
  }

  // Frame cap (render/frame_cap.js, #117): while drawing continuously on a screen faster than 60 Hz, only every
  // divisor-th display frame is drawn (120 Hz: 60 fps); the callbacks between skip all work. Every callback that
  // follows the previous one directly (drawn or skipped) feeds the display-rate estimate. Gestures are capped too:
  // their events move the camera at once, and the next drawn frame shows it (at most one refresh later).
  // On-demand and ANIM_FPS frames are never held back.
  let chainAt = 0; // rAF time of the previous callback when it asked for the next frame at once; else 0
  function render(time) {
    pending = false;
    if (host?.parked) return;
    const drawnContinuously = continuous();
    if (drawnContinuously && chainAt) frameCap.interval(time - chainAt);
    if (drawnContinuously && lastFrameAt && !frameCap.draw(time, lastFrameAt)) {
      chainAt = time;
      pending = true;
      requestAnimationFrame(render);
      return;
    }
    speed?.begin();
    const began = performance.now(); // after begin(), which may wait for the graphics card
    chainAt = 0; // set again below when this frame asks for the next at once
    if (adaptFrom === Infinity) adaptFrom = time + ADAPT_WARMUP_MS;
    if (drawnContinuously && !lastFrameAt) resolution.reset(); // a new run: frames of an earlier pan do not count
    const frameMs = drawnContinuously && lastFrameAt ? time - lastFrameAt : 0;
    if (frameMs) frameTime(frameMs, time);
    lastFrameAt = drawnContinuously ? time : 0;
    glide.step(performance.now() / 1000);
    if (ended) resultFrame();
    rig.update();
    shaking = shake.at(time / 1000, shakeBy);
    if (shaking) rig.nudge(shakeBy.x, shakeBy.y);
    const viewRadius = lookAround();
    audio.setListener(rig.focus.x, rig.focus.z, rig.viewWidth, rig.yaw); // before the frame's events are placed
    play?.symbols?.setViewWidth(rig.viewWidth); // #260: the symbols' fade (a no-op while the setting is off)
    if (play) play.frame(time, { x: rig.focus.x, z: rig.focus.z, radius: viewRadius }, rig.camera, size);
    if (play?.events) for (const e of play.events) if ((e.type === 'bombBlast' || e.type === 'strikeBomb') && !calm()) shake.kick(time / 1000, bombShake(e, rig.focus, rig.viewWidth)); // the Condor (#375): only those this side is told of
    if (bases.beats.length) { climax(bases.beats, time / 1000); bases.beats.length = 0; }
    if (stage.shadowDirty) stage.setShadowFocus(rig.focus, viewRadius); // the frame hid or laid down a prop (a felled pine): its shadow this frame, not the next
    if (play) fog.update(play.units, play.markSide, performance.now() / 1000, play.structures); // after the units moved: the island's materials read it when drawn
    if (play && hints.current) hintClear(); // after the tanks have moved (centreOf)
    if (smallMap) smallMapFrame(time);
    if (marks) markFrame(); // after the frame's units and events
    if (play) logFrame();
    soundFrame(time); // after the tanks have moved
    draw();
    if (!ended) play?.symbols?.render(); // over the finished frame
    speed?.tick(time, play.battleId ?? null, play.battleResult, frameMs, play.matchTime, rig.viewWidth, play.units.length, resolution.ratio, play.lobbyState === 'playing', performance.now() - began); // #384
    if (debug && !window.wolfram.firstFrameAt) window.wolfram.firstFrameAt = performance.now(); // #117: load-time measurements
    document.documentElement.dataset.state = 'ready';
    loading.finish(); // the first frame is drawn: the loading screen fades out
    audio.load(); // after the first frame; a no-op from then on
    if (farTries.may(play?.lobbyState === 'playing') && farWanted()) loadFar(); // likewise
    if (play) loadFilm(); // likewise
    updateHud(performance.now());
    if (panelOpen) {
      const info = stage.renderer.info.render;
      panel.setStats({
        drawCalls: info.calls, triangles: info.triangles, ratio: stage.renderer.getPixelRatio(), maxRatio: resolution.max,
        devicePixelRatio: window.devicePixelRatio || 1, maxTextureSize: stage.renderer.capabilities.maxTextureSize,
        wearCell: wear ? wear.layout.cell : null, wearWanted: wear ? wear.layout.wanted : null,
        tank: tankLine(), samplers: samplerCounts(stage.renderer), autoStep, textures: textureLine + farLine(), shadows: shadowLine(), audio: audio.status(),
        display: frameCap.hz ? `${Math.round(frameCap.hz)} Hz, drawing ${frameCap.divisor === 1 ? 'every frame' : `1 of ${frameCap.divisor} frames`}${frameCap.forced ? ' (?frames)' : ''}` : null, // #117
      });
    }
    if (drawnContinuously) {
      chainAt = time;
      requestRender(); // keep drawing every frame while rendering continuously (the frame cap above may skip some)
    } else if (ended) {
      const wait = frameWait(ended.t, (resultCamera.rested || calm()) && !play.ambient?.()); // null: the canvas keeps this picture
      if (wait !== null && !seaTimer) seaTimer = setTimeout(() => { seaTimer = 0; requestRender(); }, Math.max(0, wait - (performance.now() - began) - 6)); // 6 ms early: just before the screen's own moment, or it is one refresh late
    } else if (!seaTimer && (water.wantsFrames(rig.camera) || play?.ambient?.())) {
      // The sea moves, or smoke and fire burn: at most ANIM_FPS frames a second when nothing else asks for one
      // (not continuous(): these frames feed no adaptive-resolution samples).
      seaTimer = setTimeout(() => { seaTimer = 0; requestRender(); }, 1000 / ANIM_FPS);
    }
  }

  /** The ground, the props, the haze and the sun's shadow window for the camera as it is (render and warm); returns the view radius. */
  function lookAround() {
    terrain.update(rig.camera, rig.focus);
    props.update(rig.camera);
    detail.update(rig.camera);
    stage.setHazeDistance(rig.distance());
    const radius = shadowRadius(rig, size);
    stage.setShadowFocus(rig.focus, radius);
    return radius;
  }

  /** The frame itself, shadow maps included, after everything has moved. */
  function draw() {
    stage.updateMovers(); // after the tanks have moved
    water.update(performance.now() / 1000);
    if (effects) effects.render(); else stage.renderer.render(stage.scene, rig.camera);
  }

  /** #384: the speed records of this page's battles (perf/battle_speed.js), sent through the journey. */
  function speedRecorder() {
    const version = pageVersion(), read = createDeviceReader(stage.renderer.getContext());
    let device = null;
    const readOnce = () => { device ??= read(); };
    const setup = () => {
      readOnce();
      return { prepare: prewarm?.ms, device, display: { preset: preset.name, chosen: preset.source === 'auto' ? 'game' : 'player', layers: { ...quality } } };
    };
    const finish = (ratio) => ({ drawW: Math.floor(size.width * ratio), drawH: Math.floor(size.height * ratio), hz: Math.round(frameCap.screenHz), divisor: frameCap.forced ? frameCap.divisor : divisorFor(frameCap.screenHz), reduced: calm() });
    const session = createSpeedSession({ setup, finish, send: host.onSpeed, version, probe: createCardProbe(stage.renderer.getContext(), { timed: WEBKIT }) });
    // Put away: what there is goes now, and the time until the next frame is no frame time.
    document.addEventListener('visibilitychange', () => { if (document.hidden) { lastFrameAt = 0; session.flush(); } });
    session.readDevice = readOnce; // warm(): asking the graphics card waits for what it has still to do, up to 30 ms in a battle's first frame (#415)
    return session;
  }

  function onResize() {
    if (host?.parked) return; // enter() does it
    size = stage.resize();
    setScreenDistance();
    rig.setAspect(size.width / size.height);
    if (effects) effects.resize(size.width, size.height);
    requestRender();
  }
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  // A lost WebGL context (tab in the background, memory pressure): three.js stops drawing
  // and, when the context comes back, sets itself up again. The textures are then remade
  // from the Level's arrays, which are the authority, and the frame is drawn again. The
  // programs are gone too: they are made ready again now (`prepare` below), or the next
  // explosion would hold its frame for them (#359). Behind the hangar that waits for the
  // next battle: enter(), under its loading screen (warm()). `late`: files that came after the 4 seconds (below). Only
  // warm() looks at that: they can come while the countdown runs, and enter() would then hold up the battle's first second.
  let unready = false, late = false;
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => {
    terrain.rebuildTextures();
    if (decals) decals.rebuildTextures();
    water.rebuildTextures();
    if (play) play.restoreContext(); // the wear map draws the whole track log again
    stage.invalidateShadow(); // the cached shadow map is gone with the context
    if (host?.parked) unready = true; else prepare();
    requestRender();
  });

  /** The ground (or sea surface) under a pixel; else the focus plane's point, or null when `fallback` is false. */
  const groundPoint = (x, y, fallback = true) => {
    const ray = rig.screenRay(x, y, size.width, size.height);
    return raycastLevel(level, ray.origin, ray.dir, RAY_MAX) || (fallback ? rig.focusPlanePoint(x, y, size.width, size.height) : null);
  };

  // The screen as placing a building needs it (ui/placing.js): a world point to the screen, the ground under a pixel, the area an outline may
  // be dragged in (inside the screen, clear of the HUD and of the bar with [Turn] [Cancel] [Build]).
  const _pe = { x: 0, y: 0, z: 0 }, _ps = { x: 0, y: 0 }, _safe = { x0: 24, y0: 24, x1: 0, y1: 0 };
  const PLACE_WORDS = '#build-title'; // a tap goes through it: only the reason beside the outline keeps clear of it, not the outline
  const PLACE_AVOID = ['#match-hud', '#menu-button', '#select-box', '#small-map', '#side-switch', '#hud', '#money', '#build-bar', '#island', PLACE_WORDS], _avoid = [], _avoidPool = [];
  let avoidAt = -1e9, avoidW = 0;
  const placeEnv = {
    get width() { return size.width; }, get height() { return size.height; },
    get safe() { _safe.x1 = size.width - 24; _safe.y1 = size.height - 24; return _safe; },
    /** What is really on the screen where an outline could be pushed (the HUD, the menu button, [Box], the side switch, the bar, the phone's camera island...): measured again every 400 ms, while placing. */
    get avoid() {
      const now = performance.now();
      if (now - avoidAt > 400 || avoidW !== size.width) {
        avoidAt = now; avoidW = size.width; _avoid.length = 0;
        for (const sel of PLACE_AVOID) {
          const r = document.querySelector(sel)?.getBoundingClientRect();
          if (!r || r.width < 1 || r.height < 1) continue;
          const a = _avoidPool[_avoid.length] ??= { x0: 0, y0: 0, x1: 0, y1: 0, soft: false };
          a.x0 = r.left - 8; a.y0 = r.top - 8; a.x1 = r.right + 8; a.y1 = r.bottom + 8; // a thumb's room round it
          a.soft = sel === PLACE_WORDS;
          _avoid.push(a);
        }
      }
      return _avoid;
    },
    project(x, y, z, out) { _pe.x = x; _pe.y = y; _pe.z = z; if (!projectInto(rig.camera, _pe, size, _ps)) return false; out.x = _ps.x; out.y = _ps.y; return true; },
    ground: (x, y) => groundPoint(x, y, false),
  };
  function tapAt(x, y) {
    if (!play) return;
    // Any tap on the map is a gesture too: the sandbox has no [Play], and a page that moved to
    // the match's level (net/levels.js) starts without a tap on [Play].
    audio.unlock();
    if (emoteBar?.swallows() || play.placeSwallow?.(x, y, performance.now()) || play.launchDock?.swallows(x, y, performance.now())) { requestRender(); return; } // the second tap of a double tap on [Build] or [Cancel], or on a launch's tick
    play.tap(x, y, performance.now(), (p, r) => projectToScreen(rig.camera, p, size, r), groundPoint(x, y, false));
    requestRender();
  }
  const gestures = createGestures({
    claim: (x, y, type, t) => !!play?.placeDown && (play.placeDown(x, y) || ((play.condor.down(x, y, t) || play.vulture.down(x, y)) && 'yield')), // the outline of a building, a Condor's route (#375) or a Vulture's strip (#437)
    onClaim(phase, x, y, t) {
      if (play.condor.holding) {
        if (phase === 'move') play.condor.move(x, y);
        else if (play.condor.up(t, phase === 'cancel')) tapAt(x, y); // a tap on the line moves the target there
      } else if (play.vulture.holding) {
        if (phase === 'move') play.vulture.move(x, y); else play.vulture.up(phase === 'cancel');
      } else if (phase === 'move') play.placeMove(x, y); else play.placeUp();
      requestRender();
    },
    onPan(dx, dy) {
      if (ended) return; // a finger that was down when the card came
      glide.on = false; fallen = null;
      rig.panByPixels(dx, dy, size.width, size.height);
      requestRender();
    },
    onZoom(factor, x, y) {
      if (ended) return;
      glide.on = false; fallen = null;
      rig.zoomAt(factor, groundPoint(x, y));
      requestRender();
    },
    onTap: tapAt,
    onHover() {},
    onBox(r, done) {
      if (!play) return;
      boxEl.hidden = !r || done;
      if (r) {
        boxEl.style.cssText = `left:${Math.min(r.x0, r.x1)}px;top:${Math.min(r.y0, r.y1)}px;width:${Math.abs(r.x1 - r.x0)}px;height:${Math.abs(r.y1 - r.y0)}px`;
        boxEl.style.setProperty('--box-color', colourOf(play.side ?? 0).mark);
      }
      if (done && r && Math.max(Math.abs(r.x1 - r.x0), Math.abs(r.y1 - r.y0)) >= 8) { audio.unlock(); // smaller than 8 px is a shift-tap, not a box
         play.box(r, (p, rad) => projectToScreen(rig.camera, p, size, rad)); }
      requestRender();
    },
  });
  const boxEl = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'box-select', hidden: true }));
  bindPointerEvents(canvas, gestures);

  // [Box] at the bottom left; ?sandbox adds the West / East switch beside it (online
  // the server gives the side). Switching side clears the selection and moves the camera to
  // that side's tanks (same zoom).
  if (play) {
    const controls = createHud({
      onBox(held) { gestures.setBoxHeld(held); },
      sideLabels: sideNames(level), // West / East, or South / North on valley_02 to valley_04 (#293)
      onSide: sandbox ? (side) => {
        play.setSide(side);
        controls.setSide(side);
        const c = play.centroid(side);
        if (c) { rig.focus.x = c.x; rig.focus.z = c.z; rig.update(); }
        requestRender();
      } : undefined,
    });
    if (sandbox) controls.setSide(play.side);
    // Money top left and the building menu bottom right (ui/buy_panel.js, story 15: open while an own building that makes units is selected).
    installHelp(); // story 15: the long-press tooltip of the menu and options buttons
    play.buyPanel = createBuyPanel(controls.element, {
      onBuy(kind) { audio.unlock(); play.buy(kind); requestRender(); },
      onClose() { play.openMenu(null); requestRender(); },
      onOption() { requestRender(); }, // no building options since #295 (no upgrades)
    });
    const MENU_KEY = { h: 'hq', w: 'extWheeled', t: 'extTracked' };
    // Keyboard (story 15): H the HQ menu, W the wheeled extension's menu, T the tracked one's (issue #295), Escape closes it (and leaves placement mode).
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, dialog')) return;
      const k = e.key.toLowerCase();
      if (Object.hasOwn(MENU_KEY, k)) { audio.unlock(); play.openMenu(MENU_KEY[k]); }
      else if (k === 'r') play.buildTurn?.(); // #235: a quarter turn while placing
      else if (k === 'escape') { play.openMenu(null); play.buildCancel?.(); play.strikes?.disarm(); }
      else return;
      requestRender();
    });
    // The build sheet (the HQ menu's buildings row) and placement (ui/build_mode.js, story 09): online and in the sandbox.
    if (play.buildPick) {
      play.buildMode = createBuildMode(play.buyPanel.menu, controls.element, {
        onPick(kind) { play.strikes?.disarm(); play.buildPick(kind); requestRender(); },
        onConfirm() { play.buildConfirm(); requestRender(); },
        onCancel() { play.buildCancel(); requestRender(); },
        onTurn() { play.buildTurn(); requestRender(); },
        onBar() { play.barChanged = true; }, // a keep-out of the edge markers came or went (markFrame)
      });
      play.powerHud = createPowerHud(controls.element); // the power readout (issue #294: power is a sum per side)
      play.env = placeEnv;
    }
    // The strike buttons at the right edge (ui/strike_buttons.js, issue #378): [Drone] while the side has a Kestrel; the play's tap asks them first.
    if (play.drone) play.strikes = createStrikeButtons(controls.element, {
      buttons: [play.kestrel.strike, play.condor.strike, play.vulture.strike],
      deselect: () => play.deselect(), // aiming: the units and an own building, so the next tap is the weapon's (#457)
      onArm(id) { if (id) play.buildCancel?.(); audio.unlock(); cues.fire('button'); requestRender(); }, // placing a building would take the tap
      onRefused(id, short) { audio.unlock(); cues.fire('refused'); if (short) cues.voice?.say('funds_low'); requestRender(); },
      onSaid: (on) => hints.cover(on),
    });
    // The Condor (#375, ui/condor.js) and the Vulture (#437, ui/vulture.js): the cross and the tick of what is planned; only one is armed.
    play.condor.strikes = play.strikes; play.kestrel.strikes = play.strikes; play.vulture.strikes = play.strikes;
    play.condor.env = placeEnv; play.vulture.env = placeEnv;
    play.launchDock = createLaunchDock(controls.element, {
      onCancel() { play.condor.cancel(); play.vulture.cancel(); requestRender(); },
      onConfirm() { audio.unlock(); (play.vulture.plan ? play.vulture : play.condor).confirm(); requestRender(); },
    });
    // The options bar (ui/options_bar.js): the selected units' and building's options, bottom centre.
    play.optionsBar = createOptionsBar(controls.element, {
      onToggle(id, ids, on) {
        if (id === 'deploy' && play.deploy) play.deploy(ids, on);
        else if (id === 'buyAir' && play.buyAir) play.buyAir(ids[0]); // issue #265
        else if (id === 'home' && play.home) play.home(ids);
        else return;
        requestRender();
      },
    });
    // The match HUD (clock, side row, end screen with [Rematch]) and the health bars, for
    // the sandbox and the online match alike. In the sandbox [Rematch] also brings the camera
    // back to your side's tanks (at their bases again), as the side switch does, since the new
    // duel's clock runs at once; online it asks the server, and online_game.js moves the
    // camera when the new match's state comes.
    play.hud = createMatchHud({
      onAlert: (x, z) => { cues.fire('button'); glideTo(x, z); }, // J08f: a tap on the attack alert moves the camera there
      onRematch() {
        awareness.reset(); // tank ids repeat in the next match
        battleLog.reset();
        audio.unlock(); // a user gesture (online, play.rematch unlocks too)
        cues.fadePhrases(); // the end phrase fades out, it is not cut
        play.rematch();
        if (sandbox) {
          const c = play.centroid(play.side);
          if (c) { rig.focus.x = c.x; rig.focus.z = c.z; rig.update(); }
        }
        requestRender();
      },
    });
    if (host?.emotes) { play.hud.element.dataset.emotes = ''; emoteBar = createEmoteBar({ hud: play.hud.element, emotes: host.emotes }); } // #503
    play.bars = createHealthBars(document.body, { avoid: play.hud.element, line: () => play.hud.lineBox }); // no bar over the HUD's labels, nor under the line of the battle
    play.symbols = createUnitSymbols((look) => createSymbolView(stage.renderer, look), { avoid: play.hud.element }); // #260, #364: made only while the setting is on
    play.symbols.setEnabled(getSetting('unitSymbols'));
    showRangeCircles(getSetting('rangeCircles'));
    marks = createEdgeMarkers({ onTap: (x, z) => glideTo(x, z) });
    smallMap = createSmallMap({ level, name: levelName, onTap: (x, z) => glideTo(x, z) });
  }
  // Continuous rendering (above) while a pointer is down or the wheel turns.
  canvas.addEventListener('pointerdown', (e) => { pointersDown.add(e.pointerId); requestRender(); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, (e) => pointersDown.delete(e.pointerId));
  }
  canvas.addEventListener('wheel', () => { wheelUntil = performance.now() + WHEEL_HOLD_MS; requestRender(); }, { passive: true });

  // The debug panel's tank line: the first selected tank's speed, the grade along its heading
  // and the uphill factor that gives (drive.js, polish task 18), and whether it sees its target.
  const tankLine = () => {
    const units = play.units ?? [];
    const u = units.find((t) => play.selection.has(t.id));
    if (!u) return null;
    const grade = gradeAt(level, u), k = uphillFactor(grade, RULES[u.kind].uphillK);
    const foe = u.target === null || u.target === undefined ? null : units.find((t) => t.id === u.target);
    // The chance a shot of this tank hits its target where both stand now (distance, trees, the target's speed).
    const hit = foe ? `, hit ${Math.round(100 * hitChance({ level }, u, foe))} %` : '';
    const sight = u.target === null || u.target === undefined ? '' : `, target ${u.target} ${u.sight === false ? 'out of sight' : 'in sight'}${hit}`;
    return `#${u.id} ${u.kind} ${Math.abs(u.speed ?? 0).toFixed(2)} m/s, grade ${grade >= 0 ? '+' : ''}${(grade * 100).toFixed(0)} %, x${k.toFixed(2)}${sight}`;
  };
  // The debug panel opens with ?debug at load, or from the sheet's Developer row.
  // While the panel is open every frame is drawn, so the frame rate on screen is real; closed,
  // the game draws only when something asks for a frame again.
  const setPanel = (on) => {
    if (on && !panel) {
      panel = createDebugPanel({
        quality, preset: preset.name, presetSource: preset.source, grid,
        onGrid: setGrid, onQuality: reloadWithQuality, onPreset: reloadWithPreset, onClose: () => setPanel(false),
      });
    }
    panelOpen = on;
    if (panel) panel.element.hidden = !on;
    requestRender();
  };
  // The menu button (top left) opens the settings sheet (ui/settings_sheet.js).
  const sheet = createSettingsSheet({
    settings: { getSetting, setSetting, onSettingChange }, preset,
    onPreset: reloadWithPreset, onDeveloper: () => setPanel(!panelOpen), developerOpen: () => panelOpen,
    developer: developerVisible(params), // J08h: only in a test build
  });
  // [Leave match] (task 13, #176) in the sheet's footer, in every mode, with a confirmation; back to the hangar (the journey).
  // Online: while this page holds a seat. Sandbox (also ?vsbot): always (the match runs in this page); leaving
  // loads the normal start page, the same path without ?sandbox / ?vsbot / ?level (replace: Back does not return to the match).
  const leaveSource = sandbox
    ? { seated: () => true, leave: () => { location.replace(new URL('.', location.href).pathname); return 'sent'; } }
    : play?.leave ? { seated: () => play.seated, leave: () => play.leave() } : null;
  let leaveApi = null, lostApi = null; // for back in a battle (below)
  if (!sandbox && play?.onLobbyChange) { // J08j: a lost connection in a running battle. The journey's hangar; without the journey the page watches until the next welcome.
    const lost = lostApi = createLostConnection({
      hangar: !!host,
      toHangar: () => {
        if (host?.toHangar) { host.toHangar(); return; }
        play.goAway(); // without the journey: watching, until the next welcome puts the battle back
      },
    });
    play.onLobbyChange(() => {
      const running = play.seated && play.lobbyState === 'playing';
      if (running && play.connected) warmSteel(); // the question of J08j must not wait for a picture it cannot fetch
      lost.set(play.connected || !running);
      back?.sync();
    });
  }
  if (androidGuide) { // the guide itself is made early (top of the file); this is its way back in
    const getApp = document.createElement('button');
    getApp.type = 'button';
    getApp.className = 'sheet-action';
    const getAppLabel = document.createElement('span');
    getAppLabel.className = 'sheet-label';
    getAppLabel.textContent = 'Get the Android app';
    getApp.append(getAppLabel);
    getApp.addEventListener('click', () => { sheet.close(); androidGuide.open(); });
    sheet.addRow(getApp);
  }
  const hintRows = makeHintRows({ settings: { getSetting, setSetting }, hints, howToPlay, closeSheet: () => sheet.close(), emotes: !!host?.emotes });
  for (const row of hintRows.rows) sheet.addRow(row);
  sheet.onOpen(hintRows.refresh);
  if (leaveSource) { // J08h / J08i: under the hint rows, in the Game tab; the question is over the battle (the sentence about parts: only in the journey)
    const leaveRow = leaveApi = createLeaveRow({ ...leaveSource, closeSheet: () => sheet.close(), parts: !!host });
    sheet.addRow(leaveRow.element, { wide: true, footer: true }); // pinned under every tab: with 59 px insets all round it is never pushed off the screen
    sheet.onOpen(leaveRow.refresh);
    if (!sandbox) play.onLobbyChange?.(leaveRow.sync); // a seat lost while the question is up closes it at once
  }
  // Back, the browser's back and Escape in a battle open the question of J08i; again, or Stay, closes it (ui/battle_back.js).
  const inBattle = () => !!leaveApi && !host?.parked && (sandbox || (play.seated && !play.away && play.lobbyState === 'playing'));
  const back = leaveApi ? createBattleBack({
    history: pageHistory(), doc: document, running: inBattle, asking: () => leaveApi.isAsking(), ask: () => leaveApi.ask(), stay: () => leaveApi.stay(),
    blocked: () => sheet.isOpen() || howToPlay.isOpen(), modal: () => !!lostApi?.visible,
  }) : null;
  if (sandbox) back?.sync(); // the sandbox and ?vsbot battle runs from the start: back opens the question there too
  onSettingChange((key, value) => {
    if (key === 'unitSymbols') { play?.symbols?.setEnabled(value); requestRender(); return; } // #260: at once
    if (key === 'rangeCircles') { showRangeCircles(value); requestRender(); return; } // #524: at once
    if (key !== 'showFps') return;
    hud.element.hidden = !readoutOn();
    marks?.measure(); // the frame-rate line is a keep-out
    hudTime = 0; // shown with a fresh reading at the next frame
    requestRender();
  });
  // A quality layer is read once, when the scene is built, so changing one reloads the page:
  // same level and grid, the camera where it is now, the panel open. The browser revalidates
  // its cached files, so the reload costs little. ?q holds the layers that differ from the
  // active preset (compared with the preset, so a button whose level is the global default
  // but not the preset's still sticks).
  function reloadWithQuality(name, value) {
    const next = new URLSearchParams(location.search);
    const q = formatQuality({ ...quality, [name]: value }, PRESETS[preset.name]);
    if (q) next.set('q', q); else next.delete('q');
    reload(next);
  }
  // Another preset: remembered on this device and the page reloaded without ?q (a preset is a
  // whole set of levels) and without ?preset, so the remembered choice is what counts from now
  // on; only when the browser cannot store it does ?preset carry it. 'auto' (the sheet's Auto)
  // forgets the remembered choice: the device picks again.
  function reloadWithPreset(name) {
    const next = new URLSearchParams(location.search);
    next.delete('q');
    if (name === 'auto') { storePreset(null); storeAutoTextures(null); next.delete('preset'); }
    else if (storePreset(name)) next.delete('preset'); else next.set('preset', name);
    reload(next);
  }
  function reload(next) {
    host?.beforeReload?.(); // the journey (#279): a reload in a battle goes straight back into it
    next.set('view', `${rig.focus.x.toFixed(1)},${rig.focus.z.toFixed(1)},${rig.viewWidth.toFixed(1)}`);
    if (panelOpen) next.set('debug', ''); // the panel stays open across the reload
    location.search = next.toString().replace(/=(?=&|$)/g, '');
  }
  if (debug) setPanel(true);

  if (debug) {
    window.wolfram = window.tanky = { // the old name for branches and tools from before #477
      renderer: stage.renderer, scene: stage.scene, camera: rig.camera, level, terrain, decals, props, detail, stage, rig, water, wear,
      effects, bases, render: requestRender, setGrid, setPanel, quality, preset, resolution, meter, hud, sandbox: play,
      gestures, // issue #265: wolfram.gestures.pointerDown / pointerUp drive a real tap (the screenshots of the Dragonfly trial)
      frameCap, // #117: frameCap.hz (the measured display rate, 0 until known), frameCap.divisor (draws every n-th display frame)
      cues, // cues.fire(name): any interface cue (sound and haptic)
      hints, howToPlay, // hints.event('select' | 'move' | 'attack' | 'refused' | 'selectMany'), hints.reset(); howToPlay.open()
      awareness: { // edge markers (ui/awareness.js): a source at a world point for screenshots, and the camera glide
        model: awareness, glideTo,
        inject(kind, x, z, seconds) { awareness.inject(kind, x, z, performance.now() / 1000, seconds); requestRender(); },
      },
      // the match moments (ui/moments.js): moments.state the model's last {line, name, seq, target}; the opening,
      // turn lines and end card come from the match itself (sandbox: wolfram.sandbox.rematch / place / skip / setSide)
      moments: { get state() { return play.hud?.moments ?? null; }, alert: (x, z, o) => { play.hud?.alert(x, z, o); requestRender(); } },
      audio, // audio.voices: one-shots playing now; audio.play(name, {x, z}?): any sound by name
      soundscape, // soundscape.levels (sea, wind, bed), soundscape.slots.slots (the engine voices)
      // Test hook: n synthetic frame times through the same path as real continuous frames.
      feedFrames(ms, n = 1) { for (let i = 0; i < n; i++) frameTime(ms); return stage.renderer.getPixelRatio(); },
    };
  }
  // Shader prewarm (render/prewarm.js, #117): every program the match can need, compiled and checked now behind the loading
  // screen (nothing is seen of it): the hidden effects, the terrain's placement variants, what rises, comes and falls later.
  rig.update();
  let prewarm = null; // the last one: {ms, programs}
  let stickers = null; // the atlas of the players' stickers (below)
  const prepare = () => {
    unready = false;
    if (params.get('prewarm') !== 'off') {
      try { // a failed prewarm never stops the game: the programs then compile at first use, as before #117
        const t0 = performance.now(), battle = play?.prewarm();
        prewarm = prewarmPrograms(stage.renderer, stage.scene, rig.camera, {
          target: effects ? effects.sceneTarget : null,
          passes: effects?.passes,
          variants: terrain.prewarmVariants,
          roots: [play?.tanks?.prewarmRoot?.(), props.prewarmRoot?.(), bases.prewarmRoot()].filter(Boolean), // stand-ins: tanks, outline; a felled pine; the ruin of an HQ
          textures: [...bases.prewarmTextures(), ...(battle?.textures ?? []), ...(play?.combat?.prewarmTextures ?? []), stickers].filter(Boolean),
          once: [...(battle?.once ?? []), ...bases.prewarmOnce()], // shells, explosions, smoke, wreckage, drones, every building as it rises, the HQ and its ruin, a unit
        });
        play?.symbols?.prewarm();
        prewarm.ms = performance.now() - t0; // the whole of it, the stand-ins and pieces too (the speed record's start.prepare)
      } catch (err) {
        console.warn(`shader prewarm failed: ${err?.message ?? err}`);
      } finally {
        stage.invalidateShadow(); // the cached sun map holds only the stand-ins now (prewarm.js drawOnce), also when it failed halfway
      }
    }
    if (debug) window.wolfram.prewarm = prewarm;
  };
  // #415: the stand-ins are made from the buildings' models; a journey battle wears the players' stickers, whose atlas
  // would else go to the graphics card in its first frame. No frame is drawn while this waits (firstFrameOk). A file that
  // does not come holds the battle up for 4 seconds at most: what it is for is then made ready at its first use, as before,
  // and for the next battle once it has come (warm()).
  const looks = host && import('./render/battle_looks.js').then((m) => m.loadStickers()).then((t) => { stickers = t; }, () => {});
  const files = Promise.all([play?.structView?.ready, looks]).then(() => true);
  const inTime = await Promise.race([files, new Promise((r) => { setTimeout(r, 4000); })]);
  prepare();
  firstFrameOk = true;
  if (!inTime) files.then(() => { late = true; });
  requestRender();
  return host && {
    /** Draws again: everything the hangar set on the shared renderer and the shared uniforms is the battle's again. */
    enter() {
      stage.claim();
      play.tanks.claim();
      stage.renderer.setPixelRatio(resolution.ratio);
      lastFrameAt = chainAt = 0;
      onResize();
      if (unready) prepare(); // the context was lost behind the hangar
      back?.sync(); // the guard of back in a battle (ui/battle_back.js) is made when the battle takes the screen
    },
    /** One frame while parked, under the journey's J07 (#279): the battle's view with its shadow maps, so that the first frame of the battle is not late. */
    warm() { unready ||= late; late = false; this.enter(); rig.update(); lookAround(); draw(); speed?.readDevice(); },
    beside,
    /** The battle as a crash report wants it (#464): asked only when something went wrong. */
    look: () => (play ? { t: play.matchTime ?? 0, units: play.units?.length ?? 0 } : null),
    /** Stops drawing (the host has set `parked`) and goes silent. */
    park() {
      speed?.flush(); // #384: a battle that was left, or looked at after its end
      bound = fallen = ended = null;
      resultCamera.close();
      delete document.documentElement.dataset.battle;
      play.combat.embers(false);
      clearInterval(soundTimer); soundTimer = 0;
      soundscape.quiet();
      sheet.close();
      emoteBar?.close();
      back?.sync(); // no battle on screen: the guard of back goes
    },
    /** For tests and measurements. */
    play, stage, rig, resolution,
  };
}

/**
 * The small readout at the top right, two lines:
 *   "58 fps 17.2 ms · 1.5x · medium": frame rate, time per frame, the pixel ratio the game draws at (drawing-buffer
 *     pixels per CSS pixel; adaptive resolution lowers it when frames are slow) and the quality preset;
 *   "350 m · trees imp · rocks far · units far" (#211): the camera's distance to the focus and the level of detail a
 *     tree, rock or unit at that distance shows (props_layout.js lodLevelsAt). It catches no taps.
 * Hidden unless the "Show frame rate" setting is on or the address has ?debug.
 * Before the first continuously drawn frames the frame rate is a dash.
 */
function createFpsReadout() {
  const el = document.createElement('div');
  el.id = 'hud';
  el.hidden = true;
  el.setAttribute('aria-hidden', 'true');
  document.body.appendChild(el);
  return {
    element: el,
    set({ fps, ms, ratio, preset, distance, lod }) {
      const rate = ms > 0 ? `${fps.toFixed(0)} fps ${ms.toFixed(1)} ms` : '\u2013 fps';
      const view = lod ? `\n${distance.toFixed(0)} m \u00b7 trees ${lod.trees} \u00b7 rocks ${lod.rocks} \u00b7 units ${lod.units}${lod.units3 ? ` \u00b7 3-level units ${lod.units3}` : ''}` : '';
      el.textContent = `${rate} \u00b7 ${+ratio.toFixed(2)}x \u00b7 ${preset}${view}`;
    },
  };
}

/**
 * The painted ground layers and the decal atlas at the sizes of `level` (textures:high or
 * medium), as ASTC when `astc` (compression:astc on a GPU that has it; the medium size), else
 * as JPG/PNG; a failed ASTC load falls back to the JPG/PNG. {ground, atlas, line: what loaded and
 * its GPU memory, for the console and the debug panel}; {ground: null, atlas: null} when neither loads.
 */
async function loadArt(level, astc = false) {
  const mb = (n) => (n / 1048576).toFixed(1);
  const line = (kind, ground, atlas) => `${kind}, ground ${ground.size} ${mb(textureBytes(ground))} MB + atlas ${atlas.size} ${mb(textureBytes(atlas))} MB on the GPU`;
  if (astc) {
    try {
      const [ground, atlas] = await Promise.all([loadGroundTexturesAstc(), loadDecalAtlasAstc()]);
      return { ground, atlas, line: line(`ASTC ${ground.compressed.blockX}x${ground.compressed.blockY}`, ground, atlas) };
    } catch (err) {
      console.warn(`Compressed textures not available, the JPG/PNG are used: ${err.message || err}`);
      progress.settle('ground'); // the compressed files it gave up on; the JPG/PNG count as they start
    }
  }
  try {
    const [ground, atlas] = await Promise.all([
      loadGroundTextures(undefined, TEXTURE_SIZES[level]), loadDecalAtlas(undefined, ATLAS_SIZES[level]),
    ]);
    return { ground, atlas, line: line('JPG/PNG', ground, atlas) };
  } catch (err) {
    console.warn(`Painted ground not available, flat colours are used: ${err.message || err}`);
    progress.settle('ground'); // the loading bar does not wait for the files it gave up on
    return { ground: null, atlas: null, line: 'flat colours (the painted ground did not load)' };
  }
}

/** Average height of the land (above the water): the camera's focus height at wide zoom (camera_rig.js). */
function meanLandHeight(level) {
  let sum = 0, n = 0;
  for (const v of level.height.data) if (v > WATER_LEVEL) { sum += v; n++; }
  return n ? sum / n : 0;
}

/** `fallback` {x, z, width}: the view without a valid ?view, before the level's own (the sandbox's tanks). */
function applyViewParam(rig, level, view, fallback = null) {
  const parts = view ? view.split(',').map(Number) : [];
  if (view === 'overview') {
    rig.viewWidth = rig.maxViewWidth;
    // The focus starts at the centre of the level, which is what the overview fits.
  } else if (parts.length === 3 && parts.every(Number.isFinite) && parts[2] > 0) {
    [rig.focus.x, rig.focus.z, rig.viewWidth] = parts;
  } else { // no view, or one that is not three numbers: the level's opening view, else the bay base
    if (view) console.warn(`?view=: "${view}" is not "overview" or x,z,width; the default view is used`);
    if (fallback) {
      rig.focus.x = fallback.x;
      rig.focus.z = fallback.z;
      rig.viewWidth = fallback.width;
    } else if (level.view) {
      rig.focus.x = level.view.x;
      rig.focus.z = level.view.z;
      rig.viewWidth = level.view.width;
    } else {
      const start = level.bases.find((b) => b.kind === 'bay') ?? level.bases[0];
      rig.focus.x = start.x;
      rig.focus.z = start.z;
    }
  }
  rig.update();
}

/** The models `names` (the tanks', tank_view.js tankModelNames; the bases', base_view.js): Map(name -> model|null); the views warn about a missing one. */
async function loadModels(names) {
  const models = await Promise.all(names.map(loadKitModel));
  return new Map(names.map((n, i) => [n, models[i]]));
}

/**
 * ?sandbox: a duel on `level` run in this page (both HQs stand from the start, issue #294), its tanks, scorch and combat drawn, and the
 * player's selection and orders (see the header). frame(time, view, camera, size) once per
 * drawn frame steps the match on its fixed-step clock while matchBusy says so, and draws;
 * busy() says whether the page must keep drawing. play.hud and play.bars (set by the caller)
 * are the match HUD and the health bars.
 */
function createSandbox(level, stage, terrain, models, wear, presetName, audio, cues, hints, bases, alertInView) {
  let nav = buildNavGrid(level); // the match changes it (buildings and felled trees)
  // issue #265: the sandbox sells the kinds on trial (the Dragonfly and its Airbase); ?dragonfly starts from the trial scene (sim/air_trial.js)
  const newMatch = () => { const m = createMatch(level, nav, { mode: 'duel', trial: true }); if (params.has('dragonfly')) setupTrial(m); return m; };
  let match = newMatch();
  const seenUnits = new Map(); // id -> {kind, side} of every unit of this match: a Condor's truck may be gone when its drone lands (the battle log, #375)
  let seenOf = null;
  const known = () => {
    if (seenOf !== match) { seenOf = match; seenUnits.clear(); }
    for (const t of match.tanks) if (!seenUnits.has(t.id)) seenUnits.set(t.id, { kind: t.kind, side: t.side });
    return seenUnits;
  };
  const tanks = createTankView(stage, level, models, { terrain, buildings: () => match.structures ?? [], preset: presetName });
  stage.scene.add(tanks.group);
  const spray = createSprayView(level, nav); // reads the mud only, which a match never changes
  stage.scene.add(spray.points);
  // A shooter's kind for its flash, its shell and its gun's sound: the tank with that id (a loop, nothing allocated).
  const knownKind = (id) => {
    for (const t of match.tanks) if (t.id === id) return t.kind;
    for (const s of match.structures ?? []) if (s.id === id) return s.kind; // a turret's shot (story 05)
    return undefined;
  };
  const kindOf = (id) => knownKind(id) ?? 'light';
  const combat = createCombatView(stage, level, { terrain, wear, kindOf: knownKind, preset: presetName, partsOf: tanks.wreckParts });
  stage.scene.add(combat.group);
  const beamList = []; // the Geckos' beams drawn this frame (#349)
  const condorMarks = createCondorMarks(level, terrain.uniforms); // a Condor's reach, route and target (#375)
  stage.scene.add(condorMarks.group);
  const strikeMarks = createStrikeMarks(terrain.uniforms); // a Vulture's strips (#437)
  stage.scene.add(strikeMarks.group);
  const contactMarks = createContactMarks(level); // what an Owl's radar finds, and the enemy's Owl (#390)
  stage.scene.add(contactMarks.group);
  const selection = createSelection({ hitRadiusPx: HIT_RADIUS_PX, doubleTapMs: DOUBLE_TAP_MS });
  // Buildings (story 09, the HQ extensions of #295): the same build flow as online, on this match (ui/sandbox_build.js).
  const structView = createStructureView(level, stage, terrain);
  stage.scene.add(structView.group);
  // The Dragonfly trial (issue #265): its stand-in look and its Airbases' fittings (render/air_view.js); tank_view.js never gets a flying unit.
  const air = createAirView(stage, level);
  stage.scene.add(air.group);
  // The Kestrel's drones in the air (issue #263): one instanced mesh, fed every frame from match.drones ({x, y, z, heading, side, dive}; none until the sim has them).
  const drones = createDroneView(stage, models), droneList = [], dronePool = [];
  const aircraft = createAirstrikeView(stage, models, (x, z) => sampleHeight(level, x, z)), flightList = [], flightPool = []; // the Vultures (#437)
  const flyers = []; // the flying units drawn this frame, reused
  const centreOf = (id) => air.centreOf(id) ?? tanks.centreOf(id);
  const lengthOf = (id) => air.lengthOf(id) ?? tanks.lengthOf(id);
  const powerNow = createPowerSampler(), opening = createOpening(); // the power readout and the opening hints' state
  let scorchShown = -1; // the length of match.scorch last handed to the combat view (issue #294: scorch marks, no wrecks)
  const build = createSandboxBuild({ level, structView, cues, match: () => match, side: () => side, wake: () => wake(), selection, showSelection: () => showSelection(), remembered: () => memory.structures });
  // Fog of war (sim/vision.js): the enemy tanks outside the player's vision are not drawn, heard or told
  // of (the server does the same online). `shown` is the tanks to draw this frame (enemies fade, unit_fade.js).
  const fade = createUnitFade();
  tanks.setFade(fade.alphaOf);
  let shown = match.tanks;
  const isSeen = (u) => seesTank(match, side, u); // a revealed Scorpion too (story 01)
  const shellsSeen = []; // the shells in flight the player may see, reused every frame
  const tanksSeen = []; // the tanks the player may see, reused every frame (hurt smoke)
  const yard = { side: 0, build: null }; // bases.update: the own HQ's build record
  // ?vsbot (the ?admin test start): the page gets a random side, the computer the other (the plain sandbox keeps west)
  let side = botMod && Math.random() < 0.5 ? 1 : 0;
  // Fog memory (story 14, sim/fog_memory.js): what the page's side last saw under the fog, as the server keeps it online.
  let memory = createFogMemory(side);
  const drawn = []; // the tanks to draw: `shown` and the remembered enemies, reused every frame
  let driver = null;
  const newDriver = () => { driver = botMod ? botMod.createBotDriver(botMod.createBot(1 - side, { seed: (Math.random() * 2 ** 32) >>> 0, difficulty: params.get('difficulty') ?? undefined })) : null; };
  newDriver();
  const stepBot = (m) => { if (m.result) { stepAftermath(m); return; } driver?.step(m); stepMatch(m); }; // after the result the battle plays on for a few seconds (#355)
  /** Nothing moves any more: the match is decided and the seconds after it are over. */
  const atRest = () => !!match.result && !aftermathBusy(match);
  let clock = createClock(stepBot);
  let awake = false; // the match steps
  let lastAt = 0; // rAF time of the previous ticking frame; 0 while nothing ticks, so waking starts without a jump
  let alpha = 1;
  const still = { since: 0 }; // match time since which no tank's pose has changed (sim/stepping.js)
  const barItems = Array.from({ length: BAR_MAX }, () => ({ x: 0, y: 0, fill: 1, tone: 'ok', rank: 0, bar: true }));
  const selUnits = []; // the selected tanks, for the options bar, reused every frame
  const routeUnits = []; // the selected tanks whose routes are drawn, reused every frame
  const hudArgs = { time: 0, side: 0, result: null, stats: null, score: null, lead: null, hq: [null, null], hqHit: false, buildingHit: null, news: null }; // reused every frame
  const buyArgs = { money: 0, rate: 0, side: 0, units: null, build: {}, levels: null, menu: null, status: '', options: [] }; // reused every frame
  const doors = new Map(); // the garage doors wanted open (doors.js doorWanted), reused every frame

  // A duel steps until its result and the seconds after it; a match in mode 'sandbox' (not what ?sandbox starts any
  // more, kept for tests through wolfram) while a tank moves, with a safety net (sim/stepping.js).
  // First-match hints (ui/hints.js): on while the duel runs; the model is fed once per frame.
  let hinting = false;
  const hintSelect = (ids) => { if (ids.length) hints.event(ids.length === 1 ? 'select' : 'selectMany'); };
  function hintFrame(now, view) {
    const on = !match.result;
    if (on !== hinting) { hinting = on; if (on) { opening.reset(); hints.start(); } else hints.stop(); }
    if (on && hints.busy) {
      const ground = groundEvent(match.tanks, side, level); // no sight, or up a hill
      if (ground) hints.event(ground);
      const g = opening.update({ units: match.tanks, structures: build.known, side, build: buyArgs.build, selected: selection.has, hqNet: (powerNow.read(match, side, match.time), powerNow.hq), owl: owl.guide });
      hints.frame(now, selection.count(), enemyInView(shown, side, view), match.time, g);
    }
  }
  const live = (s) => match.tanks.filter((t) => t.hp > 0 && t.side === s);
  const showSelection = () => tanks.setSelection(selection.ids());
  tanks.update(match.tanks, 1);

  const wake = () => { awake = true; stillAt(match, still); };
  if (matchBusy(match)) wake(); // a duel's clock runs from the start

  const _p = { x: 0, y: 0, z: 0 }, _s = { x: 0, y: 0, r: 0, onScreen: false };
  /** The health bars over damaged tanks and buildings, at their screen positions. */
  function drawBars(camera, size) {
    if (!play.bars) return;
    if (match.result) { play.bars.update(barItems, 0); return; } // decided: the picture is the explosion's
    let n = 0;
    build.barsInto((k) => { // placed buildings first, as online
      if (n >= BAR_MAX) return null;
      _p.x = k.x; _p.y = sampleHeight(level, k.x, k.z) + k.height + 2; _p.z = k.z;
      if (!projectInto(camera, _p, size, _s) || !_s.onScreen) return null;
      const it = barItems[n++];
      it.x = _s.x; it.y = _s.y; it.rank = 0; it.bar = true; it.fuel = null; it.fuelLow = false; // the slot may have held a ranked unit's (issue #169)
      return it;
    });
    for (const u of match.tanks) {
      if (n >= BAR_MAX) break;
      const it = barItems[n];
      it.progress = null; it.wide = false; it.tag = null; // the slot may have held a building's
      it.fuel = null; it.fuelLow = false;
      it.tag = hiddenTag(u, side, u.revealUntil > match.time); // issue #262: an own Viper set up and not revealed by a shot shows "Hidden", also at full health
      if (!unitBarInto(u, it) && !isAir(u.kind) && !it.tag) continue; // fill, tone and rank (issue #169) straight into the slot
      if (isAir(u.kind)) { it.fuel = fuelShare(u); it.fuelLow = !!u.low; it.bar = true; } // issue #265: a helicopter always shows its health and its fuel
      if (!isSeen(u)) continue; // a unit in the fog (its ghost or fade may still be drawn): no bar, no chevrons, as online
      const c = centreOf(u.id);
      if (!c) continue;
      _p.x = c.x; _p.y = c.y + (BAR_ABOVE[u.kind] ?? BAR_ABOVE.light); _p.z = c.z;
      if (!projectInto(camera, _p, size, _s) || !_s.onScreen) continue;
      it.x = _s.x; it.y = _s.y;
      n++;
    }
    play.bars.update(barItems, n);
    if (play.symbols?.live) { _symCamera = camera; _symSize = size; play.symbols.draw(match.tanks, isSeen, symbolPlace); } // #260: the seen units only, also those without a bar
  }
  let _symCamera = null, _symSize = null;
  /** The bar's screen point of unit `u` for the unit symbols (the same point the bar uses, so they share its place). */
  const symbolPlace = (u, o) => {
    const c = centreOf(u.id);
    if (!c) return false;
    _p.x = c.x; _p.y = c.y + (BAR_ABOVE[u.kind] ?? BAR_ABOVE.light); _p.z = c.z;
    if (!projectInto(_symCamera, _p, _symSize, _s) || !_s.onScreen) return false;
    o.x = _s.x; o.y = _s.y;
    return true;
  };

  // The Condor's button and plan (#375, ui/condor.js), as online.
  const condor = createCondor({
    level, visible: (x, z) => maySeePlace(match, side, x, z), launch: (o) => play.launch(o), load: (id) => play.load(id), front: (own) => baseOf(level, 1 - own), cue: (name) => cues.fire(name), notice: (text) => hints.event('refusal', text), refusedAt: tanks.showOrder,
  });
  // The Vulture's button and strip (#437, ui/vulture.js), as online.
  const vulture = createVulture({
    level, visible: (x, z) => maySeePlace(match, side, x, z), send: (o) => play.strike(o), stripFor: (f) => (stripLive(f) ? f.strip : null), cue: (name) => cues.fire(name), notice: build.flash,
  });
  // The Kestrel's button, its taps and its marks (#396, #397, ui/kestrel.js), as online.
  const kestrel = createKestrel({
    send: (o) => play.drone(o), load: (id) => play.load(id), ready: (t) => readyOf(match, t), empty: (t) => emptyOf(match, t), front: (own) => baseOf(level, 1 - own), cue: (name) => cues.fire(name), notice: (text) => hints.event('refusal', text), refusedAt: tanks.showOrder,
  });
  tanks.showAims(kestrel.aims);
  // The Owl's contacts, the order on one and what the small map shows (#390, ui/owl.js), as online.
  const owl = createOwl({
    level, send(ids, x, z) { const r = orderContact(match, side, ids, x, z); if (r.ok) wake(); return r; }, busy: (v) => launcherBusy(match, v), cue: (name) => cues.fire(name), say: (text) => hints.event('line', text), tapped: () => hints.event('target'),
  });
  tanks.setReach(owl.reachOf);
  /** What the side sees now under `id`: a unit, or a building it knows. */
  const seenFoe = (id) => { if (isBuildingId(id)) { const k = build.known.find((s) => s.id === id && !s.ruin); return k && { building: true, x: k.x, z: k.z, length: k.length, width: k.width }; } const t = match.tanks.find((u) => u.id === id && u.hp > 0); return t && seesTank(match, side, t) ? t : undefined; };
  const play = {
    condor, kestrel, owl, vulture, isSeen,
    launchDock: null, // the cross and the tick (main.js sets it: ui/launch_dock.js)
    get match() { return match; },
    get nav() { return nav; },
    tanks, structView, aircraft, selection, wear, spray, combat,
    /** As online_game.js prewarm (#415). */
    prewarm() {
      return {
        once: [combat.group, combat.prewarmPieces(tanks.kinds), ...drones.prewarm(), ...aircraft.prewarm(), condorMarks.group, strikeMarks.group, contactMarks.group, ...structView.prewarm(), ...tanks.prewarmOnce()].filter(Boolean),
        textures: [...tanks.prewarmTextures(), ...aircraft.prewarmTextures(), ...structView.prewarmTextures()],
      };
    },
    hud: null,
    bars: null,
    symbols: null, // the unit symbols when zoomed out (main.js sets them, #260)
    buyPanel: null, // money and the building menu (main.js sets it)
    buildMode: null, // the build sheet and placement (main.js sets it, as online)
    /** The buildings the page's side knows of (the fog, the edge markers). */
    get structures() { return build.known; },
    /** Opens the menu of the own building `which` or closes it (null), story 15. */
    openMenu(which) { build.openMenu(which); },
    buildPick(kind) { build.pick(kind); },
    powerHud: null, // the power readout (main.js sets it: ui/mule_hud.js createPowerHud)
    buildConfirm() { return build.confirm(); },
    buildCancel() { build.cancel(); },
    buildTurn() { build.turn(); },
    placeSwallow: (x, y, now) => build.placeSwallow(x, y, now),
    placeAt: (x, z, dir) => build.placeAt(x, z, dir),
    get ghost() { return build.ghost; },
    placeDown: (x, y) => build.placeDown(x, y),
    placeMove: (x, y) => build.placeMove(x, y),
    placeUp: () => build.placeUp(),
    set env(e) { build.env = e; },
    /** The match events drained in the last frame (oldest first), and an optional listener for them. */
    events: [],
    onEvents: null,
    get side() { return side; },
    get awake() { return awake; },
    /** The live tanks for the engine sounds (the soundscape): null once nothing moves any more. */
    get engineUnits() { return atRest() ? null : shown; },
    /** What this side is shown, for the Condors' sounds (#375): the units (none that only fades away) and the drones in the air. */
    inSight: { units: tanksSeen, drones: droneList, flights: flightList },
    /** For the edge markers (main.js markFrame): the tanks and the side to mark for (null after the result). */
    get units() { return match.tanks; },
    get markSide() { return match.result ? null : side; },
    get logSide() { return side; },
    /** For the battle log: the match seconds elapsed, and a unit's kind and side by id (also once it is gone; undefined: never there). */
    get matchTime() { return shownTime(match); },
    unitKind(id) { return known().get(id)?.kind; },
    unitSide(id) { return known().get(id)?.side; },
    /** Mean position of the side's live tanks, or null. */
    centroid(s) {
      const ts = live(s);
      if (!ts.length) return null;
      return { x: ts.reduce((a, t) => a + t.x, 0) / ts.length, z: ts.reduce((a, t) => a + t.z, 0) / ts.length };
    },
    /** The opening view: the page's own side's tanks. */
    startView() {
      const c = play.centroid(side);
      return c ? { ...c, width: SANDBOX_VIEW_WIDTH } : null;
    },
    /** True while the page must keep drawing: the match steps, an order's ring fades, spray or smoke is in the air. */
    busy() { return awake || combat.filming || tanks.animating || air.animating || drones.animating || aircraft.animating || spray.active || bases.animating || fade.fading || structView.animating || !!stage.treesFalling?.(); },
    /** True while only ambient animation (smoke, fire) runs: drawn at ANIM_FPS, not every frame. */
    ambient() { return combat.active; },
    /**
     * One drawn frame at rAF `time`: step the match (when awake), draw the new track stamps
     * into the wear map, throw and move the spray, hand the events to the combat view, and
     * draw the tanks, scorch, shells, effects, ring, HUD and bars; `view` {x, z, radius},
     * `size` {width, height} CSS px.
     */
    frame(time, view, camera, size) {
      let dt = 0;
      if (awake || spray.active || combat.active) {
        dt = lastAt ? (time - lastAt) / 1000 : 0;
        lastAt = time;
      }
      if (awake) alpha = clock.advance(match, dt);
      wear.stampNew(memory.tracks);
      spray.update(awake ? shown.filter((u) => !isAir(u.kind)) : [], dt, stage.renderer.getDrawingBufferSize(_size).y, camera);
      // The events of this frame's steps, all of them even from the deciding step (shots,
      // destructions and 'ended' together): to the combat view and the sound, then kept for the caller in
      // play.events and passed to play.onEvents.
      play.events = drainEvents(match);
      if (!match.result) { // what the fog hides does not show (an in-place filter)
        let k = 0;
        for (const e of play.events) if (eventVisibleTo(match, side, e)) play.events[k++] = maskEvent(match, side, e); // masked as the server does: a hidden killer's id goes (the battle log would name it)
        play.events.length = k;
        memory.update(match);
        for (const e of memory.fresh) play.events.push(e); // craters and soot made in the fog, seen now
        memory.settle();
      } else {
        memory.update(match); memory.settle(); // the tracks of what still drives
        if (selection.count()) { selection.clear(); showSelection(); } // no orders any more
      }
      const news = told(play.events); // without what happened after the result
      if (play.events.length) {
        combat.onEvents(play.events, shownTime(match));
        tanks.onHits(play.events);
        bases.onEvents(play.events); // an HQ's shot snaps its launcher onto the target and kicks it
        structView.onEvents(play.events); // a turret's shot kicks its head (story 05)
        audio.onEvents(play.events, kindOf);
        cues.onEvents(news, side);
        if (play.onEvents) play.onEvents(play.events);
      }
      routeUnits.length = 0;
      for (const t of match.tanks) if (selection.has(t.id)) routeUnits.push(t);
      tanks.showRoutes(routeUnits);
      shown = fade.update(match.tanks, match.result ? null : side, dt, isSeen, play.events);
      drawn.length = 0;
      flyers.length = 0;
      for (const u of shown) if (isAir(u.kind)) flyers.push(u); else drawn.push(u);
      if (!match.result) for (const g of memory.ghosts) if (!isAir(g.kind)) drawn.push(g); // drawn only, never tapped or counted
      dronesShown(match, match.result ? null : side, alpha, droneList, dronePool, visibleTo);
      kestrel.frame(match.tanks, match.result ? null : side, waitingOf(match, side), droneList, memory.ghosts, seenFoe);
      owl.frame({ units: match.tanks, side: match.result ? null : side, events: play.events, t: match.time - (1 - alpha) * SIM_DT, selected: selection.has });
      contactMarks.update(owl.look);
      tanks.update(drawn, alpha, view, match.time - (1 - alpha) * SIM_DT);
      air.update(flyers, alpha, dt, selection.has, build.known, match);
      if (play.strikes) {
        condor.frame(match.tanks, match.result ? null : side, match.drones); known();
        if (play.strikes.update('condor', condor.button(match.money[side]))) play.barChanged = true;
        vulture.frame(match.result ? null : side, strikeFill(match, side), match.flights);
        if (play.strikes.update('vulture', vulture.button(match.loadouts?.[side] ?? null))) play.barChanged = true;
        if (play.launchDock.set(condor.plan ? 'condor' : vulture.plan ? 'vulture' : null)) play.barChanged = true;
        condorMarks.update(condor.look);
        strikeMarks.update(vulture.look);
        for (const e of news) if (e.type === 'launchDropped' && e.side === side) condor.dropped(); else if (e.type === 'droneDropped' && e.side === side) kestrel.refused(e.reason);
        if (play.strikes.update('drone', kestrel.button(match.money[side]))) play.barChanged = true; // an edge-marker keep-out changed (markFrame)
      }
      play.inSight.drones = droneList;
      drones.update(play.inSight.drones, time / 1000); // the fog as online (issue #263)
      if (atRest()) flightList.length = 0; else flightsShown(match, alpha, flightList, flightPool); // to both sides, also over the fog
      aircraft.update(flightList, time / 1000, dt, camera);
      const marks = match.result ? match.scorch : memory.scorch; // the side's own set (fog_memory.js scorch, #296), all after the result: as online
      if (marks.length !== scorchShown) { scorchShown = marks.length; combat.syncScorch(marks); } // whole (the ledger stamps each mark once)
      build.frame(dt, play.buildMode, doorWanted(shown, doors), shown); // the buildings, placement mode (its screen is play.env), the sheet
      structView.dress(combat, camera); // steam, lamps and falls of the Plants and HQ extensions (issue #234)
      yard.side = side; yard.build = finishedOf(match, side, 'hq')?.build ?? null; // the enemy's queue is not shown, as online
      bases.update(build.known, dt, doors, shown, yard); // shown: fog-filtered, so the launcher only pre-aims at tanks this side sees
      bases.dress(combat); // the fall of an HQ (#255)
      // Shells at the drawn time (the tanks are drawn `alpha` of a step past the previous
      // step); none once nothing moves any more (match.shells then stays frozen for good).
      const rest = atRest(), viewer = match.result ? null : side; // the fog is off after the result
      shellsSeen.length = 0;
      if (!rest) { const byId = tanksById(match); for (const sh of match.shells) if (shellVisibleTo(match, viewer, sh, byId)) shellsSeen.push(sh); } // none of a hidden shooter (#167)
      tanksSeen.length = 0;
      for (const t of match.tanks) if (seesTank(match, viewer, t) && !isAir(t.kind)) tanksSeen.push(t); // no smoke from an enemy in the fog (nor on the ground under a helicopter)
      build.smokeInto(tanksSeen); // and from the damaged buildings the side knows of (as online)
      combat.update(rest ? null : shellsSeen, match.time - (1 - alpha) * SIM_DT, dt, camera, rest || !play.hud ? null : tanksSeen, rest ? null : beamsInto(shown, build.known, (x, z) => sampleHeight(level, x, z), beamList, droneList), rest ? null : droneList, rest ? null : flightList);
      stage.setTreeFalls?.(match.result ? match.felled : memory.felled, match.time - (1 - alpha) * SIM_DT); // felled pines fall at the drawn time (issue #33), the ones this side has seen (fog memory)
      if (play.hud) {
        hudArgs.time = shownTime(match); hudArgs.side = side; hudArgs.result = match.result; hudArgs.stats = match.stats; hudArgs.hqHit = ownHqHit(news, side);
        hudArgs.buildingHit = ownBuildingHit(news, side, build.known); hudArgs.news = workshopNews(news, side);
        if (!(fallAfter(match.result) > 0)) hqLeftInto(hudArgs.hq, build.known); // an HQ that only falls after the result keeps its meter
        hudArgs.attacks = ownAttacks(news, side, build.known, alertInView); // #280
        hudArgs.score = scoreOf(match); hudArgs.lead = leadIn(news); // #356
        if (play.hud.update(hudArgs)) play.barChanged = true;
        hints.hold(play.hud.alerting); // a new hint waits while an attack is announced
        if (play.hud.moments.fired) cues.fire('hq_hit');
        if (play.hud.moments.led) cues.fire('lead');
      }
      if (play.optionsBar) {
        selUnits.length = 0;
        for (const t of match.tanks) if (selection.has(t.id)) selUnits.push(t);
        let note = build.optionsInto(selUnits); // a selected own building: [Upgrade] and its line (story 06)
        const b = selUnits[selUnits.length - 1];
        if (b?.building) note = withPower(note, b, networkOf(match, b)); // issue #234
        if (play.optionsBar.update(selUnits, match.money[side], note)) play.barChanged = true; // its box changed: the edge markers measure it again (markFrame)
      }
      if (play.buyPanel) {
        buyArgs.money = match.money[side]; buyArgs.rate = match.rate[side]; buyArgs.factor = moneyFactor(shownTime(match)); buyArgs.side = side; buyArgs.units = match.tanks; buyArgs.loadout = match.loadouts?.[side] ?? null; // #271: none in the sandbox
        buyArgs.levels = build.levels(); for (const k of PRODUCERS) buyArgs.build[k] = finishedOf(match, side, k)?.build ?? null; // story 06, 11
        buyArgs.menu = build.menu(); build.menuInto(buyArgs); // story 15: the open menu and its header
        const open = buyArgs.menu && finishedOf(match, side, buyArgs.menu);
        if (open && open.kind !== 'hq') buyArgs.status = withPower(buyArgs.status, open, networkOf(match, open)); // the HQ's line is the power sum already
        play.buyPanel.update(buyArgs);
      }
      if (play.powerHud) play.powerHud.update(match.result ? null : powerNow.read(match, side, match.time));
      hintFrame(time, view);
      cues.clock(shownTime(match), match.result, side); // the last minute, and the end phrase
      if (size) drawBars(camera, size);
      if (awake && !keepStepping(match, still)) awake = false;
      if (!awake && !spray.active && !combat.active) lastAt = 0;
    },
    /** After a lost WebGL context: the wear map draws the whole track log again (and the craters). */
    restoreContext() { wear.restampAll(memory.tracks); },
    /**
     * A fresh duel (the end screen's [Rematch]): a new navigation grid (the old one has the
     * buildings in it) and match, the tracks and craters cleared from the wear map, no smoke, no
     * scorch, no selection; the same side keeps the orders.
     */
    rematch() {
      cues.voice?.reset();
      this.strikes?.disarm(); vulture.reset();
      nav = buildNavGrid(level);
      match = newMatch();
      air.reset();
      memory = createFogMemory(side);
      fade.reset();
      newDriver();
      clock = createClock(stepBot);
      selection.clear();
      showSelection();
      owl.reset();
      wear.clear();
      combat.reset();
      scorchShown = -1; combat.syncScorch(memory.scorch);
      tanks.update(match.tanks, 1);
      build.reset(); bases.reset();
      play.events = [];
      alpha = 1;
      lastAt = 0;
      awake = false;
      if (matchBusy(match)) wake();
    },
    /**
     * A tap at (x, y) CSS px at `now` ms. `project(p, radius) -> {x, y, r, onScreen} | null`
     * puts a world point on the screen (r: `radius` metres in px there); `ground` is the point
     * under the tap, or null.
     */
    tap(x, y, now, project, ground) {
      if (build.tapPlace(ground)) return; // placement mode: a tap picks the spot, nothing else
      const foes = match.result ? [] : build.foes(); // enemy buildings: attack targets
      const units = (match.result ? match.tanks : match.tanks.filter((t) => seesTank(match, side, t))).concat(foes); // a tank in the fog cannot be tapped
      const screen = new Map();
      const bScreen = (k) => project({ x: k.x, y: sampleHeight(level, k.x, k.z) + k.height / 2, z: k.z }, Math.max(k.length, k.width) / 2);
      for (const u of units) {
        if (u.building) { screen.set(u.id, partDisc(u, x, y, bScreen)); continue; } // the base: the part of it under the tap
        const p = centreOf(u.id);
        // The hull's middle, and half its length as the tank's radius on screen.
        screen.set(u.id, p ? project({ x: p.x, y: p.y + 1.3, z: p.z }, lengthOf(u.id) / 2) : null);
      }
      const lost = match.result ? [] : kestrel.lost(); // enemies just gone into the fog (#397)
      for (const g of lost) { const p = centreOf(g.id); screen.set(g.id, p ? project({ x: p.x, y: p.y + 1.3, z: p.z }, lengthOf(g.id) / 2) : null); }
      const hitAt = (p) => p && Math.hypot(p.x - x, p.y - y) <= p.r;
      if (!match.result && this.strikes?.tap({ x, y, units, side, screenOf: (u) => screen.get(u.id), ground, lost })) return; // an armed strike button's tap (#378)
      if (build.tapOwn((k) => hitAt(bScreen(k)), units.some((u) => u.side === side && !u.building && hitAt(screen.get(u.id))))) { showSelection(); return; } // an own finished building or the HQ: selected, its menu (story 15)
      const visibleIds = units.filter((u) => screen.get(u.id)?.onScreen).map((u) => u.id);
      const r = selection.tap({ x, y, units, side, screenOf: (u) => screen.get(u.id), visibleIds, ground, now, lost, contact: owl.contactAt(x, y, project) });
      if (!r) return;
      if (r.contact) owl.fire(r.contact); // selected Vipers: a missile at what the radar found (#390)
      if (r.lost) { kestrel.lostTap(r.lost); return; } // selected Kestrels only: the tap meant that enemy
      if (r.select) { showSelection(); cues.select(r.select); hintSelect(r.select); }
      if (r.move) {
        const result = orderMove(match, side, r.move.ids, r.move.x, r.move.z);
        cues.fire(result.ok ? 'move' : 'refused');
        hints.event(result.ok ? 'move' : 'refused');
        tanks.showOrder({ x: r.move.x, z: r.move.z, ok: result.ok });
        if (result.ok) wake();
      }
      if (r.strike) this.drone({ target: r.strike.target, ids: r.strike.ids }); // a selected Kestrel: a drone dives on it (issue #263)
      if (r.attack) {
        // An accepted attack: the amber ring on the target; refused (the match has ended):
        // the red ring under it.
        const result = orderAttack(match, side, r.attack.ids, r.attack.target);
        cues.fire(result.ok ? 'attack' : 'refused');
        hints.event(result.ok ? 'attack' : 'refused');
        if (result.ok) {
          const aim = units.find((u) => u.id === r.attack.target), line = aim && tooCloseText(r.attack.ids, aim, units); // #346: a Viper, Beetle or Heron ordered at a target inside its minimum range
          if (line) hints.event('tooClose', line);
          tanks.showTarget(r.attack.target, aim?.building && ringOf(aim)); // round the whole base (#385)
          wake();
        } else {
          const p = centreOf(r.attack.target), b = foes.find((k) => k.id === r.attack.target);
          if (p || b) tanks.showOrder({ ...(b ? ringOf(b) : { x: p.x, z: p.z }), ok: false });
        }
      }
    },
    /** The options bar's [Deploy] (story 01): the Scorpions `ids` deploy (on) or fold (sim/artillery.js orderDeploy). */
    deploy(ids, on) {
      const result = orderDeploy(match, side, ids, on);
      cues.fire(result.ok ? 'move' : 'refused');
      if (result.ok) wake();
      return result;
    },
    /** A Condor's drone (issue #375): {target} or {x, z}, with a `bend` {x, z}; `ids` the Condors that may send it (sim/bomber.js orderLaunch). */
    launch(o) {
      const result = orderLaunch(match, side, o);
      cues.fire(result.ok ? 'attack' : 'refused');
      if (result.ok) wake(); else if (Number.isFinite(o.x)) tanks.showOrder({ x: o.x, z: o.z, ok: false });
      return result;
    },
    /** A Vulture (issue #437): its strip from (x, z) in the direction `heading` (sim/airstrike.js orderAirstrike). */
    strike(o) {
      const result = orderAirstrike(match, side, o);
      cues.fire(result.ok ? 'attack' : 'refused');
      if (result.ok) wake();
      return result;
    },
    /** New drones for the empty Condor or Kestrel `id` (issues #375 and #396, sim/loading.js orderLoad). */
    load(id) {
      const result = orderLoad(match, side, id);
      cues.fire(result.ok ? 'buy' : 'refused');
      if (result.ok) wake();
      return result;
    },
    /** A Kestrel's drone (issue #263): {target} a strike, {x, z} a watch; `ids` the Kestrels that may send it (sim/uav.js orderDrone). */
    drone(o) {
      const result = orderDrone(match, side, o);
      cues.fire(result.ok ? (o.target != null ? 'attack' : 'move') : 'refused');
      if (o.target == null && Number.isFinite(o.x)) tanks.showOrder({ x: o.x, z: o.z, ok: result.ok });
      else if (o.target != null && result.ok) { const b = build.foes().find((k) => k.id === o.target); tanks.showTarget(o.target, b && ringOf(b)); }
      if (result.ok) wake();
      else kestrel.refused(result.reason); // beside the button (#378)
      return result;
    },
    /** Nothing selected: no unit, no own building (a strike button is armed, #457). */
    deselect() {
      build.openMenu(null);
      selection.clear();
      showSelection();
    },
    /** A dragged rectangle {x0, y0, x1, y1}: selects own tanks whose centre is in it. */
    box(r, project) {
      const ids = selection.box({ ...r, units: match.tanks, side, screenOf: (u) => { const p = centreOf(u.id); return p && project({ x: p.x, y: p.y + 1.3, z: p.z }, 0); } });
      if (ids) { build.openMenu(null); showSelection(); cues.select(ids.select); hintSelect(ids.select); } // a box closes the building menu (story 15)
    },
    /** A buy button (and wolfram.sandbox.buy(kind, side)): the side buys a tank of `kind`; orderBuy's result. */
    buy(kind, s = side) {
      if (s === side && build.lockedBuy(kind)) return { ok: false, reason: 'locked' }; // story 06: the way to the unlock
      const result = orderBuy(match, s, kind);
      cues.fire(result.ok ? 'buy' : 'refused');
      if (!result.ok && result.reason === 'money' && s === side) cues.voice?.say('funds_low'); // only the money reason: a locked button explains itself
      if (result.ok) wake();
      return result;
    },
    /** Issue #265: the options bar's [Dragonfly] on a selected Airbase `id`; air.js orderBuyAir's result. */
    buyAir(id, s = side) {
      const result = orderBuyAir(match, s, id);
      cues.fire(result.ok ? 'buy' : 'refused');
      if (result.ok) wake();
      return result;
    },
    /** Issue #265: [Return]: the helicopters `ids` fly home and land. */
    home(ids) {
      const result = orderHome(match, side, ids);
      cues.fire(result.ok ? 'move' : 'refused');
      if (result.ok) wake();
      return result;
    },
    /** Debug: sets the side's money (for the buy buttons' states in the screenshots). */
    setMoney(s, money) {
      match.money[s] = money;
      wake();
      return match.money;
    },
    setSide(s) {
      build.openMenu(null); // the menu belongs to the side left
      play.strikes?.disarm();
      side = s;
      memory = createFogMemory(s); memory.update(match); // the other side's memory starts from what it sees now
      wear.clear(); wear.restampAll(memory.tracks);
      combat.restamp(memory.craters, memory.soot, memory.scorch); // the ledgers would skip marks already stamped; this side knows its own set (#296)
      scorchShown = memory.scorch.length;
      selection.clear();
      showSelection();
    },
    /** Debug (?debug, wolfram.sandbox): moves the side's live tanks to a block around (x, z), at rest. */
    place(s, x, z, facing = 0) {
      const ts = live(s);
      const slots = groupSlots(nav, regionAt(nav, x, z), x, z, ts.length, facing, 8.2);
      if (!slots.ok) return slots;
      ts.forEach((t, i) => {
        const p = slots.points[Math.min(i, slots.points.length - 1)];
        Object.assign(t, { x: p.x, z: p.z, prevX: p.x, prevZ: p.z, heading: facing, prevHeading: facing, turret: facing, prevTurret: facing, speed: 0, path: null, dest: null, target: null, chase: null });
      });
      return { ok: true, n: ts.length };
    },
    /** Debug: sets the hit points of the side's live tanks (or `ids`) to `hp`, for the health-bar screenshots. */
    hurt(s, hp, ids = live(s).map((t) => t.id)) {
      for (const t of live(s)) if (ids.includes(t.id)) t.hp = hp;
      wake();
    },
    /** Debug: the side's live tanks as {id, hp, exit door and hidden bits}. */
    state(s) {
      return live(s).map((t) => ({ id: t.id, hp: Math.round(t.hp), door: t.exit?.door ?? null, hid: t.exit?.hid ?? null, fix: !!t.exit?.fix, x: Math.round(t.x), z: Math.round(t.z) }));
    },
    /** Debug: orders the side's live tanks to (x, z) as a tap would. */
    order(s, x, z) {
      const result = orderMove(match, s, live(s).map((t) => t.id), x, z);
      if (result.ok) wake();
      return result;
    },
    /** Debug: the side's live tanks (or `ids`) attack tank `target`, as a tap would. */
    attack(s, target, ids = live(s).map((t) => t.id)) {
      const result = orderAttack(match, s, ids, target);
      if (result.ok) wake();
      return result;
    },
    /**
     * Debug: both sides placed `gap` metres apart either side of (x, z) along x, facing each
     * other, every tank ordered to attack the nearest enemy: a firefight in view.
     */
    fight(x, z, gap = 44) {
      const a = play.place(0, x - gap / 2, z, 0), b = play.place(1, x + gap / 2, z, Math.PI);
      if (!a.ok || !b.ok) return { ok: false, a, b };
      for (const s of [0, 1]) {
        for (const t of live(s)) {
          const enemies = live(1 - s);
          let best = null, bestD = Infinity;
          for (const e of enemies) { const d = Math.hypot(e.x - t.x, e.z - t.z); if (d < bestD) { best = e; bestD = d; } }
          if (best) orderAttack(match, s, [t.id], best.id);
        }
      }
      wake();
      return { ok: true };
    },
    /** Debug: selects the own tanks `ids` (screenshots of the options bar and the range rings). */
    select(ids) { selection.set(ids.filter((id) => match.tanks.some((t) => t.id === id && t.side === side && t.hp > 0))); showSelection(); wake(); return selection.ids(); },
    /** Debug: a side's unit of `kind` at (x, z), at rest (story 01's screenshots); its id. */
    spawn(s, kind, x, z, facing = 0) {
      const t = createTank({ id: match.nextId++, side: s, kind, x, z, heading: facing });
      match.tanks.push(t);
      wake();
      return t.id;
    },
    /** Debug: `seconds` of match time stepped at once; the events come through the next frame as usual. */
    skip(seconds) {
      for (let i = 0; i < Math.round(seconds / SIM_DT) && !match.result; i++) stepMatch(match);
      if (matchBusy(match)) wake();
      return { time: match.time, result: match.result };
    },
  };
  return play;
}

const _size = new THREE.Vector2();

/** Furthest distance from the focus to where a screen corner meets the focus plane. */
function shadowRadius(rig, size) {
  let r = 0;
  for (const [x, y] of [[0, 0], [size.width, 0], [0, size.height], [size.width, size.height]]) {
    const p = rig.focusPlanePoint(x, y, size.width, size.height);
    if (!p) return Infinity;
    r = Math.max(r, Math.hypot(p.x - rig.focus.x, p.z - rig.focus.z));
  }
  return r;
}

function bindPointerEvents(el, gestures) {
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId);
    gestures.pointerDown(e.pointerId, e.clientX, e.clientY, e.timeStamp, e.shiftKey, e.pointerType);
  });
  el.addEventListener('pointermove', (e) => gestures.pointerMove(e.pointerId, e.clientX, e.clientY, e.timeStamp));
  el.addEventListener('pointerup', (e) => gestures.pointerUp(e.pointerId, e.clientX, e.clientY, e.timeStamp));
  el.addEventListener('pointercancel', (e) => gestures.pointerCancel(e.pointerId));
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1; // lines or pages to pixels
    gestures.wheel(e.deltaY * scale, e.clientX, e.clientY);
  }, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

/** The game cannot go on (a file failed): the stop of the family of messages. */
function showMessage(text) {
  showStop(document, { head: 'The game could not start', line: text, button: 'Try again', onTap: () => location.reload() });
}
