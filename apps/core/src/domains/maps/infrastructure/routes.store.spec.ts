import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HybridClock } from '../../../platform/instance/hlc';
import type { InstanceService } from '../../../platform/instance/instance.service';
import type { SessionUser } from '../../../platform/auth/auth.service';

const dir = mkdtempSync(join(tmpdir(), 'routes-'));
process.env.DATA_DIR = join(dir, 'core');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { RoutesStore } = require('./routes.store') as typeof import('./routes.store');

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const ann = { id: 'u1', username: 'ann', role: 'user' } as SessionUser;
const bob = { id: 'u2', username: 'bob', role: 'user' } as SessionUser;
const admin = { id: 'u3', username: 'root', role: 'admin' } as SessionUser;
const line = [
  [7.44, 46.95],
  [7.45, 46.96],
];

function store(id: string, name: string) {
  const clock = new HybridClock(id, Date.now);
  return new RoutesStore({ id, name, now: () => clock.now(), receive: (h: string) => clock.receive(h) } as unknown as InstanceService);
}

test('create checks points, rounds them, defaults to foot; anyone edits, the creator or an admin deletes', async () => {
  const a = store(A, 'A');
  await a.load();
  const r = await a.create({ name: ' Bridge ', points: [[7.123456789, 46.1], [7.2, 46.2]] }, ann);
  assert.equal(r.name, 'Bridge');
  assert.equal(r.travel, 'foot');
  assert.deepEqual(r.points[0], [7.123457, 46.1]);
  assert.equal(r.createdBy, 'ann');
  assert.equal(r.canDelete, true);
  assert.equal(a.get(r.id, bob)?.canDelete, false);
  assert.equal(a.get(r.id, admin)?.canDelete, true);

  await assert.rejects(a.create({ name: 'x', points: [[0, 0]] }, ann), /at least 2 points/);
  await assert.rejects(a.create({ name: 'x', points: [[0, 0], [0, 91]] }, ann), /lat must be between/);
  await assert.rejects(a.create({ name: 'x', points: [[0, 0], [1]] as number[][] }, ann), /must be \[lon, lat\]/);
  await assert.rejects(a.create({ name: 'x', points: Array.from({ length: 501 }, () => [0, 0]) }, ann), /at most 500 points/);
  await assert.rejects(a.create({ name: 'x', travel: 'boat' as never, points: line }, ann), /travel must be one of/);

  const u = await a.update(r.id, { travel: 'car', note: ' check the ford ' }, bob);
  assert.equal(u.travel, 'car');
  assert.equal(u.note, 'check the ford');
  assert.equal(u.createdBy, 'ann');

  await assert.rejects(a.remove(r.id, bob), /Only an admin or whoever drew it/);
  assert.equal(await a.remove(r.id, ann), 'Bridge');
  assert.equal(a.get(r.id, ann), undefined);
  const c = a.changes(0, null);
  assert.equal(c.routes.length, 0);
  assert.equal(c.tombstones.length, 1);

  // saved: a new store reads the same
  const again = store(A, 'A');
  await again.load();
  assert.equal(again.count(), 0);
  assert.equal(again.changes(0, null).tombstones.length, 1);
});

test('sync: boxes pick routes touching them, the later change wins, a remote route is an admin\'s to delete', async () => {
  const a = store(A, 'A');
  const b = store(B, 'B');
  const near = await a.create({ name: 'Near', points: [[7.4, 46.9], [9, 48]] }, ann);
  await a.create({ name: 'Far', points: [[100, 10], [101, 11]] }, ann);
  const page = a.changes(0, [[7, 46, 8, 47]]);
  assert.deepEqual(page.routes.map((r) => r.name), ['Near']);
  assert.equal('createdBy' in page.routes[0], false, 'the creator stays on its outpost');

  assert.deepEqual(await b.applyRemote(page.routes, page.tombstones), { added: 1, updated: 0, deleted: 0, skipped: 0 });
  const there = b.get(near.id, bob)!;
  assert.equal(there.createdBy, null);
  assert.equal(there.originName, 'A');
  assert.equal(there.canDelete, false);
  assert.equal(b.get(near.id, admin)?.canDelete, true);

  const old = page.routes[0];
  await b.update(near.id, { name: 'Near, changed' }, bob);
  const fromB = b.changes(0, null);
  assert.equal((await a.applyRemote(fromB.routes, [])).updated, 1);
  assert.equal(a.get(near.id, ann)?.name, 'Near, changed');
  assert.equal(a.get(near.id, ann)?.createdBy, 'ann', 'a change from elsewhere keeps the creator here');
  assert.equal((await a.applyRemote([old], [])).updated, 0);

  await b.remove(near.id, admin);
  assert.equal((await a.applyRemote([], b.changes(0, null).tombstones)).deleted, 1);
  assert.equal((await a.applyRemote([old], [])).added, 0, 'an old copy does not bring it back');

  const bad = await a.applyRemote([{ id: 'x' }, { ...old, id: '00000000-0000-4000-8000-000000000099', points: [[0, 0]] }, { ...old, id: '00000000-0000-4000-8000-000000000098', travel: 'boat' }], []);
  assert.deepEqual(bad, { added: 1, updated: 0, deleted: 0, skipped: 2 });
  assert.equal(a.get('00000000-0000-4000-8000-000000000098', ann)?.travel, 'foot');
});
