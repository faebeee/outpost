import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { assertEncrypted } from './application/peer-guard.service';

describe('PeerGuard: sync over HTTPS only', () => {
  const req = (remoteAddress: string, secure: boolean) => ({ secure, socket: { remoteAddress } }) as never;
  it('refuses plain HTTP from another device (426), takes HTTPS and loopback', () => {
    assert.throws(() => assertEncrypted(req('192.168.1.20', false)), (e: { getStatus(): number }) => e.getStatus() === 426);
    assert.doesNotThrow(() => assertEncrypted(req('192.168.1.20', true)));
    assert.doesNotThrow(() => assertEncrypted(req('127.0.0.1', false)));
  });
});

/**
 * Two real outposts (dist-test/main.js, separate processes and data
 * folders) on loopback: pairing pins each other's certificate, a board post
 * goes over the pinned HTTPS, and a new certificate authority on one side
 * is pinned again at the next sync. (Loopback is exempt from the plain
 * HTTP refusal; that part is tested above.)
 */
const MAIN = join(__dirname, '..', '..', 'main.js');
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });

class Outpost {
  proc?: ChildProcess;
  log = '';
  readonly dir = mkdtempSync(join(tmpdir(), 'outpost-sync-'));
  constructor(readonly port: number) {}

  async start(): Promise<void> {
    this.proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', MAIN], {
      env: {
        ...process.env,
        DATA_DIR: join(this.dir, 'core'),
        FILES_DIR: join(this.dir, 'files'),
        HOST_ROOT: this.dir,
        PORT: String(this.port),
        HOST: '127.0.0.1',
        NODE_ENV: 'production',
        CORE_UPDATE_CHECK: 'false',
        SYNC_DISCOVERY: 'false',
        // Maps installed, for the places and routes that travel with it (no regions needed)
        MODULES: 'maps,translate',
        MAPS_PATH: join(this.dir, 'maps'),
        MAPS_ASSETS_PATH: join(this.dir, 'maps-assets'),
        // Translate, for its languages (made up below; the catalog is never reached)
        TRANSLATE_PATH: join(this.dir, 'translate'),
        TRANSLATE_CATALOG_URL: 'https://127.0.0.1:1/catalog.json',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.proc.stdout!.on('data', (d) => (this.log += d));
    this.proc.stderr!.on('data', (d) => (this.log += d));
    for (let i = 0; i < 120; i++) {
      try {
        if ((await fetch(`http://127.0.0.1:${this.port}/api/auth/state`)).ok) return;
      } catch {
        // not up yet
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`core on ${this.port} did not start:\n${this.log}`);
  }

  async stop(): Promise<void> {
    const p = this.proc;
    if (!p || p.exitCode !== null) return;
    await new Promise<void>((r) => {
      p.once('exit', () => r());
      p.kill('SIGTERM');
    });
  }

  async api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    const token = readFileSync(join(this.dir, 'core', 'cli.token'), 'utf8').trim();
    const res = await fetch(`http://127.0.0.1:${this.port}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'X-Pi-Monitor': '1', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  pinnedCa(peerId: string): string | undefined {
    const file = JSON.parse(readFileSync(join(this.dir, 'core', 'sync', 'peers.json'), 'utf8')) as { peers: { id: string; ca?: string }[] };
    return file.peers.find((p) => p.id === peerId)?.ca;
  }

  caPem(): string {
    return readFileSync(join(this.dir, 'core', 'tls', 'ca.crt'), 'utf8');
  }
}

/** A made-up installed model (models/<pair>/): files of a few bytes and the entry.json the store reads. */
function fakeModel(o: Outpost, pair: string): void {
  const dir = join(o.dir, 'translate', 'models', pair);
  mkdirSync(dir, { recursive: true });
  const entry: Record<string, unknown> = { version: '1.0', config: { 'gemm-precision': 'int8shiftAll' } };
  for (const [part, file] of [['model', 'model.bin'], ['lex', 'lex.bin'], ['vocab', 'vocab.spm']]) {
    const body = Buffer.from(`${pair} ${part} `.repeat(50));
    writeFileSync(join(dir, file), body);
    entry[part] = { name: `https://example.invalid/${pair}/${file}`, size: body.length, expectedSha256Hash: createHash('sha256').update(body).digest('hex') };
  }
  writeFileSync(join(dir, 'entry.json'), JSON.stringify(entry));
}

const fileHash = (o: Outpost, pair: string, file: string) => createHash('sha256').update(readFileSync(join(o.dir, 'translate', 'models', pair, file))).digest('hex');

type Languages = { languages: { code: string; state: string; toEnglish: boolean; fromEnglish: boolean }[] };
const installedLanguages = async (o: Outpost) => (await o.api<Languages>('GET', '/api/translate/languages')).languages.filter((l) => l.state === 'installed').map((l) => l.code).sort();

/** Waits for the run (export, import) to end; its state. */
async function runEnd(o: Outpost): Promise<{ state: string; path: string | null; error: string | null; results?: unknown; log?: string[] }> {
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const run = (await o.api<{ run?: { state: string; path: string | null; error: string | null; results?: unknown; log?: string[] } | null }>('GET', '/api/sync/status')).run;
    if (run && run.state !== 'running') return run;
  }
  throw new Error('the run did not finish');
}

type Status = { peers: { id: string; lastSync: { ok: boolean; summary: string; error: string | null } | null }[]; run?: { state?: string } | null };

async function syncNow(from: Outpost, peerId: string): Promise<NonNullable<Status['peers'][number]['lastSync']>> {
  const before = (await from.api<Status>('GET', '/api/sync/status')).peers.find((p) => p.id === peerId)?.lastSync;
  await from.api('POST', `/api/sync/peers/${peerId}/run`, {});
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const last = (await from.api<Status>('GET', '/api/sync/status')).peers.find((p) => p.id === peerId)?.lastSync;
    if (last && last !== before && JSON.stringify(last) !== JSON.stringify(before)) return last;
  }
  throw new Error('the sync did not finish');
}

describe('two outposts sync over pinned HTTPS', { timeout: 120_000 }, () => {
  const outposts: Outpost[] = [];
  after(async () => {
    for (const o of outposts) {
      await o.stop();
      rmSync(o.dir, { recursive: true, force: true });
    }
  });

  it('pairs, pins, syncs, and pins a new certificate again', async () => {
    const [a, b] = [new Outpost(await freePort()), new Outpost(await freePort())];
    outposts.push(a, b);
    await Promise.all([a.start(), b.start()]);

    // pair: B enters A's code; B pins A's certificate right away
    const { code } = await a.api<{ code: string }>('POST', '/api/sync/pair/code');
    const peerA = await b.api<{ id: string }>('POST', '/api/sync/peers', { url: `http://127.0.0.1:${a.port}`, code });
    const peerB = (await a.api<Status>('GET', '/api/sync/status')).peers[0];
    assert.equal(b.pinnedCa(peerA.id), a.caPem(), 'B pinned A\'s certificate authority at pairing');

    // a board post from A to B
    await a.api('POST', '/api/board/posts', { kind: 'notice', title: 'Water at the bridge is safe' });
    const board = (send: boolean, receive: boolean) => ({ profile: { board: { send, receive, items: null } } });
    await a.api('PUT', `/api/sync/peers/${peerB.id}/profile`, board(true, true));
    await b.api('PUT', `/api/sync/peers/${peerA.id}/profile`, board(true, true));
    const first = await syncNow(b, peerA.id);
    assert.ok(first.ok, first.error ?? '');
    const titles = async (o: Outpost) => JSON.stringify(await o.api('GET', '/api/board/posts'));
    assert.match(await titles(b), /Water at the bridge is safe/);

    // a planned route (and a place) travel with the maps dataset
    const route = await a.api<{ id: string }>('POST', '/api/maps/routes', { name: 'To the well', travel: 'foot', points: [[7.44, 46.95], [7.45, 46.96], [7.46, 46.95]] });
    await a.api('POST', '/api/maps/pois', { name: 'Well', emoji: '📍', kind: 'water', lat: 46.95, lon: 7.46 });
    const both = (send: boolean, receive: boolean) => ({ profile: { board: { send, receive, items: null }, maps: { send, receive, items: null } } });
    await a.api('PUT', `/api/sync/peers/${peerB.id}/profile`, both(true, true));
    await b.api('PUT', `/api/sync/peers/${peerA.id}/profile`, both(true, true));
    const maps = await syncNow(b, peerA.id);
    assert.ok(maps.ok, maps.error ?? '');
    type RouteView = { id: string; name: string; points: number[][]; createdBy: string | null; originName: string | null };
    const onB = (await b.api<{ routes: RouteView[] }>('GET', '/api/maps/routes')).routes;
    assert.deepEqual(onB.map((r) => [r.id, r.name, r.points.length, r.createdBy]), [[route.id, 'To the well', 3, null]]);
    assert.ok(onB[0].originName, 'B knows the route comes from A');
    assert.match(JSON.stringify(await b.api('GET', '/api/maps/pois')), /"kind":"water"/);
    // B renames it, A gets the change (and pins B's certificate before its first request)
    assert.equal(a.pinnedCa(peerB.id), undefined);
    await b.api('PATCH', `/api/maps/routes/${route.id}`, { name: 'To the north well' });
    const routeBack = await syncNow(a, peerB.id);
    assert.ok(routeBack.ok, routeBack.error ?? '');
    assert.equal((await a.api<{ routes: RouteView[] }>('GET', '/api/maps/routes')).routes[0].name, 'To the north well');

    // Translate's languages: A shares German only, B takes it (each file checked) and not French
    for (const pair of ['de_en', 'en_de', 'fr_en', 'en_fr']) fakeModel(a, pair);
    const langs = (send: boolean, receive: boolean, items: string[] | null) => ({ profile: { ...both(true, true).profile, translate: { send, receive, items } } });
    await a.api('PUT', `/api/sync/peers/${peerB.id}/profile`, langs(true, false, ['de']));
    await b.api('PUT', `/api/sync/peers/${peerA.id}/profile`, langs(false, true, null));
    const local = await a.api<{ languages: { id: string; label: string }[] }>('GET', '/api/sync/local');
    assert.deepEqual(local.languages.map((l) => [l.id, l.label]), [['fr', 'French (fr)'], ['de', 'German (de)']]);
    const preview = await b.api<{ datasets: { dataset: string; items: { name: string; action: string }[] }[] }>('GET', `/api/sync/peers/${peerA.id}/preview`);
    assert.deepEqual(preview.datasets.find((d) => d.dataset === 'translate')?.items.map((i) => [i.name, i.action]), [['de', 'new']]);
    const translated = await syncNow(b, peerA.id);
    assert.ok(translated.ok, translated.error ?? '');
    assert.deepEqual(await installedLanguages(b), ['de']);
    for (const pair of ['de_en', 'en_de']) assert.equal(fileHash(b, pair, 'model.bin'), fileHash(a, pair, 'model.bin'));
    // nothing new the second time
    const again2 = await b.api<{ datasets: { dataset: string; items: unknown[] }[] }>('GET', `/api/sync/peers/${peerA.id}/preview`);
    assert.equal(again2.datasets.find((d) => d.dataset === 'translate')?.items.length, 0);

    // ... and French through a bundle (every language of A), German already there
    await a.api('POST', '/api/sync/export', { datasets: ['translate'] });
    const exported = await runEnd(a);
    assert.equal(exported.state, 'done', exported.error ?? '');
    cpSync(join(a.dir, 'files', exported.path!), join(b.dir, 'files', exported.path!), { recursive: true });
    const bundle = await b.api<{ datasets: { dataset: string; items: { name: string }[] }[] }>('GET', `/api/sync/import/preview?path=${encodeURIComponent(exported.path!)}`);
    assert.deepEqual(bundle.datasets.find((d) => d.dataset === 'translate')?.items.map((i) => i.name), ['fr']);
    await b.api('POST', '/api/sync/import', { path: exported.path });
    const imported = await runEnd(b);
    assert.equal(imported.state, 'done', imported.error ?? '');
    assert.deepEqual(await installedLanguages(b), ['de', 'fr']);

    // a board post the other way
    await b.api('POST', '/api/board/posts', { kind: 'need', title: 'Need batteries' });
    const back = await syncNow(a, peerB.id);
    assert.ok(back.ok, back.error ?? '');
    assert.equal(a.pinnedCa(peerB.id), b.caPem());
    assert.match(await titles(a), /Need batteries/);

    // A gets a new certificate authority (restored on another device): B
    // fails the pinned check once, fetches the new one (vouched for by the
    // pairing secret) and syncs
    const oldCa = a.caPem();
    await a.stop();
    rmSync(join(a.dir, 'core', 'tls'), { recursive: true, force: true });
    await a.start();
    assert.notEqual(a.caPem(), oldCa);
    await a.api('POST', '/api/board/posts', { kind: 'notice', title: 'After the new certificate' });
    const again = await syncNow(b, peerA.id);
    assert.ok(again.ok, again.error ?? '');
    assert.equal(b.pinnedCa(peerA.id), a.caPem());
    assert.match(await titles(b), /After the new certificate/);
  });
});
