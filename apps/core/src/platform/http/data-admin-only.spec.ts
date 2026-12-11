import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LibraryController } from '../../domains/library/api/library.controller';
import { MapsController } from '../../domains/maps/api/maps.controller';
import { ADMIN_ONLY } from './security.guard';

/**
 * The data of the modules (map regions, books) is chosen, downloaded and
 * deleted by admins only, on the Setup screen: core refuses it to users
 * (403), so a script can't do what the screens don't offer. Reading and
 * following a download's progress stays open to every account.
 */
const adminOnly = (cls: { prototype: object }, method: string) =>
  Reflect.getMetadata(ADMIN_ONLY, (cls.prototype as Record<string, object>)[method]) === true;

test('maps: the first-run setup, region search, downloads and deletes are admins only', () => {
  for (const m of ['setup', 'places', 'createDownload', 'confirmDownload', 'partialDownloads', 'resumeDownload', 'discardDownload', 'pauseJob', 'cancelJob', 'deleteRegion']) {
    assert.ok(adminOnly(MapsController, m), `MapsController.${m}`);
  }
  for (const m of ['status', 'regions', 'jobs', 'job', 'pois', 'routes']) assert.ok(!adminOnly(MapsController, m), `MapsController.${m} is for every account`);
});

test('library: the selection, the sync and the files are admins only', () => {
  for (const m of ['select', 'startSync', 'files']) assert.ok(adminOnly(LibraryController, m), `LibraryController.${m}`);
  for (const m of ['books', 'sync', 'search']) assert.ok(!adminOnly(LibraryController, m), `LibraryController.${m} is for every account`);
});
