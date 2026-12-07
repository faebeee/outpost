import assert from 'node:assert/strict';
import { test } from 'node:test';
import { caProof } from './peer-auth';
import { plainBase, secureBase } from './peer-url';

test('one port, two schemes', () => {
  assert.equal(secureBase('http://10.42.0.5:8080'), 'https://10.42.0.5:8080');
  assert.equal(plainBase('http://10.42.0.5:8080'), 'http://10.42.0.5:8080');
  assert.equal(secureBase('https://outpost.local'), 'https://outpost.local:443');
  assert.equal(plainBase('https://outpost.local'), 'http://outpost.local:443');
  assert.equal(secureBase('http://[fe80::1]:8080'), 'https://[fe80::1]:8080');
});

test('caProof binds the challenge and the fingerprint to the pairing secret', () => {
  const secret = Buffer.alloc(32, 7);
  const p = caProof(secret, 'a'.repeat(64), 'AB'.repeat(32));
  assert.equal(p, caProof(secret, 'a'.repeat(64), 'ab'.repeat(32)));
  assert.notEqual(p, caProof(secret, 'b'.repeat(64), 'ab'.repeat(32)));
  assert.notEqual(p, caProof(secret, 'a'.repeat(64), 'cd'.repeat(32)));
  assert.notEqual(p, caProof(Buffer.alloc(32, 8), 'a'.repeat(64), 'ab'.repeat(32)));
});
