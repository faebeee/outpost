import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { SessionUser } from '../../../platform/auth/auth.service';
import type { UsersStore } from '../../../platform/auth/users.store';

// JsonFile reads DATA_DIR when it is loaded: set it first
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'chat-'));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ChatStore, MAX_MESSAGES, MAX_PER_MINUTE } = require('./chat.store') as typeof import('./chat.store');

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const admin: SessionUser = { id: id(1), username: 'admin', role: 'admin' };
const kim: SessionUser = { id: id(2), username: 'kim', role: 'user' };
const sam: SessionUser = { id: id(3), username: 'sam', role: 'user' };

function setup(accounts: SessionUser[] = [admin, kim, sam]) {
  const list = accounts.map((u) => ({ ...u, passwordHash: '', createdAt: 0 }));
  const users = { list: () => list, byId: (i: string) => list.find((u) => u.id === i) } as unknown as UsersStore;
  const store = new ChatStore(users);
  return { store, list };
}

test('a private conversation is read by its two members only, admins included', async () => {
  const { store } = setup();
  await store.send(store.keyFor(sam.id, kim, true), 'hi sam', kim);
  // sam sees it under kim's id, kim under sam's
  assert.equal(store.page(store.keyFor(kim.id, sam), sam).messages[0].text, 'hi sam');
  assert.equal(store.page(store.keyFor(sam.id, kim), kim).messages[0].conversation, sam.id);
  // the admin's conversation "with kim" is another one: empty
  assert.deepEqual(store.page(store.keyFor(kim.id, admin), admin).messages, []);
  assert.deepEqual(store.conversations(admin).map((c) => c.id), ['everyone']);
  assert.equal(store.unread(admin), 0);
  // nor can anyone address a conversation with themselves or a made-up account
  assert.throws(() => store.keyFor(kim.id, kim));
  assert.throws(() => store.keyFor(id(9), kim));
});

test('unread counts others\' messages until read, and sending counts as read', async () => {
  const { store } = setup();
  const m1 = await store.send('everyone', 'one', kim);
  await store.send('everyone', 'two', kim);
  assert.equal(store.unread(sam), 2);
  assert.equal(store.unread(kim), 0);
  store.read('everyone', m1.id, sam);
  assert.equal(store.conversations(sam)[0].unread, 1);
  // read only goes forward
  store.read('everyone', 0, sam);
  assert.equal(store.unread(sam), 1);
  await store.send('everyone', 'three', sam);
  assert.equal(store.unread(sam), 0);
});

test('a message is deleted by whoever wrote it, or an admin in the room only', async () => {
  const { store } = setup();
  const room = await store.send('everyone', 'room', kim);
  const dmKey = store.keyFor(admin.id, kim, true);
  const dm = await store.send(dmKey, 'private', kim);
  await assert.rejects(store.remove('everyone', room.id, sam), /Only whoever wrote it/);
  await store.remove('everyone', room.id, admin);
  // a private message: not even the admin it was sent to
  await assert.rejects(store.remove(dmKey, dm.id, admin), /Only whoever wrote it/);
  await store.remove(dmKey, dm.id, kim);
  assert.equal(store.unread(admin), 0);
});

test('a deleted account\'s conversation stays readable but takes no new messages', async () => {
  const { store, list } = setup();
  await store.send(store.keyFor(sam.id, kim, true), 'bye', sam);
  list.splice(list.findIndex((u) => u.id === sam.id), 1);
  const conv = store.conversations(kim).find((c) => c.id === sam.id);
  assert.equal(conv?.gone, true);
  assert.equal(conv?.name, 'sam');
  assert.equal(store.page(store.keyFor(sam.id, kim), kim).messages.length, 1);
  assert.throws(() => store.keyFor(sam.id, kim, true), /no longer exists/);
});

test('the oldest messages go past MAX_MESSAGES; an account is braked past MAX_PER_MINUTE', async () => {
  const { store } = setup();
  const many: SessionUser[] = Array.from({ length: Math.ceil((MAX_MESSAGES + 10) / MAX_PER_MINUTE) }, (_, i) => ({ id: `u${i}`, username: `u${i}`, role: 'user' }));
  let sent = 0;
  for (const u of many) for (let i = 0; i < MAX_PER_MINUTE && sent < MAX_MESSAGES + 10; i++, sent++) await store.send('everyone', `m${sent}`, u);
  const first = store.page('everyone', kim, 11).messages;
  assert.equal(first.length, 0, 'the first 10 are gone');
  assert.equal(store.page('everyone', kim).messages.at(-1)?.text, `m${MAX_MESSAGES + 9}`);
  for (let i = 0; i < MAX_PER_MINUTE; i++) await store.send('everyone', 'x', kim);
  await assert.rejects(store.send('everyone', 'one too many', kim), /too fast/);
});
