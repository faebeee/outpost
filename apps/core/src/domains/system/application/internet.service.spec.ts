import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interfacesKey, offlineDelay } from './internet.service';

test('offline checks spread out up to 15 minutes', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map((n) => offlineDelay(n, 60_000) / 60_000), [1, 2, 4, 8, 15, 15, 15]);
});

test('the interfaces key follows addresses, not order or loopback', () => {
  const a = { wlan0: [{ address: '10.42.0.1', internal: false }], lo: [{ address: '127.0.0.1', internal: true }] } as never;
  const b = { lo: [{ address: '127.0.0.1', internal: true }], wlan0: [{ address: '10.42.0.1', internal: false }] } as never;
  const c = { wlan0: [{ address: '10.42.0.1', internal: false }], eth0: [{ address: '192.168.1.5', internal: false }] } as never;
  assert.equal(interfacesKey(a), interfacesKey(b));
  assert.notEqual(interfacesKey(a), interfacesKey(c));
});
