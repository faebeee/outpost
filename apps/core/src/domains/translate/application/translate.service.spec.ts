import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseEntry, type ModelEntry } from '../infrastructure/catalog';
import { route, serverRoot, splitLines } from './translate.service';

const sha = 'b'.repeat(64);
const f = { name: 'https://models.example/x', size: 1, expectedSha256Hash: sha };
const installed = (...pairs: string[]) => new Map<string, ModelEntry>(pairs.map((p) => [p, parseEntry(p, { model: f, lex: f, vocab: f })!]));

test('a direct model is used when there is one', () => {
  assert.deepEqual(route(installed('de_en', 'en_de'), 'de', 'en')?.map((e) => e.pair), ['de_en']);
});

test('two languages without a direct model go through English', () => {
  assert.deepEqual(route(installed('de_en', 'en_fr'), 'de', 'fr')?.map((e) => e.pair), ['de_en', 'en_fr']);
  assert.equal(route(installed('de_en'), 'de', 'fr'), null);
  assert.equal(route(installed('en_de'), 'de', 'en'), null, 'the other direction does not help');
});

test('lines are translated one by one, blank lines kept in place', () => {
  const { lines, todo } = splitLines('Hallo\r\n\r\n  Welt\n');
  assert.deepEqual(lines, ['Hallo', '', '  Welt', '']);
  assert.deepEqual(todo, [0, 2]);
});

test('the Remote Settings server of a collection', () => {
  assert.equal(serverRoot('https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records'), 'https://firefox.settings.services.mozilla.com/v1/');
  assert.equal(serverRoot('https://mirror.example/settings/v1/buckets/main/collections/x/records'), 'https://mirror.example/settings/v1/');
});

test('a language pair with a script goes through English too', () => {
  assert.deepEqual(route(installed('zh-Hans_en', 'en_ja'), 'zh-Hans', 'ja')?.map((e) => e.pair), ['zh-Hans_en', 'en_ja']);
});
