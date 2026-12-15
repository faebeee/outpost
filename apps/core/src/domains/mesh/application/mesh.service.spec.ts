import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import type { SessionUser } from '../../../platform/auth/auth.service';
import type { ModulesService } from '../../../platform/modules/modules.service';
import { FakeLink, FakeMeshCore, FakeMeshtastic, FIX_TIME } from '../infrastructure/fake-radios.spec';
import { LocationService } from '../../location/application/location.service';
import { MeshStore } from '../infrastructure/mesh.store';
import { hostDevicePath, meshDevice, MeshService, type MeshOptions } from './mesh.service';
import { create, toBinary } from '@bufbuild/protobuf';
import { Portnums, Telemetry } from '@meshtastic/protobufs';
import { ME } from '../infrastructure/fake-radios.spec';

const kim: SessionUser = { id: '00000000-0000-4000-8000-000000000002', username: 'kim', role: 'user' };
const sam: SessionUser = { id: '00000000-0000-4000-8000-000000000003', username: 'sam', role: 'user' };

const modules = { attach() {}, isInstalled: () => true } as unknown as ModulesService;

/** every service a test made: stopped after it, passed or failed (else its timers keep the run alive) */
const made: MeshService[] = [];
afterEach(async () => {
  for (const s of made.splice(0)) await s.stop();
});

async function setup(radio: FakeMeshtastic | FakeMeshCore | null, o: Partial<MeshOptions> = {}) {
  const store = new MeshStore(mkdtempSync(join(tmpdir(), 'mesh-')));
  await store.onModuleInit();
  const links: FakeLink[] = [];
  const location = new LocationService();
  const service = new MeshService(modules, store, {
    device: () => (radio ? '/dev/ttyACM0' : null),
    firmware: () => 'auto',
    sendPerMinute: 6,
    handshakeMs: 150,
    isDevice: () => !!radio,
    open: async () => {
      const link = new FakeLink(radio ?? { receive() {}, attach() {} });
      links.push(link);
      return link;
    },
    ...o,
  }, location);
  service.onModuleInit();
  made.push(service);
  return { service, store, links, location };
}

const until = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

test('without a radio: no-device, and sending is refused', async () => {
  const { service } = await setup(null);
  await service.start();
  await until(() => service.getStatus().state === 'no-device');
  assert.throws(() => service.send(kim, 'ch:0', 'hi'), /not connected/);
  await service.stop();
  assert.equal(service.getStatus().state, 'off');
});

test('check: a radio plugged in later is found right away, not at the next retry', async () => {
  const radio = new FakeMeshtastic();
  let plugged = false;
  const opened: string[] = [];
  const { service } = await setup(radio, {
    device: () => '/dev/serial/by-id/usb-RAK-if00',
    resolve: (dev) => `/hostfs${dev}`,
    isDevice: (path) => plugged && path === '/hostfs/dev/serial/by-id/usb-RAK-if00',
    open: async (path) => {
      opened.push(path);
      return new FakeLink(radio);
    },
  });
  await service.start();
  await until(() => service.getStatus().state === 'no-device');
  assert.equal((await service.check()).state, 'no-device');
  plugged = true;
  const status = await service.check();
  assert.equal(status.state, 'connected');
  assert.equal(status.device, '/dev/serial/by-id/usb-RAK-if00');
  assert.deepEqual(opened, ['/hostfs/dev/serial/by-id/usb-RAK-if00']);
  // connected: nothing to do
  assert.equal((await service.check()).state, 'connected');
  assert.equal(opened.length, 1);
});

test('meshDevice and hostDevicePath: a path under /dev, opened through the host root', () => {
  assert.equal(meshDevice(' /dev/serial/by-id/usb-RAK-if00 '), '/dev/serial/by-id/usb-RAK-if00');
  assert.equal(meshDevice('/dev/null'), null);
  assert.equal(meshDevice(''), null);
  assert.equal(meshDevice(undefined), null);
  assert.equal(meshDevice('/etc/passwd'), null);
  assert.equal(meshDevice('/dev/../etc/passwd'), null);
  assert.equal(hostDevicePath('/dev/ttyACM0', '/hostfs'), '/hostfs/dev/ttyACM0');
  assert.equal(hostDevicePath('/dev/ttyACM0', '/'), '/dev/ttyACM0');
});

test('auto finds a MeshCore radio after Meshtastic stays silent, and sends to it', async () => {
  const radio = new FakeMeshCore();
  const { service, store } = await setup(radio);
  await service.start();
  await until(() => service.getStatus().state === 'connected');
  const status = service.getStatus();
  assert.equal(status.radio?.firmware, 'meshcore');
  assert.equal(status.radio?.name, 'Valley');
  assert.ok(status.limits.direct > 0);
  // a Meshtastic node id doesn't fit a MeshCore radio
  assert.throws(() => service.send(kim, 'node:!a1b2c3d4', 'x'), /not on this radio/);
  assert.throws(() => service.send(kim, 'ch:5', 'x'), /no such channel/);
  const m = service.send(kim, 'node:abcdef012345', 'on my way');
  assert.equal(m.state, 'queued');
  await until(() => store.page('node:abcdef012345', kim).messages[0]?.state === 'delivered');
  assert.deepEqual(radio.sentTexts, [{ channel: null, to: 'abcdef012345', text: 'on my way' }]);
  await service.stop();
});

test('a Meshtastic radio: size in bytes, rate limit, and reconnect after unplugging', async () => {
  const radio = new FakeMeshtastic();
  const { service, store, links } = await setup(radio);
  await service.start();
  await until(() => service.getStatus().state === 'connected');
  assert.equal(service.getStatus().radio?.firmware, 'meshtastic');
  // 200 bytes: 100 two-byte characters fit, 101 don't
  assert.throws(() => service.send(kim, 'ch:1', 'ä'.repeat(101)), /202 bytes; the radio takes at most 200/);
  for (let i = 0; i < 3; i++) service.send(kim, 'ch:1', `m${i}`);
  assert.throws(() => service.send(kim, 'ch:1', 'one more'), (err: Error & { getStatus?: () => number }) => err.getStatus?.() === 429);
  service.send(sam, 'ch:1', 'sam may');
  await until(() => store.page('ch:1', kim).messages.every((m) => m.state === 'delivered'));
  assert.equal(radio.sent.length, 4);

  links[0].unplug();
  await until(() => service.getStatus().state !== 'connected');
  await until(() => service.getStatus().state === 'connected', 5000);
  assert.equal(links.length, 2);
  await service.stop();
});

test('a forced firmware that doesn\'t answer is an error, not a hang', async () => {
  const { service } = await setup(new FakeMeshCore(), { firmware: () => 'meshtastic' });
  await service.start();
  await until(() => service.getStatus().state === 'error');
  assert.match(service.getStatus().error ?? '', /not Meshtastic/);
  await service.stop();
});

test("the radio's position is the outpost's location, also after it is unplugged; not while Mesh isn't installed", async () => {
  const radio = new FakeMeshtastic();
  const { service, location } = await setup(radio);
  assert.equal(location.current(), null);
  await service.start();
  await until(() => service.getStatus().state === 'connected');
  assert.deepEqual(service.getStatus().radio?.position, { latitude: 46.95, longitude: 7.44, at: FIX_TIME });
  assert.deepEqual(location.current(), { latitude: 46.95, longitude: 7.44, at: FIX_TIME, source: 'mesh', from: 'Base camp' });
  await service.stop();
  assert.equal(location.current()?.from, 'Base camp');

  let installed = true;
  const store = new MeshStore(mkdtempSync(join(tmpdir(), 'mesh-')));
  await store.onModuleInit();
  store.setRadio({ id: '!a1b2c3d4', name: 'Base camp', shortName: null, firmware: 'meshtastic', firmwareVersion: null, model: null, position: { latitude: 1, longitude: 2, at: FIX_TIME } });
  const other = new LocationService();
  new MeshService({ attach() {}, isInstalled: () => installed } as unknown as ModulesService, store, { device: () => null, firmware: () => 'auto', sendPerMinute: 6 }, other).onModuleInit();
  assert.equal(other.current()?.latitude, 1);
  installed = false;
  assert.equal(other.current(), null);
});

test('statistics: what the radio reported, the link, and one load sample per report', async () => {
  const radio = new FakeMeshtastic();
  const { service } = await setup(radio);
  assert.equal(service.getStats().radio, null);
  await service.start();
  await until(() => service.getStatus().state === 'connected');
  const report = (channelUtilization: number) => {
    const t = (variant: Telemetry.Telemetry['variant']) =>
      radio.packet({ from: ME, to: 0xffffffff, portnum: Portnums.PortNum.TELEMETRY_APP, payload: toBinary(Telemetry.TelemetrySchema, create(Telemetry.TelemetrySchema, { variant })) });
    t({ case: 'deviceMetrics', value: create(Telemetry.DeviceMetricsSchema, { batteryLevel: 80, channelUtilization, airUtilTx: 1.5 }) });
    t({ case: 'localStats', value: create(Telemetry.LocalStatsSchema, { channelUtilization, airUtilTx: 1.5, numPacketsRx: 10 }) });
  };
  report(12);
  await until(() => service.getStats().radio?.packetsRx === 10);
  const stats = service.getStats();
  assert.equal(stats.state, 'connected');
  assert.equal(stats.firmware, 'meshtastic');
  assert.equal(stats.radio?.batteryLevel, 80);
  assert.equal(stats.radio?.channelUtilization, 12);
  assert.equal(stats.load.length, 1, 'device metrics and local stats together: one sample');
  assert.equal(stats.link.connections, 1);
  assert.ok(stats.link.connectedSince);
  assert.ok(stats.link.bytesIn > 0 && stats.link.bytesOut > 0);
  assert.ok(stats.link.framesIn >= 8);
  assert.equal(stats.nodes.total, 1);
  await service.stop();
  const after = service.getStats();
  assert.equal(after.link.connectedSince, null);
  assert.ok(after.link.framesIn >= stats.link.framesIn, 'frames of a closed driver stay counted');
  assert.equal(after.radio?.batteryLevel, 80, 'kept after stopping');
});
