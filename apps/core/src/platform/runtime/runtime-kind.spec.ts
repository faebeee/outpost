import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runtimeWhere } from './runtime-kind';

const files = (...paths: string[]) => (p: string) => paths.includes(p);

describe('runtimeWhere', () => {
  it('knows a Podman container by /run/.containerenv', () => {
    assert.deepEqual(runtimeWhere({}, files('/run/.containerenv')), { kind: 'container', engine: 'podman' });
  });
  it('knows a Docker container by /.dockerenv', () => {
    assert.deepEqual(runtimeWhere({}, files('/.dockerenv')), { kind: 'container', engine: 'docker' });
  });
  it('is process mode with OUTPOST_RUNTIME=processes outside a container', () => {
    assert.deepEqual(runtimeWhere({ OUTPOST_RUNTIME: 'processes' }, files()), { kind: 'processes', engine: null });
  });
  it('is a development run otherwise', () => {
    assert.deepEqual(runtimeWhere({}, files()), { kind: 'development', engine: null });
  });
});
