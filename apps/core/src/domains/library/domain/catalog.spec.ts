import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zimKey } from '../infrastructure/content-dir';
import { CATALOG, STARTER_SET } from './catalog';

const items = CATALOG.flatMap((g) => g.items);

test('catalog: every book is offered once', () => {
  const keys = items.map((i) => i.key);
  assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), []);
  const groups = CATALOG.map((g) => g.id);
  assert.equal(new Set(groups).size, groups.length);
  assert.ok(!groups.includes('other'), '"other" is the group of books added by name');
});

test('catalog: keys are Kiwix names without a date', () => {
  for (const i of items) assert.equal(zimKey(`${i.key}_2026-12.zim`), i.key, i.key);
});

test('catalog: every entry has a title, a description, a size and a language', () => {
  for (const i of items) {
    assert.ok(i.title && i.description, i.key);
    assert.ok(i.size > 0, i.key);
    assert.match(i.language, /^[a-z]{3}$/, i.key);
  }
});

test('catalog: the starter set is offered', () => {
  const keys = new Set(items.map((i) => i.key));
  for (const k of STARTER_SET) assert.ok(keys.has(k), k);
});
