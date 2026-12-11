/**
 * The catalog of translation models, one entry per direction ("de_en":
 * German to English), each with its files' address, size and SHA-256.
 * Two formats are read:
 *
 * - Firefox's Remote Settings collection `translations-models` (the
 *   default): one record per file, with the languages, a version and an
 *   attachment; Firefox picks the newest released version of each
 *   direction, and so does core.
 * - A Bergamot model registry (https://bergamot.s3.amazonaws.com/models/index.json,
 *   @browsermt/bergamot-translator's own; fewer, older models), keyed "deen".
 *
 * Read from the internet, so every value is checked and bounded before core
 * uses it: a hostile or broken catalog can't make core write outside its
 * folder, download without end or hand odd options to the engine.
 */

/** The parts of a model, as the catalogs name them. */
export const MODEL_PARTS = ['model', 'lex', 'vocab', 'srcvocab', 'trgvocab', 'qualityModel'] as const;
export type ModelPart = (typeof MODEL_PARTS)[number];

/** The file name of each part on disk (models/<pair>/<name>), never the catalog's. */
export const PART_FILES: Record<ModelPart, string> = {
  model: 'model.bin',
  lex: 'lex.bin',
  vocab: 'vocab.spm',
  srcvocab: 'srcvocab.spm',
  trgvocab: 'trgvocab.spm',
  qualityModel: 'quality.bin',
};

export interface ModelFile {
  url: string;
  /** bytes, uncompressed (a server may send it gzipped) */
  size: number;
  sha256: string;
}

export interface ModelEntry {
  /** "de_en" */
  pair: string;
  from: string;
  to: string;
  /** the catalog's version of this model ("2.1"), null: the Bergamot registry has none */
  version: string | null;
  files: Partial<Record<ModelPart, ModelFile>>;
  /** Marian options for this model (gemm-precision, ...) */
  config: Record<string, string>;
}

/** The catalog may list at most this many directions. */
export const MAX_ENTRIES = 600;
/** ... and at most this many records (Remote Settings: one per file and version). */
export const MAX_RECORDS = 20_000;
/** No part of a model is bigger (the largest are about 70 MB). */
export const MAX_FILE_BYTES = 300 * 1024 * 1024;
/** The catalog document itself. */
export const MAX_CATALOG_BYTES = 8 * 1024 * 1024;

/** A language: ISO 639-1 (or -3), with a script where the catalog has one ("zh-Hans"). */
export const LANGUAGE_CODE = /^[a-z]{2,3}(?:-[A-Z][a-z]{3})?$/;
const SHA256 = /^[0-9a-f]{64}$/;
const VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}$/;
const CONFIG_KEY = /^[a-z][a-z0-9-]{0,39}$/;
const CONFIG_VALUE = /^[A-Za-z0-9._-]{1,40}$/;
const MAX_CONFIG_KEYS = 16;

/**
 * The Remote Settings records Firefox's release on a computer uses: no
 * filter, or one that only keeps Android's release out. Records for
 * Nightly, Beta or Android alone are left out.
 */
const RELEASE_FILTERS = new Set(['', "env.appinfo.OS != 'Android' || env.channel != 'release'"]);

export const pairOf = (from: string, to: string) => `${from}_${to}`;

export function isPair(pair: string): boolean {
  const [from, to, ...rest] = pair.split('_');
  return rest.length === 0 && !!from && !!to && LANGUAGE_CODE.test(from) && LANGUAGE_CODE.test(to) && from !== to;
}

function file(name: unknown, size: unknown, hash: unknown): ModelFile | null {
  const sha = typeof hash === 'string' ? hash.toLowerCase() : '';
  if (typeof name !== 'string' || name.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(name);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0 || size > MAX_FILE_BYTES) return null;
  if (!SHA256.test(sha)) return null;
  return { url: url.toString(), size, sha256: sha };
}

function config(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, MAX_CONFIG_KEYS)) {
    const s = typeof v === 'number' || typeof v === 'boolean' ? String(v) : v;
    if (CONFIG_KEY.test(k) && typeof s === 'string' && CONFIG_VALUE.test(s)) out[k] = s;
  }
  return out;
}

function complete(files: Partial<Record<ModelPart, ModelFile>>): boolean {
  return !!files.model && !!files.lex && (!!files.vocab || (!!files.srcvocab && !!files.trgvocab));
}

/** What @browsermt/bergamot-translator (and Firefox) set by the model's file name and parts. */
function modelOptions(modelName: string, files: Partial<Record<ModelPart, ModelFile>>, cfg: Record<string, string>): Record<string, string> {
  const out = { ...cfg };
  if (modelName.endsWith('intgemm8.bin')) out['gemm-precision'] = 'int8shiftAll';
  if (files.qualityModel) out['skip-cost'] = 'false';
  return out;
}

/**
 * One entry in the registry's form ({ model: { name, size, expectedSha256Hash }, ..., config }),
 * or null when it isn't usable. Also how models/<pair>/entry.json is read.
 */
export function parseEntry(pair: string, value: unknown, version: string | null = null): ModelEntry | null {
  if (!isPair(pair) || !value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const files: Partial<Record<ModelPart, ModelFile>> = {};
  for (const part of MODEL_PARTS) {
    if (raw[part] === undefined || raw[part] === null) continue;
    const v = raw[part] as Record<string, unknown>;
    const f = typeof v === 'object' ? file(v.name, v.size, v.expectedSha256Hash) : null;
    if (!f) return null;
    files[part] = f;
  }
  if (!complete(files)) return null;
  const [from, to] = pair.split('_');
  const v = typeof raw.version === 'string' && VERSION.test(raw.version) ? raw.version : version;
  return { pair, from, to, version: v, files, config: config(raw.config) };
}

/** The Bergamot registry: { deen: { model, lex, vocab }, ... }. */
function parseRegistry(doc: Record<string, unknown>): ModelEntry[] {
  const out: ModelEntry[] = [];
  for (const [key, value] of Object.entries(doc)) {
    if (out.length >= MAX_ENTRIES) break;
    if (!/^[a-z]{4}$/.test(key)) continue;
    const e = parseEntry(pairOf(key.slice(0, 2), key.slice(2)), value);
    if (!e) continue;
    const name = (value as { model?: { name?: string } }).model?.name ?? '';
    out.push({ ...e, config: modelOptions(name, e.files, e.config) });
  }
  return out;
}

export function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Where a Remote Settings attachment is: under ATTACHMENTS (the server's base_url), never elsewhere. */
function attachmentUrl(location: unknown, attachments: URL): string | null {
  if (typeof location !== 'string' || location.length > 500 || !/^[A-Za-z0-9._/-]+$/.test(location)) return null;
  if (location.startsWith('/') || location.split('/').includes('..')) return null;
  const url = new URL(location, attachments);
  return url.origin === attachments.origin && url.pathname.startsWith(attachments.pathname) ? url.toString() : null;
}

/**
 * Remote Settings: { data: [record, ...] }, one record per file. For each
 * direction, the newest released version whose files are all there.
 */
function parseRemoteSettings(records: unknown[], attachmentsBase: string): ModelEntry[] {
  let attachments: URL;
  try {
    attachments = new URL(attachmentsBase);
  } catch {
    throw new Error('The catalog server gave no address for its files.');
  }
  if (attachments.protocol !== 'https:') throw new Error('The catalog server gave no secure address for its files.');
  if (!attachments.pathname.endsWith('/')) attachments.pathname += '/';

  type Group = { files: Partial<Record<ModelPart, ModelFile>>; modelName: string };
  const groups = new Map<string, Group>();
  for (const value of records.slice(0, MAX_RECORDS)) {
    if (!value || typeof value !== 'object') continue;
    const r = value as Record<string, unknown>;
    const filter = r.filter_expression ?? '';
    if (typeof filter !== 'string' || !RELEASE_FILTERS.has(filter)) continue;
    const { fromLang, toLang, version, fileType, name } = r;
    if (typeof fromLang !== 'string' || typeof toLang !== 'string' || typeof version !== 'string' || !VERSION.test(version)) continue;
    const pair = pairOf(fromLang, toLang);
    if (!isPair(pair) || !MODEL_PARTS.includes(fileType as ModelPart)) continue;
    const a = (r.attachment ?? {}) as Record<string, unknown>;
    const url = attachmentUrl(a.location, attachments);
    const f = url ? file(url, a.size, a.hash) : null;
    if (!f) continue;
    const key = `${pair}@${version}`;
    const g = groups.get(key) ?? { files: {}, modelName: '' };
    if (g.files[fileType as ModelPart]) continue;
    g.files[fileType as ModelPart] = f;
    if (fileType === 'model' && typeof name === 'string') g.modelName = name;
    groups.set(key, g);
    if (groups.size > MAX_ENTRIES * 20) break;
  }

  const best = new Map<string, ModelEntry>();
  for (const [key, g] of groups) {
    if (!complete(g.files)) continue;
    const [pair, version] = key.split('@');
    const have = best.get(pair);
    if (have && compareVersions(have.version!, version) >= 0) continue;
    if (!have && best.size >= MAX_ENTRIES) continue;
    const [from, to] = pair.split('_');
    best.set(pair, { pair, from, to, version, files: g.files, config: modelOptions(g.modelName, g.files, {}) });
  }
  return [...best.values()];
}

/**
 * Every usable entry of a catalog document (unusable ones are left out).
 * ATTACHMENTS_BASE: the Remote Settings server's address for files
 * (capabilities.attachments.base_url), needed for that format only.
 */
export function parseCatalog(doc: unknown, attachmentsBase?: string | null): ModelEntry[] {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('The catalog is not a list of models.');
  const data = (doc as { data?: unknown }).data;
  if (Array.isArray(data)) {
    if (!attachmentsBase) throw new Error('The catalog server gave no address for its files.');
    return parseRemoteSettings(data, attachmentsBase);
  }
  return parseRegistry(doc as Record<string, unknown>);
}

/** The parts of an entry, in a fixed order. */
export function entryParts(e: ModelEntry): ModelPart[] {
  return MODEL_PARTS.filter((p) => e.files[p]);
}

/** Bytes on disk once an entry is installed. */
export function entrySize(e: ModelEntry): number {
  return entryParts(e).reduce((n, p) => n + e.files[p]!.size, 0);
}

/** The same files (a catalog entry and an installed model): nothing to download. */
export function sameModel(a: ModelEntry, b: ModelEntry): boolean {
  const pa = entryParts(a);
  return pa.length === entryParts(b).length && pa.every((p) => a.files[p]!.sha256 === b.files[p]?.sha256);
}

/**
 * A model as one outpost shares it with another (sync, bundles): each file's
 * size and SHA-256, no address (the receiver makes its own link to the
 * sender), the version and the engine's options.
 */
export interface SharedModel {
  pair: string;
  version: string | null;
  files: Partial<Record<ModelPart, { size: number; sha256: string }>>;
  config: Record<string, string>;
}

export function toShared(e: ModelEntry): SharedModel {
  const files: SharedModel['files'] = {};
  for (const p of entryParts(e)) files[p] = { size: e.files[p]!.size, sha256: e.files[p]!.sha256 };
  return { pair: e.pair, version: e.version, files, config: { ...e.config } };
}

/** "de_en.model": the name of one file of a shared model in links and bundles. */
export const sharedFileName = (pair: string, part: ModelPart) => `${pair}.${part}`;

/** The pair and part of a shared file's name, or null when it isn't one. */
export function parseSharedFileName(name: string): { pair: string; part: ModelPart } | null {
  const i = name.lastIndexOf('.');
  if (i <= 0) return null;
  const pair = name.slice(0, i);
  const part = name.slice(i + 1) as ModelPart;
  return isPair(pair) && MODEL_PARTS.includes(part) ? { pair, part } : null;
}

/**
 * A model another outpost sent (untrusted: the same checks as the catalog's
 * entries), with each file at URL_OF(name), this device's link to it. Null
 * when it isn't usable.
 */
export function parseShared(value: unknown, urlOf: (name: string) => string): ModelEntry | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Partial<SharedModel>;
  if (typeof v.pair !== 'string' || !isPair(v.pair) || !v.files || typeof v.files !== 'object') return null;
  // in the registry's form, so parseEntry checks sizes, checksums, version and options
  const raw: Record<string, unknown> = { config: v.config, version: v.version ?? undefined };
  for (const part of MODEL_PARTS) {
    const f = (v.files as Record<string, { size?: unknown; sha256?: unknown } | undefined>)[part];
    if (f === undefined || f === null) continue;
    if (typeof f !== 'object') return null;
    raw[part] = { name: 'https://outpost.invalid/', size: f.size, expectedSha256Hash: f.sha256 };
  }
  const e = parseEntry(v.pair, raw);
  if (!e) return null;
  for (const p of entryParts(e)) e.files[p] = { ...e.files[p]!, url: urlOf(sharedFileName(e.pair, p)) };
  return e;
}
