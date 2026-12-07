import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// ModulesService reads DATA_DIR (modules.json) when it is loaded, the registry APPS_DIR: set them first
const root = mkdtempSync(join(tmpdir(), 'features-'));
process.env.DATA_DIR = join(root, 'data');
process.env.APPS_DIR = join(root, 'apps');
process.env.MODULES = 'maps';
const manifest = (id: string, extra: Record<string, unknown>) => {
  mkdirSync(join(root, 'apps', id), { recursive: true });
  writeFileSync(join(root, 'apps', id, 'module.json'), JSON.stringify({ id, label: id[0].toUpperCase() + id.slice(1), service: 'core', path: `/${id}/`, ...extra }));
};
manifest('board', { optional: false, switchable: true });
manifest('logs', { optional: false });
manifest('maps', { optional: true, switchable: true });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { turnedOffFeature } = require('./feature-gate') as typeof import('./feature-gate');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ModulesService } = require('./modules.service') as typeof import('./modules.service');

test('a turned-off feature owns /api/<id> and everything under it, however it is spelled', () => {
  const off = ['board', 'notes'];
  for (const p of ['/api/board', '/api/board/', '/api/board/posts', '/API/Board/posts', '//api//board/posts', '/api/notes/x/y']) {
    assert.ok(turnedOffFeature(p, off), p);
  }
  for (const p of ['/api/boards', '/api/boardx/posts', '/api/supplies', '/board', '/svc/board/x', '/api']) {
    assert.equal(turnedOffFeature(p, off), null, p);
  }
  assert.equal(turnedOffFeature('/api/board/posts', []), null);
});

function service() {
  const podman = { ready: Promise.resolve(), run: async () => undefined };
  const runtime = { refresh: async () => undefined, containers: { list: [] } };
  return new ModulesService(podman as never, runtime as never);
}

test('a switchable screen turns off and on, survives a restart, and others refuse', async () => {
  const a = service();
  await a.onModuleInit();
  const switched: unknown[] = [];
  a.switched$.subscribe((s) => switched.push(s));
  assert.equal(a.isInstalled('board'), true);
  const board = a.list().find((m) => m.id === 'board')!;
  assert.equal(board.switchable, true);
  assert.equal(board.controllable, true);

  const off = await a.stop('board');
  assert.equal(off.enabled, false);
  assert.equal(off.state, 'exited');
  assert.equal(off.installed, true, 'still there: the gate says "turned off", not "not installed"');
  assert.equal(a.isInstalled('board'), false, 'Home, search and the Assistant leave it out');
  assert.deepEqual(a.turnedOffIds(), ['board']);
  assert.deepEqual(switched, [{ id: 'board', on: false }]);
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'data', 'modules.json'), 'utf8')).off, ['board']);

  // after a restart
  const b = service();
  await b.onModuleInit();
  assert.deepEqual(b.turnedOffIds(), ['board']);
  await b.start('board');
  assert.equal(b.isInstalled('board'), true);
  assert.deepEqual(b.turnedOffIds(), []);

  // a screen without the flag stays always on
  await assert.rejects(b.stop('logs'), /always on/);
  assert.equal(b.list().find((m) => m.id === 'logs')!.switchable, false);
  // an optional module is never a "feature", even with the flag
  assert.equal(b.list().find((m) => m.id === 'maps')!.switchable, false);
});
