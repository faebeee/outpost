import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanName } from './instance.service';

test('instance name: one line, no control characters, at most 40 characters', () => {
  assert.equal(cleanName('  Basecamp  '), 'Basecamp');
  assert.equal(cleanName('Base\ncamp\t\u0007 North'), 'Base camp North');
  assert.equal(cleanName('a b'), 'a b');
  assert.equal(cleanName('x'.repeat(60)).length, 40);
  assert.equal(cleanName(`${'y'.repeat(39)} z`), 'y'.repeat(39));
  assert.equal(cleanName('\n\t '), '');
  assert.equal(cleanName('Hütte am Fluss 🏕'), 'Hütte am Fluss 🏕');
});
