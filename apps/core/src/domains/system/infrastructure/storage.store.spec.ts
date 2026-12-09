import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { STUCK_AFTER, StorageStore } from './storage.store';

const fresh = () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'storage-')), 'storage');
  mkdirSync(dir);
  return dir;
};

/** A report as host/storage/outpost-storage.sh writes it. */
const report = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    reported_at: 1700000000,
    data_dir: '/home/outpost/outpost/data',
    data_free: 40e9,
    large_dir: null,
    large_present: false,
    large_uuid: null,
    drives: [{ uuid: '1234-ABCD', label: 'Data', fstype: 'exfat', size: 500e9, mount: null, free: null, supported: true }],
    run: { state: null, request: null, started_at: null, finished_at: null, error: null },
    ...over,
  });

test('without the helper there is no choice', () => {
  const s = StorageStore.at(join(tmpdir(), 'storage-missing-' + Date.now())).state();
  assert.equal(s.available, false);
  assert.equal(s.chosen, false);
  assert.deepEqual(s.drives, []);
  assert.equal(s.run.state, 'idle');
});

test('reads the drives, and asks for one, the data folder or a scan', () => {
  const dir = fresh();
  writeFileSync(join(dir, 'storage.json'), report());
  const store = StorageStore.at(dir);
  const s = store.state();
  assert.equal(s.available, true);
  assert.equal(s.location, 'data');
  assert.equal(s.dataFree, 40e9);
  assert.equal(s.reportedAt, 1700000000000);
  assert.deepEqual(s.drives, [{ uuid: '1234-ABCD', label: 'Data', fsType: 'exfat', size: 500e9, mountPoint: null, free: null, supported: true, inUse: false }]);
  assert.equal(s.chosen, false);

  store.ask({ target: 'drive', uuid: '1234-ABCD' });
  assert.equal(readFileSync(join(dir, 'storage.request'), 'utf8'), 'use 1234-ABCD\n');
  assert.equal(statSync(join(dir, 'storage.request')).mode & 0o777, 0o644);
  assert.equal(store.state().requested, '1234-ABCD');
  assert.equal(store.state(Date.now() + STUCK_AFTER + 1000).stuck, true);
  store.ask({ target: 'data' });
  assert.equal(readFileSync(join(dir, 'storage.request'), 'utf8'), 'sd\n');
  assert.equal(store.state().requested, 'data');
  store.ask({ target: 'scan' });
  assert.equal(store.state().requested, 'scan');
  assert.throws(() => store.ask({ target: 'drive', uuid: '../x\nsd' }));

  store.markChosen();
  assert.equal(store.state().chosen, true);
});

test('a drive in use, and the last move', () => {
  const dir = fresh();
  writeFileSync(
    join(dir, 'storage.json'),
    report({
      large_dir: '/media/Data/outpost',
      large_present: true,
      large_uuid: '1234-ABCD',
      drives: [{ uuid: '1234-ABCD', label: 'Data', fstype: 'exfat', size: 500e9, mount: '/media/Data', free: 400e9, supported: true }],
      run: { state: 'failed', request: 'use 1234-ABCD', started_at: 1700000100, finished_at: 1700000200, error: 'Not enough space' },
    }),
  );
  const s = StorageStore.at(dir).state();
  assert.equal(s.location, 'drive');
  assert.equal(s.largeDir, '/media/Data/outpost');
  assert.equal(s.largePresent, true);
  assert.equal(s.drives[0].inUse, true);
  assert.equal(s.drives[0].mountPoint, '/media/Data');
  // a drive in use counts as chosen without chosen.json
  assert.equal(s.chosen, true);
  assert.deepEqual(s.run, { state: 'failed', target: '1234-ABCD', startedAt: 1700000100000, finishedAt: 1700000200000, error: 'Not enough space' });
});

test('ignores broken, oversized and symlinked files, and drives without a plain UUID', () => {
  const dir = fresh();
  writeFileSync(join(dir, 'other.json'), report());
  symlinkSync(join(dir, 'other.json'), join(dir, 'storage.json'));
  writeFileSync(join(dir, 'storage.request'), 'use ../../etc\n');
  const store = StorageStore.at(dir);
  assert.equal(store.state().available, false);
  assert.equal(store.state().requested, null);

  const dir2 = fresh();
  writeFileSync(join(dir2, 'storage.json'), report({ drives: [{ uuid: 'a b' }, { uuid: 'OK-1', supported: 'yes' }, 'x'], run: { state: 'weird' } }));
  const s = StorageStore.at(dir2).state();
  assert.deepEqual(s.drives.map((d) => [d.uuid, d.supported]), [['OK-1', false]]);
  assert.equal(s.run.state, 'idle');

  const dir3 = fresh();
  writeFileSync(join(dir3, 'storage.json'), 'x'.repeat(70 * 1024));
  assert.equal(StorageStore.at(dir3).state().available, false);
});
