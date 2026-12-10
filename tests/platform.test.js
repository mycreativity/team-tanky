import { test } from 'node:test';
import assert from 'node:assert/strict';
import { APP_SERVER, isApp, plugin, serverBase, gameSocketUrl } from '../src/platform/app.js';

const inApp = { Capacitor: { isNativePlatform: () => true, Plugins: { LiveUpdate: {} } } };

test('in a browser: not the app, same-origin server', () => {
  const g = {};
  assert.equal(isApp(g), false);
  assert.equal(serverBase(g), '');
  assert.equal(plugin('LiveUpdate', g), null);
  assert.equal(gameSocketUrl({ protocol: 'https:', host: 'x' }, g), 'wss://x/ws');
  assert.equal(gameSocketUrl({ protocol: 'http:', host: 'x' }, g), 'ws://x/ws');
});

test('a Capacitor that is not native counts as the browser', () => {
  const g = { Capacitor: { isNativePlatform: () => false } };
  assert.equal(isApp(g), false);
  assert.equal(serverBase(g), '');
});

test('in the app: the fixed server and its plugins', () => {
  assert.equal(isApp(inApp), true);
  assert.equal(serverBase(inApp), APP_SERVER);
  assert.equal(gameSocketUrl({ protocol: 'https:', host: 'localhost' }, inApp), 'wss://team-tanky.home.mycreativity.nl/ws');
  assert.equal(plugin('LiveUpdate', inApp), inApp.Capacitor.Plugins.LiveUpdate);
  assert.equal(plugin('Nope', inApp), null);
});
