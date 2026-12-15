import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LocationService } from './location.service';

test('no source, or one without a position: no location; a failing source is skipped', () => {
  const location = new LocationService();
  assert.equal(location.current(), null);
  location.register('mesh', () => null);
  assert.equal(location.current(), null);
  location.register('mesh', () => {
    throw new Error('broken');
  });
  assert.equal(location.current(), null);
  location.register('mesh', () => ({ latitude: 1, longitude: 2, at: 3, from: 'Valley' }));
  assert.deepEqual(location.current(), { latitude: 1, longitude: 2, at: 3, from: 'Valley', source: 'mesh' });
});
