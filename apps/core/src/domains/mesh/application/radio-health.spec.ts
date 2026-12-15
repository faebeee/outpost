import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MeshRadioStats, MeshStats, MeshStatus } from '../domain/mesh.dto';
import { radioHealth } from './radio-health';

const NOW = 1_790_000_000;
const radio = { id: '!a1b2c3d4', name: 'Base camp', shortName: 'BASE', firmware: 'meshtastic' as const, firmwareVersion: '2.6.11', model: 'HELTEC_V3', position: null };
const status = (state: MeshStatus['state'], error: string | null = null): MeshStatus => ({
  state,
  device: '/dev/serial/by-id/usb-RAK-if00',
  radio: state === 'connected' ? radio : null,
  error,
  limits: { channel: 200, direct: 200 },
  sendPerMinute: 6,
});
const nothing: MeshRadioStats = {
  at: NOW - 60,
  uptimeSeconds: null,
  batteryLevel: null,
  voltage: null,
  channelUtilization: null,
  airUtilTx: null,
  packetsTx: null,
  packetsRx: null,
  packetsRxBad: null,
  packetsRxDupe: null,
  packetsRelayed: null,
  relaysCanceled: null,
  packetsTxDropped: null,
  nodesOnline: null,
  nodesTotal: null,
  noiseFloor: null,
  heapFreeBytes: null,
  heapTotalBytes: null,
  queueFree: null,
  queueMax: null,
};
const stats = (r: Partial<MeshRadioStats> | null, link: Partial<MeshStats['link']> = {}): MeshStats => ({
  state: 'connected',
  firmware: 'meshtastic',
  radio: r && { ...nothing, ...r },
  link: { connectedSince: NOW - 7200, connections: 1, bytesIn: 1, bytesOut: 1, framesIn: 100, framesOut: 5, framesUnreadable: 0, lastFrameAt: NOW, ...link },
  messages: { received: 0, sent: 0, delivered: 0, failed: 0, received24h: 0, sent24h: 0 },
  nodes: { total: 0, heard15m: 0, heard1h: 0, heard24h: 0, located: 0 },
  load: [],
});

test('the connection decides first: no radio is a warning, no answer a failure', () => {
  assert.equal(radioHealth(status('no-device', 'No radio at /dev/serial/by-id/usb-RAK-if00: plug it in.'), stats(null), NOW).status, 'warn');
  const failed = radioHealth(status('error', 'answered as neither'), stats(null), NOW);
  assert.equal(failed.status, 'fail');
  assert.ok(failed.fix);
  assert.equal(radioHealth(status('off'), stats(null), NOW).status, 'info');
});

test('a healthy radio is ok and says for how long it has been connected', () => {
  const h = radioHealth(status('connected'), stats({ batteryLevel: 101, channelUtilization: 8, airUtilTx: 1, packetsRx: 500, packetsRxBad: 3 }), NOW);
  assert.equal(h.status, 'ok');
  assert.equal(h.summary, 'Connected for 2 h');
  assert.equal(h.fix, null);
  assert.ok(h.details.some((d) => d.startsWith('Battery: powered')));
});

test('a busy channel, much airtime, a low battery, corrupt packets and a full queue are warnings', () => {
  for (const r of [{ channelUtilization: 40 }, { airUtilTx: 9.5 }, { batteryLevel: 15 }, { packetsRx: 100, packetsRxBad: 60 }, { queueFree: 0, queueMax: 16 }]) {
    const h = radioHealth(status('connected'), stats(r), NOW);
    assert.equal(h.status, 'warn', JSON.stringify(r));
    assert.ok(h.fix, JSON.stringify(r));
  }
  // few packets: too few to tell
  assert.equal(radioHealth(status('connected'), stats({ packetsRx: 5, packetsRxBad: 5 }), NOW).status, 'ok');
});

test('no telemetry for a while, and unreadable frames, are worth a look', () => {
  assert.equal(radioHealth(status('connected'), stats(null), NOW).status, 'info');
  assert.equal(radioHealth(status('connected'), stats(null, { connectedSince: NOW - 60 }), NOW).status, 'ok');
  assert.equal(radioHealth(status('connected'), stats(nothing, { framesUnreadable: 3 }), NOW).status, 'info');
});
