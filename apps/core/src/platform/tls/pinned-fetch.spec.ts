import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TLSSocket } from 'node:tls';
import { fetch as undiciFetch } from 'undici';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'pin-'));
process.env.HOST_ROOT = mkdtempSync(join(tmpdir(), 'pin-host-'));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { TlsService } = require('./tls.service') as typeof import('./tls.service');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { polyglotServer } = require('./polyglot') as typeof import('./polyglot');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { fingerprint, outpostFetch, parseCa, peerKey, pinnedAgent, pinnedDispatcher, pinnedFor, pinState, setPins } = require('./pinned-fetch') as typeof import('./pinned-fetch');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { certError } = require('../../domains/sync/infrastructure/peer.client') as typeof import('../../domains/sync/infrastructure/peer.client');

test('parseCa and fingerprint', async () => {
  assert.equal(parseCa('nope'), null);
  assert.equal(parseCa(42), null);
  const tls = new TlsService();
  await tls.onModuleInit();
  const ca = tls.caPem()!;
  assert.ok(parseCa(ca));
  // a server certificate is no authority
  assert.equal(parseCa(tls.cert()!.cert.split(/(?<=-----END CERTIFICATE-----)/)[0].trim()), null);
  assert.match(fingerprint(ca), /^[0-9a-f]{64}$/);
  assert.equal(fingerprint(ca).toUpperCase().match(/../g)!.join(':'), tls.caFingerprint());
  tls.onModuleDestroy();
});

test('HTTPS to another outpost trusts its pinned authority only', async () => {
  // the other outpost: its own authority and server certificate
  const other = new TlsService();
  await other.onModuleInit();
  const otherCa = other.caPem()!;
  const app = createServer((req, res) => res.end((req.socket as TLSSocket).encrypted ? 'secure' : 'plain'));
  const poly = polyglotServer(app, other.cert());
  await new Promise<void>((r) => poly.server.listen(0, '127.0.0.1', r));
  const port = (poly.server.address() as AddressInfo).port;
  other.onModuleDestroy();
  // a different outpost's authority (a new one in the same folder)
  rmSync(join(process.env.DATA_DIR!, 'tls'), { recursive: true, force: true });
  const third = new TlsService();
  await third.onModuleInit();
  const thirdCa = third.caPem()!;
  third.onModuleDestroy();
  assert.notEqual(fingerprint(thirdCa), fingerprint(otherCa));

  const origin = `https://127.0.0.1:${port}`;
  try {
    // pinned: works by address (no host name check), over TLS
    const ok = await undiciFetch(`${origin}/`, { dispatcher: pinnedAgent(otherCa) });
    assert.equal(await ok.text(), 'secure');
    // another outpost's authority: refused, and told apart from a network failure
    const err = await undiciFetch(`${origin}/`, { dispatcher: pinnedAgent(thirdCa) }).then(
      () => null,
      (e: unknown) => e,
    );
    assert.ok(err && certError(err), String(err));
    // the system's authorities don't vouch for an outpost either
    const sys = await fetch(`${origin}/`).then(
      () => null,
      (e: unknown) => e,
    );
    assert.ok(sys, 'plain fetch must refuse the outpost certificate');

    // outpostFetch: the pinned origin through its agent, others untouched
    setPins(new Map([[origin, otherCa], [peerKey('a'), otherCa]]));
    assert.ok(pinnedDispatcher(`${origin}/api/x`));
    // one agent per certificate, shared by a peer's id and its origin
    assert.equal(pinnedFor(peerKey('a')), pinnedDispatcher(`${origin}/`));
    assert.deepEqual(pinState(), { keys: [origin, peerKey('a')], agents: 1 });
    assert.equal(await (await outpostFetch(`${origin}/`)).text(), 'secure');
    // a replaced certificate: the old agent is closed
    const old = pinnedFor(peerKey('a'))!;
    setPins(new Map([[origin, thirdCa]]));
    assert.ok(old.closed);
    await assert.rejects(outpostFetch(`${origin}/`));
    // unpaired: nothing pinned, nothing open
    setPins(new Map());
    assert.deepEqual(pinState(), { keys: [], agents: 0 });
    assert.equal(pinnedDispatcher(`${origin}/`), undefined);
  } finally {
    poly.server.close();
  }
});

test('a pinned agent refuses TLS 1.2 (both ends are outposts: 1.3 only)', async () => {
  const tls = new TlsService();
  await tls.onModuleInit();
  const ca = tls.caPem()!;
  const cert = tls.cert()!;
  tls.onModuleDestroy();
  const { createServer: httpsServer } = await import('node:https');
  const old = httpsServer({ key: cert.key, cert: cert.cert, maxVersion: 'TLSv1.2' }, (_req, res) => res.end('ok'));
  const modern = httpsServer({ key: cert.key, cert: cert.cert }, (_req, res) => res.end('ok'));
  await Promise.all([old, modern].map((srv) => new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))));
  try {
    const url = (srv: typeof old) => `https://127.0.0.1:${(srv.address() as AddressInfo).port}/`;
    assert.equal(await (await undiciFetch(url(modern), { dispatcher: pinnedAgent(ca) })).text(), 'ok');
    await assert.rejects(undiciFetch(url(old), { dispatcher: pinnedAgent(ca) }));
  } finally {
    old.close();
    modern.close();
  }
});
