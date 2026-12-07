import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { plainVerdict, redirectHost, tlsOnly, type PlainRequest } from './https-only';

const html = 'text/html,application/xhtml+xml,*/*;q=0.8';
const req = (path: string, extra: Partial<PlainRequest> = {}): PlainRequest => ({ path, method: 'GET', accept: '*/*', secure: false, local: false, ...extra });

describe('plainVerdict (HTTPS only)', () => {
  it('lets everything through over HTTPS, from loopback, or when not enforced', () => {
    assert.equal(plainVerdict(req('/api/notes', { secure: true }), true), 'ok');
    assert.equal(plainVerdict(req('/api/notes', { local: true }), true), 'ok');
    assert.equal(plainVerdict(req('/api/notes'), false), 'ok');
  });

  it('moves a page load to HTTPS', () => {
    assert.equal(plainVerdict(req('/', { accept: html }), true), 'redirect');
    assert.equal(plainVerdict(req('/notes', { accept: html }), true), 'redirect');
    assert.equal(plainVerdict(req('/svc/library/viewer', { accept: html }), true), 'redirect');
  });

  it('refuses API calls, raw files and live updates over plain HTTP', () => {
    for (const path of ['/api/notes', '/API/Notes', '//api/users', '/api/auth/login', '/svc/maps/tiles/1/2/3', '/socket.io/', '/api']) {
      assert.equal(plainVerdict(req(path), true), 'refuse', path);
    }
    assert.equal(plainVerdict(req('/api/auth/login', { method: 'POST' }), true), 'refuse');
    assert.equal(plainVerdict(req('/', { method: 'POST', accept: html }), true), 'refuse');
  });

  it('keeps the captive portal, the CA download, pairing and the peer routes on HTTP', () => {
    assert.equal(plainVerdict(req('/welcome', { accept: html }), true), 'ok');
    assert.equal(plainVerdict(req('/outpost-ca.crt', { accept: html }), true), 'ok');
    assert.equal(plainVerdict(req('/api/connect/portal'), true), 'ok');
    assert.equal(plainVerdict(req('/api/connect/portal/accept', { method: 'POST' }), true), 'ok');
    assert.equal(plainVerdict(req('/api/sync/pair', { method: 'POST' }), true), 'ok');
    // PeerGuard refuses them itself, with a message for the other outpost
    assert.equal(plainVerdict(req('/api/sync/peer/notes'), true), 'ok');
  });

  it('serves static files over HTTP (public, the welcome page needs them)', () => {
    assert.equal(plainVerdict(req('/assets/index-abc.js'), true), 'ok');
    assert.equal(plainVerdict(req('/favicon.png'), true), 'ok');
  });
});

describe('tlsOnly and redirectHost', () => {
  it('is on unless TLS_ONLY=false', () => {
    assert.equal(tlsOnly({}), true);
    assert.equal(tlsOnly({ TLS_ONLY: 'true' }), true);
    assert.equal(tlsOnly({ TLS_ONLY: 'false' }), false);
  });
  it('takes a plain host only', () => {
    assert.equal(redirectHost('outpost.local:8080'), 'outpost.local:8080');
    assert.equal(redirectHost('[fe80::1]:8080'), '[fe80::1]:8080');
    assert.equal(redirectHost('evil.com/@x'), null);
    assert.equal(redirectHost(undefined), null);
  });
});

describe('the plain HTTP session cookie while HTTPS is enforced', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { httpsOnly, plainCookieAllowed } = require('./routes') as typeof import('./routes');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { sessionTokens } = require('../auth/sessions.store') as typeof import('../auth/sessions.store');
  const tls = { cert: () => ({ cert: 'c', key: 'k' }) } as unknown as import('./tls.service').TlsService;
  const off = { cert: () => undefined } as unknown as import('./tls.service').TlsService;

  const run = (remote: string, secure: boolean, cookie: string) => {
    const revoked: string[] = [];
    const cleared: string[] = [];
    let status = 0;
    let nexted = false;
    const req = { path: '/api/notes', method: 'GET', headers: { cookie, accept: '*/*', host: 'outpost.local:8080' }, secure, socket: { remoteAddress: remote }, originalUrl: '/api/notes' };
    const res = {
      clearCookie: (name: string) => cleared.push(name),
      status: (s: number) => ((status = s), res),
      json: () => res,
      redirect: () => undefined,
    };
    httpsOnly(tls, (t) => (revoked.push(t), Promise.resolve(true)))(req as never, res as never, () => (nexted = true));
    return { revoked, cleared, status, nexted };
  };

  it('ends and clears it when it comes from another device, over HTTPS too', () => {
    const r = run('192.168.1.20', true, 'outpost_session=abc; __Secure-outpost_session=xyz');
    assert.deepEqual(r.revoked, ['abc']);
    assert.deepEqual(r.cleared, ['outpost_session']);
    assert.ok(r.nexted, 'the HTTPS request itself goes on (with the Secure cookie)');
    const plain = run('192.168.1.20', false, 'outpost_session=abc');
    assert.deepEqual(plain.revoked, ['abc']);
    assert.equal(plain.status, 403);
  });

  it('leaves loopback and requests without it alone', () => {
    assert.deepEqual(run('127.0.0.1', false, 'outpost_session=abc').revoked, []);
    assert.deepEqual(run('192.168.1.20', true, '__Secure-outpost_session=xyz').cleared, []);
  });

  it('counts it only from loopback, or with HTTPS not enforced', () => {
    assert.equal(plainCookieAllowed(tls, '192.168.1.20'), false);
    assert.equal(plainCookieAllowed(tls, '::ffff:127.0.0.1'), true);
    assert.equal(plainCookieAllowed(off, '192.168.1.20'), true);
    const cookies = { outpost_session: 'abc', '__Secure-outpost_session': 'xyz' };
    assert.deepEqual(sessionTokens(cookies), ['xyz', 'abc']);
    assert.deepEqual(sessionTokens(cookies, false), ['xyz']);
  });
});
