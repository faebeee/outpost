import { createHash } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MODULE_DIRS } from '../../../platform/storage/module-dirs';
import { entryParts, isPair, MAX_FILE_BYTES, parseEntry, PART_FILES, type ModelEntry, type ModelFile, type ModelPart } from './catalog';

/** What models/<pair>/entry.json holds: the registry entry, in the registry's own form (parsed again on every read). */
function entryJson(e: ModelEntry): unknown {
  const files: Record<string, unknown> = {};
  for (const p of entryParts(e)) {
    const f = e.files[p]!;
    files[p] = { name: f.url, size: f.size, expectedSha256Hash: f.sha256 };
  }
  return { ...files, config: e.config, ...(e.version ? { version: e.version } : {}) };
}

/** The files of an installed model, for the engine. */
export interface ModelPaths {
  model: string;
  lex: string;
  vocabs: string[];
  qualityModel: string | null;
  config: Record<string, string>;
}

export interface DownloadFileOptions {
  signal?: AbortSignal;
  /** no data for this long ends the download */
  idleMs?: number;
  /** bytes of this file so far */
  onBytes?: (bytes: number) => void;
}

function stopped(): Error {
  const e = new Error('The download was stopped.');
  e.name = 'AbortError';
  return e;
}

/**
 * Downloads one model file to DEST: exactly its size, its SHA-256 checked.
 * The registry's server sends the files gzipped (Content-Encoding), which
 * fetch undoes; size and checksum are those of the plain file. Small files
 * (a few MB to 40 MB): no resume, a failed one starts over.
 */
export async function downloadFile(f: ModelFile, dest: string, opts: DownloadFileOptions = {}): Promise<void> {
  const idle = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const kick = () => {
    clearTimeout(timer);
    timer = setTimeout(() => idle.abort(), opts.idleMs ?? 60_000);
  };
  const signal = opts.signal ? AbortSignal.any([opts.signal, idle.signal]) : idle.signal;
  kick();
  try {
    let res: Response;
    try {
      res = await fetch(f.url, { signal, redirect: 'follow' });
    } catch (err) {
      if (opts.signal?.aborted) throw stopped();
      throw new Error(`Can't reach the model server: ${(err as Error & { cause?: Error }).cause?.message ?? (err as Error).message}`);
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`The model server answered HTTP ${res.status}.`);
    }
    const hash = createHash('sha256');
    let have = 0;
    const fh = await open(dest, 'w', 0o644);
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        kick();
        have += chunk.length;
        if (have > f.size || have > MAX_FILE_BYTES) throw new Error(`The model server sent more than ${f.size} bytes.`);
        hash.update(chunk);
        await fh.write(chunk);
        opts.onBytes?.(have);
      }
      await fh.sync();
    } finally {
      await fh.close();
    }
    if (have !== f.size) throw new Error(`The download was cut off (${have} of ${f.size} bytes).`);
    if (hash.digest('hex') !== f.sha256) throw new Error('The checksum of a model file does not match.');
  } catch (err) {
    await rm(dest, { force: true }).catch(() => undefined);
    if (opts.signal?.aborted) throw stopped();
    if (idle.signal.aborted) throw new Error('The model server stopped sending.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Translate's folder (TRANSLATE_DATA_DIR): models/<pair>/ ("de_en") holds one
 * direction's files under fixed names (PART_FILES) and entry.json, written
 * last; a model downloads into .partial/<pair>/ and is renamed into place
 * whole, so the engine never sees half a model. catalog.json caches the
 * registry (TranslateService).
 */
export class ModelStore {
  constructor(readonly root: string = MODULE_DIRS.translate) {}

  get modelsDir(): string {
    return join(this.root, 'models');
  }

  private dir(pair: string): string {
    if (!isPair(pair)) throw new Error(`Not a language pair: ${pair}`);
    return join(this.modelsDir, pair);
  }

  /** The installed directions, read from disk (a folder whose files don't match its entry is left out). */
  async installed(): Promise<Map<string, ModelEntry>> {
    const out = new Map<string, ModelEntry>();
    const names = await readdir(this.modelsDir).catch(() => [] as string[]);
    for (const pair of names) {
      if (!isPair(pair)) continue;
      const e = await this.read(pair);
      if (e) out.set(pair, e);
    }
    return out;
  }

  private async read(pair: string): Promise<ModelEntry | null> {
    try {
      const raw = JSON.parse(await readFile(join(this.dir(pair), 'entry.json'), 'utf8'));
      const e = parseEntry(pair, raw);
      if (!e) return null;
      for (const p of entryParts(e)) {
        const s = await stat(join(this.dir(pair), PART_FILES[p]));
        if (!s.isFile() || s.size !== e.files[p]!.size) return null;
      }
      return e;
    } catch {
      return null;
    }
  }

  /** Where an installed model's files are. */
  paths(e: ModelEntry): ModelPaths {
    const d = this.dir(e.pair);
    const at = (p: ModelPart) => join(d, PART_FILES[p]);
    return {
      model: at('model'),
      lex: at('lex'),
      vocabs: e.files.vocab ? [at('vocab')] : [at('srcvocab'), at('trgvocab')],
      qualityModel: e.files.qualityModel ? at('qualityModel') : null,
      config: e.config,
    };
  }

  /** Downloads every file of E and puts the model in place (replacing an older one). */
  async install(e: ModelEntry, opts: { signal?: AbortSignal; onBytes?: (bytes: number) => void } = {}): Promise<void> {
    const partial = join(this.root, '.partial', e.pair);
    await rm(partial, { recursive: true, force: true });
    await mkdir(partial, { recursive: true });
    try {
      let done = 0;
      for (const p of entryParts(e)) {
        const f = e.files[p]!;
        await downloadFile(f, join(partial, PART_FILES[p]), { signal: opts.signal, onBytes: (b) => opts.onBytes?.(done + b) });
        done += f.size;
      }
      await writeFile(join(partial, 'entry.json'), JSON.stringify(entryJson(e), null, 2) + '\n', { mode: 0o644 });
      await mkdir(this.modelsDir, { recursive: true });
      const dest = this.dir(e.pair);
      const old = `${dest}.old-${Date.now()}`;
      await rename(dest, old).catch(() => undefined);
      await rename(partial, dest);
      await rm(old, { recursive: true, force: true });
    } catch (err) {
      await rm(partial, { recursive: true, force: true }).catch(() => undefined);
      throw err;
    }
  }

  async remove(pair: string): Promise<void> {
    await rm(this.dir(pair), { recursive: true, force: true });
  }

  /** Partial downloads and replaced models left by a power cut. */
  async cleanUp(): Promise<void> {
    await rm(join(this.root, '.partial'), { recursive: true, force: true }).catch(() => undefined);
    const names = await readdir(this.modelsDir).catch(() => [] as string[]);
    for (const n of names) if (/\.old-\d+$/.test(n) && isPair(n.replace(/\.old-\d+$/, ''))) await rm(join(this.modelsDir, n), { recursive: true, force: true }).catch(() => undefined);
  }

  /** Bytes free where the models go, null when unknown. */
  async free(): Promise<number | null> {
    try {
      await mkdir(this.root, { recursive: true });
      const s = await statfs(this.root);
      return s.bavail * s.bsize;
    } catch {
      return null;
    }
  }
}
