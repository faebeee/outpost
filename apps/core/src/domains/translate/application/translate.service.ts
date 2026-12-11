import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { join } from 'node:path';
import { ModulesService } from '../../../platform/modules/modules.service';
import { JsonFile } from '../../../platform/storage/json-file';
import { TranslateLanguage, TranslateLanguages, TranslateResult, TranslateRequest } from '../domain/translate.dto';
import { BergamotEngine, EngineBusyError } from '../infrastructure/bergamot.engine';
import { entryParts, entrySize, MAX_CATALOG_BYTES, pairOf, parseCatalog, sameModel, type ModelEntry, type ModelPart } from '../infrastructure/catalog';
import type { DownloadFileOptions } from '../infrastructure/model-store';
import { ModelStore } from '../infrastructure/model-store';

/** Every translation without a direct model goes through English (the catalog's models are to and from English). */
export const PIVOT = 'en';
/** Firefox's translation models (Remote Settings), the ones its release uses. */
export const DEFAULT_CATALOG_URL = 'https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records';
/** The catalog is read again after this long (when the Pi is online). */
const CATALOG_MAX_AGE_MS = 24 * 3600_000;
/** ... but not tried more often than this while it fails. */
const CATALOG_RETRY_MS = 3600_000;
/** Lines one request may hold. */
const MAX_LINES = 400;

interface CatalogCache {
  url: string | null;
  fetchedAt: string | null;
  error: string | null;
  attemptedAt: string | null;
  /** the catalog document as read (parsed again at every load) */
  registry: unknown;
  /** Remote Settings: the server's address for the files (capabilities.attachments.base_url) */
  attachments?: string | null;
}

/** The Remote Settings server's root (".../v1/") of a collection's address. */
export function serverRoot(url: string): string {
  const u = new URL(url);
  const i = u.pathname.indexOf('/v1/');
  return `${u.origin}${i >= 0 ? u.pathname.slice(0, i + 4) : '/v1/'}`;
}

/** GET URL as JSON, at most MAX_CATALOG_BYTES, 20 s. */
async function readJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'follow', headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`The catalog server answered HTTP ${res.status}.`);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_CATALOG_BYTES) throw new Error('The catalog is too large.');
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

interface Install {
  code: string;
  state: 'queued' | 'downloading' | 'failed';
  bytes: number;
  error: string | null;
  abort: AbortController;
}

/** The language a model is for: the one that isn't the pivot. */
export const languageOf = (e: ModelEntry) => (e.from === PIVOT ? e.to : e.from);

/**
 * Chooses the models for FROM -> TO: the direct one, or two through the
 * pivot. Null when the languages needed are not installed.
 */
export function route(installed: Map<string, ModelEntry>, from: string, to: string): ModelEntry[] | null {
  const direct = installed.get(pairOf(from, to));
  if (direct) return [direct];
  if (from === PIVOT || to === PIVOT) return null;
  const a = installed.get(pairOf(from, PIVOT));
  const b = installed.get(pairOf(PIVOT, to));
  return a && b ? [a, b] : null;
}

/** TEXT as the lines to translate (blank ones kept in place, not sent). */
export function splitLines(text: string): { lines: string[]; todo: number[] } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const todo: number[] = [];
  lines.forEach((l, i) => {
    if (l.trim()) todo.push(i);
  });
  return { lines, todo };
}

/**
 * Domain "translate": text translation on the Pi, without internet, by
 * Bergamot (BergamotEngine). An admin downloads languages from the catalog
 * (Firefox's translation models, TRANSLATE_CATALOG_URL; 40 to 140 MB per
 * language, both directions to and from English); every account then
 * translates between any two of them (through English when there is no
 * direct model).
 */
@Injectable()
export class TranslateService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Translate');
  private readonly catalogFile: JsonFile<CatalogCache>;
  private cache: CatalogCache = { url: null, fetchedAt: null, error: null, attemptedAt: null, registry: null };
  private entries: ModelEntry[] = [];
  private refreshing: Promise<void> | null = null;
  /** languages being installed (or whose install failed), by code */
  private readonly installs = new Map<string, Install>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly modules: ModulesService,
    private readonly store: ModelStore,
    private readonly engine: BergamotEngine,
  ) {
    this.catalogFile = new JsonFile(join(store.root, 'catalog.json'), () => this.cache);
  }

  async onModuleInit(): Promise<void> {
    if (!this.modules.isInstalled('translate')) return;
    await this.store.cleanUp();
    this.cache = await this.catalogFile.load();
    this.entries = this.parse(this.cache.registry);
    this.refreshIfStale();
  }

  async onModuleDestroy(): Promise<void> {
    for (const i of this.installs.values()) i.abort.abort();
    await this.engine.stop();
  }

  assertInstalled(): void {
    if (!this.modules.isInstalled('translate')) {
      throw new NotFoundException({ statusCode: 404, message: 'Translate is not installed: run ./install.sh.', module: 'translate' });
    }
  }

  private catalogUrl(): string {
    return (process.env.TRANSLATE_CATALOG_URL ?? '').trim() || DEFAULT_CATALOG_URL;
  }

  private parse(registry: unknown): ModelEntry[] {
    if (!registry) return [];
    try {
      return parseCatalog(registry, this.cache.attachments);
    } catch {
      return [];
    }
  }

  // --------------------------------------------------------- catalog ----

  /** Reads the catalog again in the background when it is old (and the last try isn't recent). */
  private refreshIfStale(): void {
    const now = Date.now();
    const fetched = this.cache.fetchedAt ? Date.parse(this.cache.fetchedAt) : 0;
    const tried = this.cache.attemptedAt ? Date.parse(this.cache.attemptedAt) : 0;
    const urlChanged = this.cache.url !== null && this.cache.url !== this.catalogUrl();
    if (!urlChanged && now - fetched < CATALOG_MAX_AGE_MS) return;
    if (!urlChanged && now - tried < CATALOG_RETRY_MS) return;
    void this.refreshCatalog().catch(() => undefined);
  }

  /** Reads the catalog from TRANSLATE_CATALOG_URL now; keeps the old one when that fails. */
  refreshCatalog(): Promise<void> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      const url = this.catalogUrl();
      const attemptedAt = new Date().toISOString();
      try {
        const registry = await readJson(url);
        let attachments: string | null = null;
        if (registry && typeof registry === 'object' && Array.isArray((registry as { data?: unknown }).data)) {
          // Remote Settings: the files are on another server, named by its root
          const root = (await readJson(serverRoot(url))) as { capabilities?: { attachments?: { base_url?: unknown } } };
          const base = root?.capabilities?.attachments?.base_url;
          attachments = typeof base === 'string' ? base : null;
        }
        const entries = parseCatalog(registry, attachments);
        if (!entries.length) throw new Error('The catalog lists no usable model.');
        this.entries = entries;
        this.cache = { url, fetchedAt: attemptedAt, attemptedAt, error: null, registry, attachments };
        this.log.log(`catalog: ${entries.length} models`);
      } catch (err) {
        const message = (err as Error).name === 'TimeoutError' ? 'The catalog server did not answer (no internet?).' : ((err as Error & { cause?: Error }).cause?.message ?? (err as Error).message);
        this.cache = { ...this.cache, attemptedAt, error: message };
        this.log.warn(`catalog: ${message}`);
      }
      await this.catalogFile.save(this.cache).catch((err: Error) => this.log.warn(`catalog.json: ${err.message}`));
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  // ------------------------------------------------------- languages ----

  /** The catalog's entries of language CODE (to and from the pivot). */
  private entriesOf(code: string): ModelEntry[] {
    return this.entries.filter((e) => (e.from === code && e.to === PIVOT) || (e.from === PIVOT && e.to === code));
  }

  async languages(): Promise<TranslateLanguages> {
    this.refreshIfStale();
    const installed = await this.store.installed();
    const codes = new Set<string>();
    for (const e of [...this.entries, ...installed.values()]) codes.add(e.from === PIVOT ? e.to : e.from);
    codes.delete(PIVOT);
    const languages = [...codes].map((code) => this.language(code, installed));
    const rank = (l: TranslateLanguage) => (l.state === 'missing' ? 1 : 0);
    languages.sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code));
    return {
      languages,
      pivot: PIVOT,
      catalogUpdatedAt: this.cache.fetchedAt,
      catalogError: this.cache.error,
      free: await this.store.free(),
      engine: this.engine.available(),
    };
  }

  private language(code: string, installed: Map<string, ModelEntry>): TranslateLanguage {
    const offered = this.entriesOf(code);
    const toEnglish = installed.has(pairOf(code, PIVOT));
    const fromEnglish = installed.has(pairOf(PIVOT, code));
    const mine = [...installed.values()].filter((e) => e.from === code || e.to === code);
    const want = offered.length ? offered.map((e) => e.pair) : mine.map((e) => e.pair);
    const complete = want.length > 0 && want.every((p) => installed.has(p));
    const install = this.installs.get(code);
    // the catalog has newer files for a direction installed here
    const update = !install && offered.some((e) => {
      const have = installed.get(e.pair);
      return !!have && !sameModel(have, e);
    });
    let state: TranslateLanguage['state'] = complete ? 'installed' : toEnglish || fromEnglish ? 'partial' : 'missing';
    if (install) state = install.state;
    return {
      code,
      state,
      toEnglish,
      fromEnglish,
      size: offered.length ? offered.reduce((n, e) => n + entrySize(e), 0) : null,
      installedBytes: mine.reduce((n, e) => n + entrySize(e), 0),
      downloadedBytes: install?.state === 'downloading' ? install.bytes : null,
      error: install?.state === 'failed' ? install.error : null,
      offered: offered.length > 0,
      update,
    };
  }

  /** Downloads language CODE (both directions) in the background, after those already queued. */
  async install(code: string): Promise<TranslateLanguages> {
    const current = this.installs.get(code);
    if (current && current.state !== 'failed') return this.languages();
    const entries = this.entriesOf(code);
    if (!entries.length) {
      throw new NotFoundException(this.entries.length ? `The catalog has no models for "${code}".` : 'The catalog has not been read yet: connect the Pi to the internet and try again.');
    }
    const installed = await this.store.installed();
    const missing = entries.filter((e) => {
      const have = installed.get(e.pair);
      return !have || !sameModel(have, e);
    });
    if (!missing.length) return this.languages();
    await this.assertSpace(missing);
    void this.enqueue(code, missing).catch(() => undefined);
    return this.languages();
  }

  private async assertSpace(entries: ModelEntry[]): Promise<void> {
    const free = await this.store.free();
    const need = entries.reduce((n, e) => n + entrySize(e), 0);
    if (free !== null && free < need * 2) throw new BadRequestException(`Not enough free space: the models need about ${Math.ceil(need / 1e6)} MB.`);
  }

  /**
   * Installs ENTRIES (models of language CODE) after those already queued;
   * resolves when they are in place, rejects when one fails or SIGNAL stops
   * it. The Translate screen shows it like any download.
   */
  private enqueue(code: string, entries: ModelEntry[], opts: Pick<DownloadFileOptions, 'fetch' | 'signal' | 'onBytes'> & { shared?: boolean } = {}): Promise<void> {
    const job: Install = { code, state: 'queued', bytes: 0, error: null, abort: new AbortController() };
    this.installs.set(code, job);
    const stop = () => job.abort.abort();
    opts.signal?.addEventListener('abort', stop, { once: true });
    const run = this.queue.then(async () => {
      if (job.abort.signal.aborted) throw new Error('The download was stopped.');
      job.state = 'downloading';
      try {
        let done = 0;
        for (const e of entries) {
          await this.engine.forget(e.pair);
          await this.store.install(e, {
            signal: job.abort.signal,
            fetch: opts.fetch,
            shared: opts.shared,
            onBytes: (b) => {
              job.bytes = done + b;
              opts.onBytes?.(job.bytes);
            },
          });
          done += entrySize(e);
        }
        this.log.log(`installed ${code}`);
        if (this.installs.get(code) === job) this.installs.delete(code);
      } catch (err) {
        if (job.abort.signal.aborted) {
          // stopped (Delete, or the sync that sent it was cancelled): nothing to show
          if (this.installs.get(code) === job) this.installs.delete(code);
          throw err;
        }
        job.state = 'failed';
        job.error = (err as Error).message;
        this.log.warn(`installing ${code}: ${job.error}`);
        throw err;
      } finally {
        opts.signal?.removeEventListener('abort', stop);
      }
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  // ------------------------------------------------------------ sync ----

  /** The installed models of the languages CODES (null: every language), to share with another outpost. */
  async shared(codes: readonly string[] | null): Promise<ModelEntry[]> {
    this.assertInstalled();
    return [...(await this.store.installed()).values()].filter((e) => !codes || codes.includes(languageOf(e)));
  }

  /** The file of one shared model, or null when PAIR isn't among those shared or has no such part. */
  async sharedFile(codes: readonly string[] | null, pair: string, part: ModelPart): Promise<string | null> {
    const e = (await this.shared(codes)).find((x) => x.pair === pair);
    return e && entryParts(e).includes(part) ? this.store.filePath(pair, part) : null;
  }

  /**
   * Installs models of language CODE that another outpost sent (sync): each
   * file checked against the size and SHA-256 it announced, through the
   * same queue as the catalog's downloads.
   */
  async receive(code: string, entries: ModelEntry[], opts: Pick<DownloadFileOptions, 'fetch' | 'signal' | 'onBytes'>): Promise<void> {
    this.assertInstalled();
    if (!entries.length || entries.some((e) => languageOf(e) !== code)) throw new BadRequestException('Those are not the models of one language.');
    const current = this.installs.get(code);
    if (current && current.state !== 'failed') throw new ConflictException(`"${code}" is being downloaded already.`);
    await this.assertSpace(entries);
    return this.enqueue(code, entries, { ...opts, shared: true });
  }

  /** Stops a download of CODE and deletes its models. */
  async remove(code: string): Promise<TranslateLanguages> {
    const job = this.installs.get(code);
    if (job) {
      job.abort.abort();
      this.installs.delete(code);
    }
    const installed = await this.store.installed();
    for (const e of installed.values()) {
      if (e.from !== code && e.to !== code) continue;
      await this.engine.forget(e.pair);
      await this.store.remove(e.pair);
    }
    return this.languages();
  }

  // -------------------------------------------------------- translate ---

  async translate(req: TranslateRequest): Promise<TranslateResult> {
    const { from, to } = req;
    if (from === to) throw new BadRequestException('Choose two different languages.');
    const installed = await this.store.installed();
    const models = route(installed, from, to);
    if (!models) throw new BadRequestException(`No models to translate from "${from}" to "${to}": an admin downloads the languages in Setup.`);
    const { lines, todo } = splitLines(req.text);
    if (todo.length > MAX_LINES) throw new BadRequestException(`At most ${MAX_LINES} lines at once.`);
    const started = Date.now();
    let out: string[] = [];
    if (todo.length) {
      try {
        out = await this.engine.translate(
          models.map((m) => ({ pair: m.pair, paths: this.store.paths(m) })),
          todo.map((i) => lines[i].trim()),
        );
      } catch (err) {
        if (err instanceof EngineBusyError) throw new ServiceUnavailableException(err.message);
        throw new ServiceUnavailableException(`The translation failed: ${(err as Error).message}`);
      }
    }
    const result = [...lines];
    todo.forEach((line, k) => {
      const indent = /^\s*/.exec(lines[line])?.[0] ?? '';
      result[line] = indent + out[k];
    });
    return { text: result.join('\n'), from, to, via: models.length === 2 ? PIVOT : null, ms: Date.now() - started };
  }
}
