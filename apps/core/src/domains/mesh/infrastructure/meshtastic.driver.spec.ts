import { create, toBinary } from '@bufbuild/protobuf';
import { Mesh, Portnums, Telemetry } from '@meshtastic/protobufs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { DriverEvent } from './driver';
import { FakeLink, FakeMeshtastic, FIX_TIME, ME, OTHER } from './fake-radios.spec';
import { MeshtasticDriver, nodeId, nodeNum } from './meshtastic.driver';

function setup() {
  const radio = new FakeMeshtastic();
  const link = new FakeLink(radio);
  const events: DriverEvent[] = [];
  const driver = new MeshtasticDriver((b) => link.write(b), (e) => events.push(e));
  link.onData((b) => driver.feed(b));
  made.push(driver);
  return { radio, link, driver, events };
}

/** every driver a test made: closed after it, passed or failed (else its timers keep the run alive) */
const made: { close(): void }[] = [];
afterEach(() => {
  for (const d of made.splice(0)) d.close();
});

const until = async (check: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

test('node ids: !hex of the node number', () => {
  assert.equal(nodeId(ME), '!a1b2c3d4');
  assert.equal(nodeNum('!a1b2c3d4'), ME);
  assert.throws(() => nodeNum('a1b2c3d4'));
});

test('the handshake reads the radio, its channels and nodes, past debug text', async () => {
  const { driver, events } = setup();
  const radio = await driver.handshake(2000);
  driver.close();
  assert.deepEqual(radio, { id: '!a1b2c3d4', name: 'Base camp', shortName: 'BASE', firmware: 'meshtastic', firmwareVersion: '2.6.11', model: 'HELTEC_V3', position: { latitude: 46.95, longitude: 7.44, at: FIX_TIME } });
  const channels = events.find((e) => e.type === 'channels');
  assert.deepEqual(channels && channels.type === 'channels' && channels.channels, [
    { index: 0, name: '' },
    { index: 1, name: 'ops' },
  ]);
  const hill = events.find((e) => e.type === 'node' && e.node.id === nodeId(OTHER));
  assert.ok(hill && hill.type === 'node');
  assert.equal(hill.node.name, 'Hilltop');
  assert.equal(hill.node.hops, 1);
});

test('texts: on a channel, to this node, and not to another node', async () => {
  const { radio, driver, events } = setup();
  await driver.handshake(2000);
  radio.text('hello all', { channel: 1 });
  radio.text('hello you', { to: ME });
  radio.text('not for us', { to: 0x12345678 });
  await until(() => events.filter((e) => e.type === 'text').length >= 2);
  await new Promise((r) => setTimeout(r, 20));
  driver.close();
  const texts = events.flatMap((e) => (e.type === 'text' ? [e.text] : []));
  assert.equal(texts.length, 2);
  assert.deepEqual(texts[0].target, { kind: 'channel', index: 1 });
  assert.equal(texts[0].from, nodeId(OTHER));
  assert.equal(texts[0].hops, 1);
  assert.equal(texts[0].snr, 6.5);
  assert.deepEqual(texts[1].target, { kind: 'node', id: nodeId(OTHER) });
  assert.equal(texts[1].text, 'hello you');
});

test('a position report moves the node; no fix (0, 0) and values out of range are ignored', async () => {
  const { radio, driver, events } = setup();
  await driver.handshake(2000);
  const position = (latitudeI: number, longitudeI: number) =>
    radio.packet({ from: OTHER, to: 0xffffffff, portnum: Portnums.PortNum.POSITION_APP, payload: toBinary(Mesh.PositionSchema, create(Mesh.PositionSchema, { latitudeI, longitudeI })) });
  const last = () => events.filter((e) => e.type === 'node' && e.node.id === nodeId(OTHER)).at(-1);
  const count = () => events.filter((e) => e.type === 'node').length;
  let before = count();
  position(469_480_000, 74_470_000);
  await until(() => count() > before);
  let n = last();
  assert.ok(n && n.type === 'node');
  assert.deepEqual([n.node.latitude, n.node.longitude], [46.948, 7.447]);
  for (const [lat, lon] of [[0, 0], [950_000_000, 0]]) {
    before = count();
    position(lat, lon);
    await until(() => count() > before);
  }
  driver.close();
  n = last();
  assert.ok(n && n.type === 'node');
  assert.deepEqual([n.node.latitude, n.node.longitude], [46.948, 7.447]);
});

test("the radio's own position: in the handshake, then from its own position reports (also from 0)", async () => {
  const { radio, driver, events } = setup();
  await driver.handshake(2000);
  const own = (from: number, latitudeI: number, longitudeI = 74_400_000) =>
    radio.packet({ from, to: 0xffffffff, portnum: Portnums.PortNum.POSITION_APP, payload: toBinary(Mesh.PositionSchema, create(Mesh.PositionSchema, { latitudeI, longitudeI })) });
  const positions = () => events.flatMap((e) => (e.type === 'position' ? [e.position] : []));
  own(ME, 470_000_000);
  own(0, 471_000_000);
  own(ME, 0, 0); // no fix
  await until(() => positions().length >= 2);
  await new Promise((r) => setTimeout(r, 20));
  driver.close();
  assert.deepEqual(positions().map((p) => p.latitude), [47, 47.1]);
  assert.ok(Math.abs(positions()[1].at - Date.now() / 1000) < 5, 'no time in the report: when it arrived');
});

test('the radio about itself: device metrics, local stats and its queue; values out of range left out', async () => {
  const { radio, driver, events } = setup();
  await driver.handshake(2000);
  const telemetry = (from: number, variant: Telemetry.Telemetry['variant']) =>
    radio.packet({ from, to: 0xffffffff, portnum: Portnums.PortNum.TELEMETRY_APP, payload: toBinary(Telemetry.TelemetrySchema, create(Telemetry.TelemetrySchema, { variant })) });
  telemetry(ME, { case: 'deviceMetrics', value: create(Telemetry.DeviceMetricsSchema, { batteryLevel: 0, voltage: 4.1, channelUtilization: 31.5, airUtilTx: 250, uptimeSeconds: 3600 }) });
  telemetry(0, {
    case: 'localStats',
    value: create(Telemetry.LocalStatsSchema, { numPacketsTx: 12, numPacketsRx: 340, numPacketsRxBad: 7, numRxDupe: 40, numTxRelay: 9, numOnlineNodes: 5, numTotalNodes: 21, noiseFloor: -112 }),
  });
  telemetry(OTHER, { case: 'deviceMetrics', value: create(Telemetry.DeviceMetricsSchema, { batteryLevel: 64 }) });
  radio.from({ case: 'queueStatus', value: create(Mesh.QueueStatusSchema, { free: 14, maxlen: 16 }) });
  const stats = () => events.flatMap((e) => (e.type === 'stats' ? [e.stats] : []));
  await until(() => stats().length >= 3 && events.some((e) => e.type === 'node' && e.node.battery === 64));
  driver.close();
  const [device, local, queue] = stats();
  assert.deepEqual(device, { voltage: 4.1, channelUtilization: 31.5, uptimeSeconds: 3600 }, 'battery 0 is not measured; airtime 250 % is no airtime');
  assert.equal(local.packetsRx, 340);
  assert.equal(local.packetsRxBad, 7);
  assert.equal(local.nodesTotal, 21);
  assert.equal(local.noiseFloor, -112);
  assert.equal(local.heapTotalBytes, undefined, 'no heap given: left out');
  assert.deepEqual(queue, { queueFree: 14, queueMax: 16 });
});

test('frames are counted, unreadable ones too', async () => {
  const { radio, driver } = setup();
  await driver.handshake(2000);
  const before = { ...driver.frames };
  radio.raw(Buffer.from([0x94, 0xc3, 0x00, 0x03, 0xff, 0xff, 0xff]));
  radio.text('hello');
  await until(() => driver.frames.in >= before.in + 2);
  driver.close();
  assert.equal(driver.frames.unreadable, before.unreadable + 1);
  assert.ok(driver.frames.out >= 1, 'the config request went out');
});

test('a sent text goes out with want_ack, and its ack is matched by packet id', async () => {
  const { radio, driver, events } = setup();
  await driver.handshake(2000);
  const ref = await driver.sendText({ kind: 'channel', index: 1 }, 'grüezi');
  const dm = await driver.sendText({ kind: 'node', id: nodeId(OTHER) }, 'hi');
  await until(() => events.filter((e) => e.type === 'ack').length === 2);
  driver.close();
  assert.equal(radio.sent[0].to, 0xffffffff);
  assert.equal(radio.sent[0].channel, 1);
  assert.equal(radio.sent[0].wantAck, true);
  assert.equal(radio.sent[1].to, OTHER);
  const decoded = radio.sent[0].payloadVariant;
  assert.equal(decoded.case === 'decoded' && new TextDecoder().decode(decoded.value.payload), 'grüezi');
  const acks = events.flatMap((e) => (e.type === 'ack' ? [e] : []));
  assert.deepEqual(acks.map((a) => [a.ref, a.ok]).sort(), [[ref, true], [dm, true]].sort());
});

test('an ack with an error fails the text, an ack for another packet is ignored', async () => {
  const { radio, driver, events } = setup();
  radio.autoAck = false;
  await driver.handshake(2000);
  const ref = await driver.sendText({ kind: 'channel', index: 0 }, 'x');
  radio.ack(12345);
  radio.ack(Number(ref), 5); // MAX_RETRANSMIT
  await until(() => events.some((e) => e.type === 'ack'));
  await new Promise((r) => setTimeout(r, 20));
  driver.close();
  const acks = events.flatMap((e) => (e.type === 'ack' ? [e] : []));
  assert.equal(acks.length, 1);
  assert.equal(acks[0].ok, false);
  assert.equal(acks[0].error, 'MAX_RETRANSMIT');
});

test('the handshake fails when nothing answers', async () => {
  const silent = { receive() {}, attach() {} };
  const link = new FakeLink(silent);
  const driver = new MeshtasticDriver((b) => link.write(b), () => undefined);
  await assert.rejects(driver.handshake(100), /no answer/);
  driver.close();
});
