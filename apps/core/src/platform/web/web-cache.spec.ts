import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { compressible } from '../http/compress';
import { precompressedFiles, webCacheControl } from './web';

describe('web app caching and compression', () => {
  it('caches hashed files for a year, the rest briefly or not at all', () => {
    assert.equal(webCacheControl('/assets/index-abc123.js'), 'public, max-age=31536000, immutable');
    assert.equal(webCacheControl('/sw.js'), 'no-cache');
    assert.equal(webCacheControl('/manifest.webmanifest'), 'no-cache');
    assert.equal(webCacheControl('/index.html'), 'no-cache');
    assert.equal(webCacheControl('/favicon.png'), 'public, max-age=3600');
  });

  it('knows the precompressed copies of the build, brotli first', () => {
    const dir = mkdtempSync(join(tmpdir(), 'web-'));
    mkdirSync(join(dir, 'assets'));
    for (const name of ['assets/a.js', 'assets/a.js.gz', 'assets/a.js.br', 'index.html', 'index.html.gz', 'logo.png']) writeFileSync(join(dir, name), 'x');
    const files = precompressedFiles(dir);
    assert.deepEqual(files.get('/assets/a.js'), ['br', 'gzip']);
    assert.deepEqual(files.get('/index.html'), ['gzip']);
    assert.equal(files.has('/logo.png'), false);
    assert.equal(files.size, 2);
  });

  it('compresses core\'s JSON only', () => {
    assert.ok(compressible('/api/notes', 'application/json; charset=utf-8'));
    assert.ok(compressible('/API//board/posts', 'application/json'));
    assert.ok(!compressible('/api/files/download', 'application/octet-stream'));
    assert.ok(!compressible('/api/system/backup/file', 'application/zip'));
    assert.ok(!compressible('/svc/maps/tiles/1/2/3.pbf', 'application/json'));
    assert.ok(!compressible('/assets/index.js', 'text/javascript'));
  });
});

describe('compressApi', () => {
  it('gzips large JSON from the API, leaves the rest alone', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const express = require('express') as typeof import('express');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { compressApi } = require('../http/compress') as typeof import('../http/compress');
    const { request } = await import('node:http');
    const { gunzipSync } = await import('node:zlib');
    const big = { items: Array.from({ length: 200 }, (_, i) => ({ id: i, title: `Post number ${i}` })) };
    const app = express();
    app.use(compressApi());
    app.get('/api/big', (_req, res) => void res.json(big));
    app.get('/api/small', (_req, res) => void res.json({ ok: true }));
    app.get('/api/file', (_req, res) => void res.type('application/octet-stream').send(Buffer.alloc(5000)));
    app.get('/other', (_req, res) => void res.json(big));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const port = (server.address() as { port: number }).port;
    const get = (path: string, encoding = 'gzip, br') =>
      new Promise<{ headers: Record<string, unknown>; body: Buffer }>((resolve, reject) => {
        request({ host: '127.0.0.1', port, path, headers: { 'accept-encoding': encoding } }, (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
        })
          .on('error', reject)
          .end();
      });
    try {
      const packed = await get('/api/big');
      assert.equal(packed.headers['content-encoding'], 'gzip');
      assert.match(String(packed.headers.vary), /Accept-Encoding/i);
      assert.deepEqual(JSON.parse(gunzipSync(packed.body).toString()), big);
      assert.ok(packed.body.length < JSON.stringify(big).length / 3);
      // no gzip accepted, too small, not JSON, not the API: as is
      for (const [path, enc] of [['/api/big', 'identity'], ['/api/small', 'gzip'], ['/api/file', 'gzip'], ['/other', 'gzip']]) {
        assert.equal((await get(path, enc)).headers['content-encoding'], undefined, `${path} ${enc}`);
      }
    } finally {
      server.close();
    }
  });
});
