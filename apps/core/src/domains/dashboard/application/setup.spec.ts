import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setupSteps } from './setup';

test('setup: a fresh install has nothing done, modules not installed have no step', () => {
  const s = setupSteps({ wifi: null, accounts: 1, mapRegions: null, books: 0, supplyItems: 0, backupMade: false });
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
  const s = setupSteps({ wifi: { done: true }, accounts: 2, mapRegions: 1, books: 3, supplyItems: 5, backupMade: true });
  assert.ok(s.steps.every((x) => x.done));
  assert.deepEqual(s.steps.map((x) => x.id), ['wifi', 'accounts', 'maps', 'library', 'supplies', 'backup']);
  assert.equal(s.steps.find((x) => x.id === 'library')?.count, 3);
});

test('setup: the Wi-Fi comes first while it is due (the Outpost OS image), and has no step without it', () => {
  const due = setupSteps({ wifi: { done: false }, accounts: 1, mapRegions: null, books: null, supplyItems: null, backupMade: false });
  assert.deepEqual(due.steps[0], { id: 'wifi', done: false, count: 0 });
  const none = setupSteps({ wifi: null, accounts: 1, mapRegions: null, books: null, supplyItems: null, backupMade: false });
  assert.ok(!none.steps.some((x) => x.id === 'wifi'));
});
