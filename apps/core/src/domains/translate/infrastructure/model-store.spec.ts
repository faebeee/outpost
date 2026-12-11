import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, test } from 'node:test';
import { parseEntry } from './catalog';
import { ModelStore } from './model-store';

const files: Record<string, Buffer> = {
  model: randomBytes(4000),
  lex: randomBytes(1000),
  vocab: randomBytes(500),
};
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const entry = (over: Record<string, unknown> = {}) =>
  parseEntry('de_en', {
    ...Object.fromEntries(Object.entries(files).map(([k, b]) => [k, { name: `https://models.example/deen/${k}`, size: b.length, expectedSha256Hash: sha(b) }])),
    ...over,
  })!;

const realFetch = globalThis.fetch;
/** The registry's server: every file gzipped, as S3 sends them; `tamper` changes a byte of the model. */
function serve(opts: { tamper?: boolean } = {}) {
  globalThis.fetch = (async (url: string | URL) => {
    const part = String(url).split('/').pop()!;
    const body = files[part];
    if (!body) return new Response('no', { status: 404 });
    const data = Buffer.from(body);
    if (opts.tamper && part === 'model') data[0] ^= 1;
    // fetch undoes Content-Encoding itself; the test hands over the plain bytes of the gzipped stream's content
    return new Response(new Blob([gzipSync(data)]).stream().pipeThrough(new DecompressionStream('gzip')), { status: 200 });
  }) as typeof fetch;
}
afterEach(() => {
  globalThis.fetch = realFetch;
});

const tmp = () => new ModelStore(mkdtempSync(join(tmpdir(), 'translate-')));

test('a model downloads into place under fixed names, checked and read back', async () => {
  serve();
  const store = tmp();
  const e = entry();
  const progress: number[] = [];
  await store.install(e, { onBytes: (b) => progress.push(b) });
  const installed = await store.installed();
  assert.deepEqual([...installed.keys()], ['de_en']);
  const paths = store.paths(installed.get('de_en')!);
  assert.deepEqual(readFileSync(paths.model), files.model);
  assert.deepEqual(readFileSync(paths.vocabs[0]), files.vocab);
  assert.equal(progress.at(-1), 5500);
  assert.ok(!existsSync(join(store.root, '.partial', 'de_en')));
});

test('a wrong checksum leaves nothing behind', async () => {
  serve({ tamper: true });
  const store = tmp();
  await assert.rejects(store.install(entry()), /checksum/);
  assert.equal((await store.installed()).size, 0);
  assert.deepEqual(readdirSync(join(store.root, '.partial')), []);
});

test('a file bigger than the registry says is refused', async () => {
  serve();
  const store = tmp();
  const e = entry({ lex: { name: 'https://models.example/deen/lex', size: 10, expectedSha256Hash: sha(files.lex) } });
  await assert.rejects(store.install(e), /more than 10 bytes/);
  assert.equal((await store.installed()).size, 0);
});

test('a model whose file was changed on disk no longer counts as installed', async () => {
  serve();
  const store = tmp();
  await store.install(entry());
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(store.root, 'models', 'de_en', 'lex.bin'), 'short');
  assert.equal((await store.installed()).size, 0);
  await store.remove('de_en');
  assert.ok(!existsSync(join(store.root, 'models', 'de_en')));
});

test('a model from another outpost: its fetch, its links, the same checks', async () => {
  const a = tmp();
  serve();
  await a.install(entry());
  globalThis.fetch = (() => Promise.reject(new Error('the global fetch is not used'))) as typeof fetch;
  // the sender's files, by the names sync links them under
  const sent = (await a.installed()).get('de_en')!;
  const { parseShared, toShared } = await import('./catalog');
  const e = parseShared(toShared(sent), (name) => `https://peer.example/blob/translate/${name}`)!;
  const asked: string[] = [];
  const peerFetch = (tamper: boolean) => async (url: string) => {
    asked.push(url);
    const part = url.split('.').pop() as 'model' | 'lex' | 'vocab';
    const data = readFileSync(a.filePath('de_en', part));
    if (tamper && part === 'lex') data[0] ^= 1;
    return new Response(new Blob([data]).stream(), { status: 200 });
  };

  const b = tmp();
  await assert.rejects(b.install(e, { fetch: peerFetch(true) }), /checksum/);
  assert.equal((await b.installed()).size, 0);
  await b.install(e, { fetch: peerFetch(false), shared: true });
  assert.ok(!readFileSync(join(b.root, 'models', 'de_en', 'entry.json'), 'utf8').includes('peer.example'), "the sender's links are not kept");
  assert.deepEqual(readFileSync(b.paths((await b.installed()).get('de_en')!).model), files.model);
  assert.ok(asked.includes('https://peer.example/blob/translate/de_en.model'));
});
