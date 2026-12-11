import assert from 'node:assert/strict';
import { test } from 'node:test';
import { entrySize, isPair, MAX_ENTRIES, parseCatalog, parseEntry, parseShared, parseSharedFileName, sameModel, toShared } from './catalog';

const sha = 'a'.repeat(64);
const f = (name: string, size = 10) => ({ name: `https://models.example/${name}`, size, expectedSha256Hash: sha });
const BASE = 'https://attachments.example/';

/** A Remote Settings record. */
let n = 0;
const rec = (from: string, to: string, fileType: string, version: string, over: Record<string, unknown> = {}) => ({
  id: `r${n++}`,
  fromLang: from,
  toLang: to,
  fileType,
  version,
  name: `${fileType}.${from}${to}.intgemm.alphas.bin`,
  filter_expression: '',
  attachment: { hash: sha, size: 100, location: `main-workspace/translations-models/${n}.bin`, mimetype: 'application/octet-stream' },
  ...over,
});
const set = (from: string, to: string, version: string, over: Record<string, unknown> = {}) =>
  ['model', 'lex', 'vocab'].map((t) => rec(from, to, t, version, over));

test('language pairs: codes with a script, never a path', () => {
  assert.ok(isPair('de_en'));
  assert.ok(isPair('zh-Hans_en'));
  assert.ok(!isPair('de_de'));
  assert.ok(!isPair('deen'));
  assert.ok(!isPair('../_en'));
  assert.ok(!isPair('de_en_fr'));
});

test('Remote Settings: the newest released version of each direction, files under the attachments server', () => {
  const doc = {
    data: [
      ...set('de', 'en', '1.0'),
      ...set('de', 'en', '2.0'),
      ...set('de', 'en', '3.0a1'), // a pre-release
      ...set('de', 'en', '9.0', { filter_expression: "env.channel == 'default' || env.channel == 'nightly'" }),
      ...set('en', 'de', '2.1', { filter_expression: "env.appinfo.OS != 'Android' || env.channel != 'release'" }),
      ...set('en', 'fr', '2.0', { filter_expression: "env.appinfo.OS == 'Android' " }), // Android only
      rec('en', 'ja', 'model', '2.3'),
      rec('en', 'ja', 'lex', '2.3'),
      rec('en', 'ja', 'srcvocab', '2.3'),
      rec('en', 'ja', 'trgvocab', '2.3'),
      rec('zh-Hans', 'en', 'model', '2.0'), // incomplete
    ],
  };
  const entries = parseCatalog(doc, BASE);
  const by = Object.fromEntries(entries.map((e) => [e.pair, e]));
  assert.deepEqual(Object.keys(by).sort(), ['de_en', 'en_de', 'en_ja']);
  assert.equal(by.de_en.version, '2.0');
  assert.equal(by.en_de.version, '2.1');
  assert.ok(by.en_ja.files.srcvocab && by.en_ja.files.trgvocab);
  assert.ok(by.de_en.files.model!.url.startsWith(`${BASE}main-workspace/translations-models/`));
  assert.equal(entrySize(by.de_en), 300);
});

test('Remote Settings: an attachment outside the server, a bad checksum or size is left out', () => {
  const bad = (attachment: Record<string, unknown>) => ({ data: [...set('de', 'en', '1.0').slice(0, 2), rec('de', 'en', 'vocab', '1.0', { attachment: { hash: sha, size: 100, location: 'x.bin', ...attachment } })] });
  assert.equal(parseCatalog(bad({ location: '../../etc/passwd' }), BASE).length, 0);
  assert.equal(parseCatalog(bad({ location: '/elsewhere/x.bin' }), BASE).length, 0);
  assert.equal(parseCatalog(bad({ location: 'https://evil.example/x.bin' }), BASE).length, 0);
  assert.equal(parseCatalog(bad({ hash: 'nope' }), BASE).length, 0);
  assert.equal(parseCatalog(bad({ size: 1e12 }), BASE).length, 0);
  assert.equal(parseCatalog(bad({}), BASE).length, 1);
  assert.throws(() => parseCatalog({ data: [] }, null), /address for its files/);
  assert.throws(() => parseCatalog({ data: [] }, 'http://attachments.example/'), /secure/);
});

test('Remote Settings: an int8 model gets its precision', () => {
  const doc = { data: set('en', 'uk', '1.0').map((r) => (r.fileType === 'model' ? { ...r, name: 'model.enuk.intgemm8.bin' } : r)) };
  assert.equal(parseCatalog(doc, BASE)[0].config['gemm-precision'], 'int8shiftAll');
});

test('the Bergamot registry: keys become pairs, unusable entries are left out', () => {
  const ok = { model: f('m'), lex: f('l'), vocab: f('v') };
  const doc: Record<string, unknown> = { deen: ok, ende: ok, broken: ok, dede: ok, xx: 'no', enuk: { ...ok, model: f('model.enuk.intgemm8.bin') } };
  const entries = parseCatalog(doc);
  assert.deepEqual(entries.map((e) => e.pair), ['de_en', 'en_de', 'en_uk']);
  assert.equal(entries[2].config['gemm-precision'], 'int8shiftAll');
  const many: Record<string, unknown> = {};
  for (let i = 0; i < 26 * 26; i++) many[`${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}en`] = ok;
  assert.ok(parseCatalog(many).length <= MAX_ENTRIES);
  assert.throws(() => parseCatalog([]));
});

test('an entry with a missing part, a bad address, size or checksum is left out', () => {
  assert.equal(parseEntry('de_en', { model: f('m'), vocab: f('v') }), null, 'no lex');
  assert.equal(parseEntry('de_en', { model: f('m'), lex: f('l') }), null, 'no vocab');
  assert.equal(parseEntry('de_en', { model: { ...f('m'), name: 'http://models.example/m' }, lex: f('l'), vocab: f('v') }), null, 'plain http');
  assert.equal(parseEntry('de_en', { model: { ...f('m'), name: 'file:///etc/passwd' }, lex: f('l'), vocab: f('v') }), null, 'a file');
  assert.equal(parseEntry('de_en', { model: f('m', 0), lex: f('l'), vocab: f('v') }), null, 'empty');
  assert.equal(parseEntry('de_en', { model: f('m', 1e12), lex: f('l'), vocab: f('v') }), null, 'huge');
  assert.equal(parseEntry('de_en', { model: { ...f('m'), expectedSha256Hash: 'xyz' }, lex: f('l'), vocab: f('v') }), null, 'checksum');
  assert.equal(parseEntry('../x', { model: f('m'), lex: f('l'), vocab: f('v') }), null, 'pair');
});

test('only plain options are passed on to the engine; the version is kept', () => {
  const e = parseEntry('de_en', { model: f('m'), lex: f('l'), vocab: f('v'), version: '2.1', config: { 'beam-size': 4, 'evil key': 'x', relative: '../../x y', quiet: true } });
  assert.deepEqual(e?.config, { 'beam-size': '4', quiet: 'true' });
  assert.equal(e?.version, '2.1');
});

test('the same model: every part has the same checksum', () => {
  const a = parseEntry('de_en', { model: f('m'), lex: f('l'), vocab: f('v') })!;
  const b = parseEntry('de_en', { model: { ...f('m'), expectedSha256Hash: 'c'.repeat(64) }, lex: f('l'), vocab: f('v') })!;
  assert.ok(sameModel(a, a));
  assert.ok(!sameModel(a, b));
});

test('shared models (sync): the same checks, the links this device made, no address from the sender', () => {
  const e = parseEntry('de_en', { model: f('m.bin', 30), lex: f('l.bin', 20), vocab: f('v.spm', 10), version: '2.1', config: { 'gemm-precision': 'int8shiftAll' } })!;
  const wire = toShared(e);
  assert.equal(JSON.stringify(wire).includes('models.example'), false, 'no address travels');
  const back = parseShared(JSON.parse(JSON.stringify(wire)), (name) => `https://peer.example/blob/translate/${name}`)!;
  assert.ok(sameModel(back, e));
  assert.equal(back.version, '2.1');
  assert.deepEqual(back.config, e.config);
  assert.equal(back.files.model!.url, 'https://peer.example/blob/translate/de_en.model');
  assert.equal(entrySize(back), 60);

  const bad = (over: Record<string, unknown>) => parseShared({ ...JSON.parse(JSON.stringify(wire)), ...over }, (n) => n);
  assert.equal(bad({ pair: '../x_en' }), null);
  assert.equal(bad({ pair: 'de_de' }), null);
  assert.equal(bad({ files: { model: { size: 10, sha256: sha } } }), null, 'incomplete');
  assert.equal(bad({ files: { ...wire.files, model: { size: 10, sha256: 'nope' } } }), null);
  assert.equal(bad({ files: { ...wire.files, model: { size: 400 * 1024 ** 2, sha256: sha } } }), null, 'too large');
  assert.equal(bad({ files: { ...wire.files, model: { size: -1, sha256: sha } } }), null);
  assert.deepEqual(bad({ config: { 'gemm-precision': 'a b; rm', '../x': '1' } })!.config, {}, 'odd options dropped');
  assert.equal(parseShared(null, (n) => n), null);
  assert.equal(parseShared('de_en', (n) => n), null);
});

test('shared file names: a pair and a part, never a path', () => {
  assert.deepEqual(parseSharedFileName('de_en.model'), { pair: 'de_en', part: 'model' });
  assert.deepEqual(parseSharedFileName('zh-Hans_en.qualityModel'), { pair: 'zh-Hans_en', part: 'qualityModel' });
  for (const n of ['de_en', 'de_en.exe', '../de_en.model', 'de_en/x.model', '.model', 'de_en.model/..', 'de_de.model']) assert.equal(parseSharedFileName(n), null, n);
});
