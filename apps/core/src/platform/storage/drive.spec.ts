import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// MODULE_DIRS reads the environment when it is loaded: set it up first
const root = mkdtempSync(join(tmpdir(), 'drive-'));
const drive = join(root, 'media', 'Data', 'outpost');
const sd = join(root, 'data');
for (const [k, v] of Object.entries({
  OUTPOST_LARGE_DATA_DIR: drive,
  MAPS_DATA_DIR: join(drive, 'maps'),
  MAPS_ASSETS_DIR: join(drive, 'maps-assets'),
  KNOWLEDGE_CONTENT_DIR: join(drive, 'knowledge'),
  FILES_DATA_DIR: join(drive, 'files'),
  FILES_DIR: join(drive, 'files'),
  NETWORK_DATA_DIR: join(sd, 'network'),
})) {
  process.env[k] = v;
}
for (const k of ['MAPS_PATH', 'MAPS_ASSETS_PATH', 'KNOWLEDGE_PATH']) delete process.env[k];

const load = () => import('./drive');

test('the drive is missing until every large folder on it has its marker', async () => {
  const d = await load();
  assert.equal(d.driveDir(), drive);
  assert.equal(d.driveFolders().length, 4);
  // not mounted: nothing there
  assert.equal(d.driveMissingNow(), true);
  // a folder made on the SD card in the drive's place has no marker
  for (const f of ['maps', 'maps-assets', 'knowledge', 'files']) mkdirSync(join(drive, f), { recursive: true });
  assert.equal(d.driveMissingNow(), true);
  for (const f of ['maps', 'maps-assets', 'knowledge', 'files']) writeFileSync(join(drive, f, d.DRIVE_MARKER), 'x');
  assert.equal(d.driveMissingNow(), false);
  // the answer at the start stays for this run
  d.resetDriveCheck();
  assert.equal(d.driveMissingAtStart(), false);
  rmSync(join(drive, 'maps', d.DRIVE_MARKER));
  assert.equal(d.driveMissingNow(), true);
  assert.equal(d.driveMissingAtStart(), false);
});

test('a folder outside the drive is not checked; without a drive nothing is', async () => {
  const d = await load();
  process.env.KNOWLEDGE_CONTENT_DIR = join(sd, 'knowledge');
  assert.equal(d.driveFolders().length, 3);
  process.env.OUTPOST_LARGE_DATA_DIR = '';
  assert.equal(d.driveDir(), null);
  assert.deepEqual(d.driveFolders(), []);
  assert.equal(d.driveMissingNow(), false);
});
