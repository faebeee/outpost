import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { DriverEvent } from './driver';
import { FakeLink, FakeMeshCore } from './fake-radios.spec';
import { MeshCoreDriver, TEXT_BYTES } from './meshcore.driver';

function setup() {
  const radio = new FakeMeshCore();
  const link = new FakeLink(radio);
  const events: DriverEvent[] = [];
  const driver = new MeshCoreDriver((b) => link.write(b), (e) => events.push(e));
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

test('the handshake reads the radio, its channels and contacts', async () => {
  const { driver, events } = setup();
  const radio = await driver.handshake(2000);
  driver.close();
  assert.deepEqual(radio, { id: 'c0ffee112233', name: 'Valley', shortName: null, firmware: 'meshcore', firmwareVersion: 'v1.11.0', model: 'Heltec V3', position: radio.position });
  assert.deepEqual([radio.position?.latitude, radio.position?.longitude], [46.95, 7.44]);
  const channels = events.find((e) => e.type === 'channels');
  assert.deepEqual(channels && channels.type === 'channels' && channels.channels, [
    { index: 0, name: 'Public' },
    { index: 1, name: 'Rescue' },
  ]);
  const ridge = events.find((e) => e.type === 'node');
  assert.ok(ridge && ridge.type === 'node');
  assert.deepEqual(ridge.node, {
    id: 'abcdef012345',
    name: 'Ridge',
    shortName: null,
    lastHeard: 1_700_000_000,
    snr: null,
    hops: 2,
    battery: null,
    latitude: 46.948,
    longitude: 7.447,
    kind: 'chat',
  });
  // a channel's text carries "Valley: ", which counts against the limit
  assert.equal(driver.limits.channel, TEXT_BYTES - 8);
});

test('the radio is asked again where it is; no position (0, 0) keeps the last one', async () => {
  const { radio, driver, events } = setup();
  await driver.handshake(2000);
  const refresh = () => (driver as unknown as { refreshSelf(): Promise<void> }).refreshSelf();
  radio.position = [47_000_000, -122_500_000];
  await refresh();
  radio.position = [0, 0];
  await refresh();
  driver.close();
  const positions = events.flatMap((e) => (e.type === 'position' ? [e.position] : []));
  assert.deepEqual(positions.map((p) => [p.latitude, p.longitude]), [[47, -122.5]]);
});

test('waiting messages are fetched; a channel text is split into sender and text', async () => {
  const { radio, driver, events } = setup();
  await driver.handshake(2000);
  radio.queueChannelText('Kim: water at the school', 1);
  radio.queueDirectText('are you ok?');
  await until(() => events.filter((e) => e.type === 'text').length === 2);
  driver.close();
  const texts = events.flatMap((e) => (e.type === 'text' ? [e.text] : []));
  assert.deepEqual(texts[0], { target: { kind: 'channel', index: 1 }, from: null, fromName: 'Kim', text: 'water at the school', snr: 6, hops: 2 });
  assert.deepEqual(texts[1], { target: { kind: 'node', id: 'abcdef012345' }, from: 'abcdef012345', fromName: 'Ridge', text: 'are you ok?', snr: -2, hops: 0 });
});

test('a direct text is confirmed by the radio; a channel text gets no reference', async () => {
  const { radio, driver, events } = setup();
  await driver.handshake(2000);
  assert.equal(await driver.sendText({ kind: 'channel', index: 1 }, 'all clear'), null);
  const ref = await driver.sendText({ kind: 'node', id: 'abcdef012345' }, 'on my way');
  assert.equal(ref, 'deadbeef');
  await until(() => events.some((e) => e.type === 'ack'));
  driver.close();
  assert.deepEqual(radio.sentTexts, [
    { channel: 1, to: null, text: 'all clear' },
    { channel: null, to: 'abcdef012345', text: 'on my way' },
  ]);
  const ack = events.find((e) => e.type === 'ack');
  assert.deepEqual(ack, { type: 'ack', ref: 'deadbeef', ok: true, error: null });
});

test('a node id that isn\'t MeshCore\'s is refused before anything is sent', async () => {
  const { driver } = setup();
  await driver.handshake(2000);
  await assert.rejects(driver.sendText({ kind: 'node', id: 'abc' }, 'x'), /not a MeshCore node id/);
  driver.close();
});

test('the handshake fails when nothing answers', async () => {
  const silent = { receive() {}, attach() {} };
  const link = new FakeLink(silent);
  const driver = new MeshCoreDriver((b) => link.write(b), () => undefined);
  await assert.rejects(driver.handshake(100), /no answer/);
  driver.close();
});
