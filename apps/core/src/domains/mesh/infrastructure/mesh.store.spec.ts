import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { MAX_MESSAGES, MeshStore, targetOf } from './mesh.store';

const admin: SessionUser = { id: '00000000-0000-4000-8000-000000000001', username: 'admin', role: 'admin' };
const kim: SessionUser = { id: '00000000-0000-4000-8000-000000000002', username: 'kim', role: 'user' };

async function setup(dir = mkdtempSync(join(tmpdir(), 'mesh-'))) {
  const store = new MeshStore(dir);
  await store.onModuleInit();
  store.setRadio({ id: '!a1b2c3d4', name: 'Base camp', shortName: 'BASE', firmware: 'meshtastic', firmwareVersion: null, model: null, position: null });
  store.setChannels([{ index: 0, name: '' }, { index: 1, name: 'ops' }]);
  return { store, dir };
}

test('conversation ids: channels 0-7 and node ids of either firmware', () => {
  assert.deepEqual(targetOf('ch:3'), { kind: 'channel', index: 3 });
  assert.deepEqual(targetOf('node:!a1b2c3d4'), { kind: 'node', id: '!a1b2c3d4' });
  assert.deepEqual(targetOf('node:abcdef012345'), { kind: 'node', id: 'abcdef012345' });
  for (const bad of ['ch:8', 'node:x', 'node:!A1B2C3D4', '../x']) assert.throws(() => targetOf(bad));
});

test('who sent a message from here is shown to admins only', async () => {
  const { store } = await setup();
  const m = store.addSent('ch:1', 'all clear', kim);
  assert.equal(store.view(m, admin).sentBy, 'kim');
  assert.equal(store.view(m, kim).sentBy, null);
  assert.equal(store.view(m, kim).fromName, 'Base camp');
});

test('a confirmation that comes before "sent" is kept', async () => {
  const { store } = await setup();
  const m = store.addSent('ch:0', 'x', kim);
  store.update(m.id, 'sent', { ref: 'r1' });
  store.confirm('r1', true, null);
  store.update(m.id, 'sent', { ref: 'r1' });
  assert.equal(store.page('ch:0', kim).messages[0].state, 'delivered');
  store.confirm('nobody', false, 'x');
});

test('a failed confirmation fails a direct message; a channel message stays sent', async () => {
  const { store } = await setup();
  const direct = store.addSent('node:!0badcafe', 'x', kim);
  store.update(direct.id, 'sent', { ref: 'd1' });
  store.confirm('d1', false, 'MAX_RETRANSMIT');
  const channel = store.addSent('ch:0', 'y', kim);
  store.update(channel.id, 'sent', { ref: 'c1' });
  store.confirm('c1', false, 'MAX_RETRANSMIT');
  assert.deepEqual([store.page('node:!0badcafe', kim).messages[0].state, store.page('node:!0badcafe', kim).messages[0].error], ['failed', 'MAX_RETRANSMIT']);
  assert.deepEqual([store.page('ch:0', kim).messages[0].state, store.page('ch:0', kim).messages[0].error], ['sent', null]);
});

test('read marks only for conversations with messages, also after a restart', async () => {
  const { store, dir } = await setup();
  const m = store.addReceived({ target: { kind: 'channel', index: 0 }, from: '!0badcafe', fromName: 'Hilltop', text: 'a', snr: null, hops: null });
  for (let i = 0; i < 100; i++) store.read(kim, `node:!${i.toString(16).padStart(8, '0')}`, 1);
  store.read(kim, 'ch:0', m.id);
  await store.flush();
  const raw = JSON.parse(readFileSync(join(dir, 'mesh.json'), 'utf8'));
  assert.deepEqual(raw.reads[kim.id], { 'ch:0': m.id });
  raw.reads[kim.id]['node:!0000beef'] = 5;
  writeFileSync(join(dir, 'mesh.json'), JSON.stringify(raw));
  const again = new MeshStore(dir);
  await again.onModuleInit();
  await again.flush();
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'mesh.json'), 'utf8')).reads[kim.id], { 'ch:0': m.id });
});

test("the radio's position: kept for the same radio without one, saved, checked again on load", async () => {
  const { store, dir } = await setup();
  const radio = { id: '!a1b2c3d4', name: 'Base camp', shortName: null, firmware: 'meshtastic' as const, firmwareVersion: null, model: null };
  store.setPosition({ latitude: 46.95, longitude: 7.44, at: 1_790_000_000 });
  store.setRadio({ ...radio, position: null });
  assert.equal(store.radio?.position?.latitude, 46.95, 'reconnected without a fix: the last one stays');
  await store.flush();
  const again = new MeshStore(dir);
  await again.onModuleInit();
  assert.deepEqual(again.radio?.position, { latitude: 46.95, longitude: 7.44, at: 1_790_000_000 });
  again.setRadio({ ...radio, id: '!0badcafe', position: null });
  assert.equal(again.radio?.position, null, 'another radio: not its position');

  for (const bad of [{ latitude: 91, longitude: 0, at: 1_790_000_000 }, { latitude: 1, longitude: 2, at: 4_000_000_000 }, { latitude: '1', longitude: 2, at: 1 }]) {
    const raw = JSON.parse(readFileSync(join(dir, 'mesh.json'), 'utf8'));
    raw.radio.position = bad;
    writeFileSync(join(dir, 'mesh.json'), JSON.stringify(raw));
    const loaded = new MeshStore(dir);
    await loaded.onModuleInit();
    assert.equal(loaded.radio?.position, null, JSON.stringify(bad));
  }
});

test('counts: messages kept and of the last day, nodes by when they were heard', async () => {
  const { store } = await setup();
  const now = Math.floor(Date.now() / 1000);
  store.addReceived({ target: { kind: 'channel', index: 0 }, from: '!0badcafe', fromName: null, text: 'a', snr: null, hops: null });
  const a = store.addSent('ch:0', 'b', kim);
  const b = store.addSent('ch:0', 'c', kim);
  store.update(a.id, 'delivered');
  store.update(b.id, 'failed', { error: 'x' });
  assert.deepEqual(store.messageCounts(now), { received: 1, sent: 2, delivered: 1, failed: 1, received24h: 1, sent24h: 2 });
  assert.deepEqual(store.messageCounts(now + 2 * 86_400), { received: 1, sent: 2, delivered: 1, failed: 1, received24h: 0, sent24h: 0 });
  const node = (id: string, ago: number, located = false) =>
    store.upsertNode({ id, name: id, shortName: null, lastHeard: now - ago, snr: null, hops: null, battery: null, latitude: located ? 1 : null, longitude: located ? 2 : null, kind: null });
  node('!00000001', 60, true);
  node('!00000002', 1800);
  node('!00000003', 7200);
  node('!00000004', 3 * 86_400);
  assert.deepEqual(store.nodeCounts(now), { total: 4, heard15m: 1, heard1h: 2, heard24h: 3, located: 1 });
});

test('the radio stored as a node before it was known is dropped once it is', async () => {
  const { store } = await setup();
  store.upsertNode({ id: '!0000beef', name: 'Next radio', shortName: null, lastHeard: 1, snr: null, hops: null, battery: null, latitude: null, longitude: null, kind: null });
  assert.equal(store.nodeCounts().total, 1);
  store.setRadio({ id: '!0000beef', name: 'Next radio', shortName: null, firmware: 'meshtastic', firmwareVersion: null, model: null, position: null });
  assert.equal(store.nodeCounts().total, 0);
});

test('unread counts per account, channels first, then direct conversations', async () => {
  const { store } = await setup();
  store.upsertNode({ id: '!0badcafe', name: 'Hilltop', shortName: null, lastHeard: 1, snr: null, hops: null, battery: null, latitude: null, longitude: null, kind: null });
  store.addReceived({ target: { kind: 'channel', index: 1 }, from: '!0badcafe', fromName: null, text: 'a', snr: null, hops: null });
  const b = store.addReceived({ target: { kind: 'node', id: '!0badcafe' }, from: '!0badcafe', fromName: null, text: 'b', snr: null, hops: null });
  const convs = store.conversations(kim);
  assert.deepEqual(convs.map((c) => [c.id, c.name, c.unread]), [['ch:0', '', 0], ['ch:1', 'ops', 1], ['node:!0badcafe', 'Hilltop', 1]]);
  assert.equal(convs[1].last?.fromName, 'Hilltop');
  store.read(kim, 'node:!0badcafe', b.id);
  assert.equal(store.conversations(kim)[2].unread, 0);
  assert.equal(store.conversations(admin)[2].unread, 1);
});

test('the radio itself is not a node; strings from the radio are bounded', async () => {
  const { store } = await setup();
  store.upsertNode({ id: '!a1b2c3d4', name: 'me', shortName: null, lastHeard: 1, snr: null, hops: null, battery: null, latitude: null, longitude: null, kind: null });
  store.upsertNode({ id: '!0badcafe', name: 'x'.repeat(500) + '\u0007', shortName: null, lastHeard: 1, snr: null, hops: null, battery: null, latitude: null, longitude: null, kind: null });
  const nodes = store.nodeList();
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].name.length, 64);
});

test('the oldest messages go first; queued ones fail after a restart', async () => {
  const { store, dir } = await setup();
  for (let i = 0; i < MAX_MESSAGES + 3; i++) store.addReceived({ target: { kind: 'channel', index: 0 }, from: null, fromName: 'x', text: `m${i}`, snr: null, hops: null });
  store.addSent('ch:0', 'never went out', kim);
  await store.flush();
  const again = new MeshStore(dir);
  await again.onModuleInit();
  const page = again.page('ch:0', kim);
  assert.equal(page.more, true);
  const last = page.messages[page.messages.length - 1];
  assert.equal(last.text, 'never went out');
  assert.equal(last.state, 'failed');
  assert.equal(again.radio?.name, 'Base camp');
});
