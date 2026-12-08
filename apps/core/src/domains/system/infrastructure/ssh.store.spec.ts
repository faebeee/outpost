import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { STUCK_AFTER, SshStore } from './ssh.store';

const fresh = () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'ssh-')), 'ssh');
  mkdirSync(dir);
  return dir;
};

test('without the helper the switch is not available', () => {
  const s = SshStore.at(join(tmpdir(), 'ssh-missing-' + Date.now()));
  assert.deepEqual(s.state(), { available: false, server: false, on: false, requested: null, stuck: false, error: null, reportedAt: null });
});

test('reads the helper report and writes the request', () => {
  const dir = fresh();
  writeFileSync(join(dir, 'ssh.json'), '{"server":true,"on":false,"unit":"ssh.service","request":"","error":"","applied_at":1700000000}\n');
  const s = SshStore.at(dir);
  assert.deepEqual(s.state(), { available: true, server: true, on: false, requested: null, stuck: false, error: null, reportedAt: 1700000000000 });
  s.ask(true);
  assert.equal(readFileSync(join(dir, 'ssh.request'), 'utf8'), 'on\n');
  assert.equal(statSync(join(dir, 'ssh.request')).mode & 0o777, 0o644);
  assert.equal(s.state().requested, true);
  assert.equal(s.state(Date.now() + STUCK_AFTER + 1000).stuck, true);
  s.ask(false);
  assert.equal(readFileSync(join(dir, 'ssh.request'), 'utf8'), 'off\n');
  assert.equal(s.state().requested, false);
});

test('ignores broken, oversized and symlinked files', () => {
  const dir = fresh();
  writeFileSync(join(dir, 'other.json'), '{"server":true,"on":true}');
  symlinkSync(join(dir, 'other.json'), join(dir, 'ssh.json'));
  writeFileSync(join(dir, 'ssh.request'), 'maybe\n');
  const s = SshStore.at(dir);
  assert.equal(s.state().available, false);
  assert.equal(s.state().requested, null);
  const dir2 = fresh();
  writeFileSync(join(dir2, 'ssh.json'), JSON.stringify({ on: true, pad: 'x'.repeat(5000) }));
  assert.equal(SshStore.at(dir2).state().available, false);
  writeFileSync(join(dir2, 'ssh.json'), '{not json');
  assert.equal(SshStore.at(dir2).state().available, false);
  writeFileSync(join(dir2, 'ssh.json'), '{"server":true,"on":true,"error":"Could not start ssh.service."}');
  writeFileSync(join(dir2, 'ssh.request'), 'on\n');
  utimesSync(join(dir2, 'ssh.request'), new Date(), new Date());
  const st = SshStore.at(dir2).state();
  assert.equal(st.on, true);
  assert.equal(st.error, 'Could not start ssh.service.');
  assert.equal(st.requested, true);
});
