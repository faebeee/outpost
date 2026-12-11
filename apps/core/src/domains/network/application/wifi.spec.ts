import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { WifiStore } from '../infrastructure/wifi.store';
import { checkSet, hotspotPassword, networkState, runningHotspot } from './wifi';
import { statusText } from './network-cli';

const idle = { applying: false, applyingInterface: null, error: null, errorInterface: null };

const report = {
  applied_at: 1000,
  request: '',
  hostname: 'outpost',
  country: 'CH',
  rescue: { ssid: 'Outpost', device: '' },
  interfaces: [
    { device: 'eth0', type: 'ethernet', state: 'connected', connection: 'Wired', address: '192.168.1.5', ap: null, job: '', ssid: '', rescue: false },
    { device: 'wlan1', type: 'wifi', state: 'connected', connection: 'outpost-wifi-wlan1', address: '192.168.1.6', ap: false, job: 'join', ssid: 'Home', rescue: false },
    { device: 'wlan0', type: 'wifi', state: 'connected', connection: 'outpost-hotspot-wlan0', address: '10.42.0.1', ap: true, job: 'hotspot', ssid: 'Camp', rescue: false },
    { device: 'bad name', type: 'wifi' },
    { device: 'p2p0', type: 'wifi-p2p' },
  ],
  networks: [
    { ssid: 'Home', signal: 140, secure: true },
    { ssid: '', signal: 10, secure: false },
    { ssid: 'Cafe', signal: 40, secure: false },
  ],
};

test('networkState: Wi-Fi first, cables read only, junk left out', () => {
  const s = networkState(report, idle);
  assert.equal(s.helper, true);
  assert.deepEqual(
    s.interfaces.map((i) => [i.name, i.type, i.job, i.ssid, i.canHotspot, i.connected]),
    [
      ['wlan0', 'wifi', 'hotspot', 'Camp', true, true],
      ['wlan1', 'wifi', 'join', 'Home', false, true],
      ['eth0', 'ethernet', null, null, null, true],
    ],
  );
  assert.deepEqual(s.networks, [
    { ssid: 'Home', signal: 100, secure: true },
    { ssid: 'Cafe', signal: 40, secure: false },
  ]);
  assert.equal(s.country, 'CH');
  assert.equal(s.rescue.device, null);
});

test('networkState: no report means no helper', () => {
  const s = networkState(null, idle);
  assert.equal(s.helper, false);
  assert.deepEqual(s.interfaces, []);
  assert.match(statusText(s), /not installed/);
});

test('checkSet: one job per Wi-Fi interface, values checked', () => {
  const s = networkState(report, idle);
  assert.deepEqual(checkSet('wlan1', { job: 'join', ssid: 'Cafe', password: '' }, s), { ACTION: 'set', IFACE: 'wlan1', MODE: 'join', SSID: 'Cafe', PASSWORD: '' });
  assert.deepEqual(checkSet('wlan0', { job: 'off', ssid: 'x' }, s), { ACTION: 'set', IFACE: 'wlan0', MODE: 'off', SSID: '', PASSWORD: '' });
  assert.throws(() => checkSet('eth0', { job: 'join', ssid: 'Cafe' }, s), /not a Wi-Fi interface/);
  assert.throws(() => checkSet('wlan9', { job: 'join', ssid: 'Cafe' }, s), /not a Wi-Fi interface/);
  assert.throws(() => checkSet('wlan1', { job: 'hotspot', ssid: 'Camp', password: 'longenough' }, s), /can't run a hotspot/);
  assert.throws(() => checkSet('wlan0', { job: 'hotspot', ssid: '' }, s), /1 to 32 bytes/);
  assert.throws(() => checkSet('wlan0', { job: 'hotspot', ssid: 'a\nb' }, s), /control/);
  assert.throws(() => checkSet('wlan0', { job: 'hotspot', ssid: 'Camp', password: 'short' }, s), /8 to 63/);
  // a 64-digit hex key joins, never makes a hotspot
  const hex = 'a'.repeat(64);
  assert.equal(checkSet('wlan1', { job: 'join', ssid: 'Home', password: hex }, s).ACTION, 'set');
  assert.throws(() => checkSet('wlan0', { job: 'hotspot', ssid: 'Camp', password: hex }, s), /8 to 63/);
  assert.throws(() => checkSet('wlan0', { job: 'off' }, networkState(report, { ...idle, applying: true })), /being applied/);
  assert.throws(() => checkSet('wlan0', { job: 'off' }, networkState(null, idle)), /not installed/);
});

test('runningHotspot: an active hotspot first, the rescue one only while it runs', () => {
  const secrets = {
    hotspots: [
      { device: 'wlan1', ssid: 'Off', password: 'xxxxxxxx', active: false },
      { device: 'wlan0', ssid: 'Camp', password: 'secret123', active: true },
    ],
    rescue: { ssid: 'Outpost', password: 'rescue123' },
  };
  const s = networkState(report, idle);
  assert.deepEqual(runningHotspot(secrets, s), { ssid: 'Camp', password: 'secret123', device: 'wlan0' });
  assert.equal(hotspotPassword(secrets, 'wlan0'), 'secret123');
  assert.equal(hotspotPassword(secrets, 'wlan5'), null);
  const none = { ...secrets, hotspots: [] };
  assert.equal(runningHotspot(none, s), null);
  const rescued = networkState({ ...report, rescue: { ssid: 'Outpost', device: 'wlan0' } }, idle);
  assert.deepEqual(runningHotspot(none, rescued), { ssid: 'Outpost', password: 'rescue123', device: 'wlan0' });
});

test('WifiStore: the request file, and its answer by the helper', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wifi-'));
  const store = new WifiStore(dir);
  store.request({ ACTION: 'set', IFACE: 'wlan0', MODE: 'hotspot', SSID: 'Camp', PASSWORD: 'secret123' });
  const path = join(dir, 'wifi.request');
  assert.equal(readFileSync(path, 'utf8'), 'ACTION=set\nIFACE=wlan0\nMODE=hotspot\nSSID=Camp\nPASSWORD=secret123\n');
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const at = store.lastRequestAt();
  // the dispatcher's report (no request) is not the answer
  assert.equal(store.requestState({ applied_at: at + 1, request: '' }, at + 1).applying, true);
  assert.equal(store.requestState(null, at + 1).applyingInterface, 'wlan0');
  const answered = store.requestState({ applied_at: at + 2, request: 'set', error: 'Could not join' }, at + 2);
  assert.deepEqual(answered, { applying: false, applyingInterface: null, error: 'Could not join', errorInterface: 'wlan0' });
  // the error stays with that request
  assert.equal(store.requestState({ applied_at: at + 3, request: '' }, at + 3).error, 'Could not join');
  // no answer at all
  store.request({ ACTION: 'scan' });
  const t = store.lastRequestAt();
  assert.match(store.requestState(null, t + 181).error ?? '', /did not answer/);
  writeFileSync(join(dir, 'wifi.json'), '{"applied_at": 1}');
  assert.deepEqual(store.report(), { applied_at: 1 });
});
