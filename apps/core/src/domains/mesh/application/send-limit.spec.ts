import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SendLimit } from './send-limit';

test('each account gets half the minute, the outpost the whole of it', () => {
  let t = 1_000_000;
  const limit = new SendLimit(6, () => t);
  assert.equal(limit.perAccount, 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(limit.wait('kim'), 0);
    limit.take('kim');
  }
  // kim used her share; sam still may
  assert.equal(limit.wait('kim'), 60);
  for (let i = 0; i < 3; i++) {
    assert.equal(limit.wait('sam'), 0);
    limit.take('sam');
  }
  // the outpost's minute is used up, for a third account too
  assert.equal(limit.wait('alex'), 60);
  t += 30_000;
  assert.equal(limit.wait('alex'), 30);
  t += 30_000;
  assert.equal(limit.wait('alex'), 0);
  assert.equal(limit.wait('kim'), 0);
});

test('one message a minute still lets an account send one', () => {
  const limit = new SendLimit(1, () => 0);
  assert.equal(limit.perAccount, 1);
  assert.equal(limit.wait('kim'), 0);
});
