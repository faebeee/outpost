import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setupSteps } from './setup';

test('setup: a fresh install has nothing done, modules not installed have no step', () => {
  const s = setupSteps({ accounts: 1, storageChosen: null, mapRegions: null, books: 0, supplyItems: 0, backupMade: false });
  assert.deepEqual(
    s.steps.map((x) => [x.id, x.done]),
    [
      ['accounts', false],
      ['library', false],
      ['supplies', false],
      ['backup', false],
    ],
  );
});

test('setup: a second account, a region, a book, an item and a backup make every step done', () => {
  const s = setupSteps({ accounts: 2, storageChosen: true, mapRegions: 1, books: 3, supplyItems: 5, backupMade: true });
  assert.ok(s.steps.every((x) => x.done));
  assert.deepEqual(s.steps.map((x) => x.id), ['accounts', 'storage', 'maps', 'library', 'supplies', 'backup']);
  assert.equal(s.steps.find((x) => x.id === 'library')?.count, 3);
});


test('setup: the storage choice is a step only where it can be made, right after the accounts', () => {
  const open = setupSteps({ accounts: 1, storageChosen: false, mapRegions: 0, books: null, supplyItems: null, backupMade: false });
  assert.deepEqual(open.steps.slice(0, 3).map((x) => [x.id, x.done]), [['accounts', false], ['storage', false], ['maps', false]]);
  const none = setupSteps({ accounts: 1, storageChosen: null, mapRegions: 0, books: null, supplyItems: null, backupMade: false });
  assert.ok(!none.steps.some((x) => x.id === 'storage'));
});
