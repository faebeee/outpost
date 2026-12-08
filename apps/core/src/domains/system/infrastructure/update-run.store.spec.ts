import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LOG_LINES, RUN_LIMIT, STUCK_AFTER, UpdateRunStore } from './update-run.store';

const fresh = () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'upd-')), 'update-run');
  mkdirSync(dir);
  return dir;
};
const report = (dir: string, r: Record<string, unknown>) => writeFileSync(join(dir, 'run.json'), JSON.stringify(r));

test('without the runner installing is not available', () => {
  const s = UpdateRunStore.at(fresh());
  assert.equal(s.state().enabled, false);
  assert.equal(s.state().state, 'ready');
});

test('ready, asked, running, done: the states the app sees', () => {
  const dir = fresh();
  const s = UpdateRunStore.at(dir);
  report(dir, { state: 'ready', from: '', to: '', started_at: null, finished_at: null, exit: null, error: '' });
  assert.deepEqual({ ...s.state(), image: false }, {
    enabled: true, state: 'ready', stuck: false, from: null, to: null, startedAt: null, finishedAt: null, error: null, log: [], image: false,
  });
  s.ask();
  assert.equal(readFileSync(join(dir, 'request'), 'utf8'), 'install\n');
  assert.equal(s.state().state, 'requested');
  assert.equal(s.state(Date.now() + STUCK_AFTER + 1000).stuck, true);

  const started = Math.floor(Date.now() / 1000);
  report(dir, { state: 'running', from: '0.11.0', to: '', started_at: started, finished_at: null, exit: null, error: '' });
  writeFileSync(join(dir, 'run.log'), '\x1b[1;34m[info]\x1b[0m Fetching\r\nline two\n\n');
  // the runner removed the request; while it runs a new one waits
  assert.equal(s.state().state, 'running');
  assert.deepEqual(s.state().log, ['[info] Fetching', 'line two']);

  report(dir, { state: 'done', from: '0.11.0', to: '0.12.0', started_at: started, finished_at: started + 300, exit: 0, error: '' });
  const done = s.state();
  assert.equal(done.state, 'requested', 'the request file is still there');
  writeFileSync(join(dir, 'request'), '');
  const after = s.state();
  assert.equal(after.state, 'done');
  assert.equal(after.to, '0.12.0');
  assert.equal(after.finishedAt, (started + 300) * 1000);
  assert.equal(after.error, null);
});

test('failed and cut-off runs carry an error; CORE_UPDATE_INSTALL=false disables', () => {
  const dir = fresh();
  report(dir, { state: 'failed', from: '0.11.0', to: '0.11.0', started_at: 1, finished_at: 2, exit: 1, error: 'No release' });
  assert.equal(UpdateRunStore.at(dir).state().error, 'No release');
  assert.equal(UpdateRunStore.at(dir, false).state().enabled, false);
  const old = Math.floor((Date.now() - RUN_LIMIT - 60_000) / 1000);
  report(dir, { state: 'running', from: '0.11.0', started_at: old });
  const cut = UpdateRunStore.at(dir).state();
  assert.equal(cut.state, 'failed');
  assert.match(cut.error ?? '', /cut off/);
});

test('the log: only its end, symlinks and broken reports ignored', () => {
  const dir = fresh();
  report(dir, { state: 'running', started_at: Math.floor(Date.now() / 1000) });
  writeFileSync(join(dir, 'run.log'), Array.from({ length: 5000 }, (_, i) => `line ${i}`).join('\n'));
  const log = UpdateRunStore.at(dir).state().log;
  assert.equal(log.length, LOG_LINES);
  assert.equal(log.at(-1), 'line 4999');
  const dir2 = fresh();
  writeFileSync(join(dir2, 'elsewhere.json'), '{"state":"ready"}');
  symlinkSync(join(dir2, 'elsewhere.json'), join(dir2, 'run.json'));
  assert.equal(UpdateRunStore.at(dir2).state().enabled, false);
  writeFileSync(join(dir2, 'x'), '');
  const dir3 = fresh();
  writeFileSync(join(dir3, 'run.json'), '{broken');
  assert.equal(UpdateRunStore.at(dir3).state().enabled, false);
});

test('process mode without systemd: ask() starts the runner itself, detached, without core settings', async () => {
  const dir = fresh();
  report(dir, { state: 'ready' });
  const root = join(dir, '..', 'checkout');
  mkdirSync(join(root, 'lib'), { recursive: true });
  const script = join(root, 'lib', 'run-update.sh');
  writeFileSync(script, `#!/bin/sh\nprintf '%s|%s|%s' "$(pwd)" "\${PORT:-none}" "$(cat '${dir}/request')" > '${dir}/ran'\n`, { mode: 0o755 });
  process.env.PORT = '8080';
  UpdateRunStore.at(dir, true, script).ask();
  for (let i = 0; i < 50 && !existsSync(join(dir, 'ran')); i++) await new Promise((r) => setTimeout(r, 50));
  const [cwd, port, request] = readFileSync(join(dir, 'ran'), 'utf8').split('|');
  assert.equal(realpathSync(cwd!), realpathSync(root));
  assert.equal(port, 'none', "core's settings stay out");
  assert.equal(request, 'install');
});
