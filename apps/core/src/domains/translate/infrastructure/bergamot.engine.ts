import { Logger } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { ModelPaths } from './model-store';
import type { WorkerReply, WorkerRequest } from './bergamot.worker';

/** Too many translations wait already: the caller answers 503. */
export class EngineBusyError extends Error {
  constructor() {
    super('The translator is busy; try again in a moment.');
    this.name = 'EngineBusyError';
  }
}

export interface EngineOptions {
  /** the worker stops (and gives its memory back) after this long without work */
  idleMs?: number;
  /** a translation (or a model load) that takes longer stops the worker */
  timeoutMs?: number;
  /** directions kept in memory at once (a pivot needs two) */
  maxLoaded?: number;
  /** translations waiting at most */
  maxQueue?: number;
  /** the package's worker/ folder (the .wasm and its glue) */
  packageDir?: string;
  /** the compiled bergamot.worker.js */
  workerFile?: string;
}

export interface EngineModel {
  pair: string;
  paths: ModelPaths;
}

/** The folder of @browsermt/bergamot-translator's .wasm, or null when it isn't installed. */
export function bergamotDir(): string | null {
  try {
    return join(dirname(require.resolve('@browsermt/bergamot-translator/package.json')), 'worker');
  } catch {
    return null;
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

/**
 * Runs Bergamot in one worker thread (bergamot.worker.ts), started on the
 * first translation and stopped after `idleMs` without one, so its memory
 * (a few hundred MB with two models) is only taken while someone
 * translates. One translation at a time, in order; at most `maxQueue`
 * waiting. Models are loaded on demand and the least recently used one is
 * freed beyond `maxLoaded`. A translation that hangs stops the worker; the
 * next one starts a new worker.
 */
export class BergamotEngine {
  private readonly log = new Logger('Translate');
  private readonly idleMs: number;
  private readonly timeoutMs: number;
  private readonly maxLoaded: number;
  private readonly maxQueue: number;
  private readonly packageDir: string | null;
  private readonly workerFile: string;

  private worker: Worker | null = null;
  private starting: Promise<Worker> | null = null;
  private readonly pending = new Map<number, Pending>();
  private serial = 0;
  /** pair -> last use, in the current worker */
  private readonly loaded = new Map<string, number>();
  private chain: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private idleTimer: NodeJS.Timeout | undefined;

  constructor(opts: EngineOptions = {}) {
    this.idleMs = opts.idleMs ?? 10 * 60_000;
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    this.maxLoaded = Math.max(2, opts.maxLoaded ?? 4);
    this.maxQueue = Math.max(1, opts.maxQueue ?? 16);
    this.packageDir = opts.packageDir ?? bergamotDir();
    this.workerFile = opts.workerFile ?? join(__dirname, 'bergamot.worker.js');
  }

  /** The engine's files are there (the npm package and the compiled worker). */
  available(): boolean {
    return !!this.packageDir && existsSync(join(this.packageDir, 'bergamot-translator-worker.wasm')) && existsSync(this.workerFile);
  }

  /** Whether the worker runs, and which directions it holds. */
  state(): { running: boolean; loaded: string[] } {
    return { running: !!this.worker, loaded: [...this.loaded.keys()] };
  }

  /** Translates TEXTS through MODELS (one, or two to pivot), in order with every other call. */
  translate(models: EngineModel[], texts: string[]): Promise<string[]> {
    if (this.waiting >= this.maxQueue) return Promise.reject(new EngineBusyError());
    this.waiting++;
    const run = this.chain.then(() => this.run(models, texts));
    this.chain = run.catch(() => undefined).finally(() => {
      this.waiting--;
      this.armIdle();
    });
    return run;
  }

  /** Drops a direction from memory (its files are being deleted). */
  forget(pair: string): Promise<void> {
    const run = this.chain.then(async () => {
      if (!this.worker || !this.loaded.has(pair)) return;
      await this.call({ id: 0, op: 'free', pair });
      this.loaded.delete(pair);
    });
    this.chain = run.catch(() => undefined);
    return run.catch(() => undefined);
  }

  async stop(): Promise<void> {
    clearTimeout(this.idleTimer);
    const w = this.worker;
    this.reset(new Error('The translator was stopped.'));
    await w?.terminate().catch(() => undefined);
  }

  private async run(models: EngineModel[], texts: string[]): Promise<string[]> {
    clearTimeout(this.idleTimer);
    await this.ensureWorker();
    const want = new Set(models.map((m) => m.pair));
    for (const m of models) {
      if (this.loaded.has(m.pair)) continue;
      // make room: the least recently used direction not needed now
      while (this.loaded.size >= this.maxLoaded) {
        const oldest = [...this.loaded.entries()].filter(([p]) => !want.has(p)).sort((a, b) => a[1] - b[1])[0];
        if (!oldest) break;
        await this.call({ id: 0, op: 'free', pair: oldest[0] });
        this.loaded.delete(oldest[0]);
      }
      const started = Date.now();
      await this.call({ id: 0, op: 'load', pair: m.pair, ...m.paths });
      this.log.log(`loaded ${m.pair} in ${Date.now() - started} ms`);
      this.loaded.set(m.pair, Date.now());
    }
    for (const m of models) this.loaded.set(m.pair, Date.now());
    const out = await this.call({ id: 0, op: 'translate', pairs: models.map((m) => m.pair), texts });
    if (!Array.isArray(out) || out.length !== texts.length || out.some((t) => typeof t !== 'string')) {
      throw new Error('The translator answered something unexpected.');
    }
    return out as string[];
  }

  private ensureWorker(): Promise<Worker> {
    if (this.worker) return Promise.resolve(this.worker);
    if (this.starting) return this.starting;
    if (!this.available()) return Promise.reject(new Error('The translation engine is missing from this installation (@browsermt/bergamot-translator).'));
    this.starting = new Promise<Worker>((resolve, reject) => {
      const w = new Worker(this.workerFile, { workerData: { packageDir: this.packageDir } });
      const timer = setTimeout(() => {
        void w.terminate();
        reject(new Error('The translation engine did not start in time.'));
      }, this.timeoutMs);
      const first = (reply: WorkerReply) => {
        if (reply.id !== 0) return;
        clearTimeout(timer);
        w.off('message', first);
        if (reply.error) {
          void w.terminate();
          reject(new Error(reply.error));
          return;
        }
        w.on('message', (r: WorkerReply) => this.reply(r));
        this.worker = w;
        this.log.log('translation engine started');
        resolve(w);
      };
      w.on('message', first);
      w.on('error', (err: Error) => {
        clearTimeout(timer);
        this.log.warn(`translation engine failed: ${err.message}`);
        if (this.worker === w) this.reset(err);
        reject(err);
      });
      w.on('exit', (code) => {
        clearTimeout(timer);
        if (this.worker === w) this.reset(new Error(`The translation engine stopped (exit ${code}).`));
        reject(new Error(`The translation engine stopped (exit ${code}).`));
      });
    }).finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private call(msg: WorkerRequest): Promise<unknown> {
    const w = this.worker;
    if (!w) return Promise.reject(new Error('The translation engine is not running.'));
    const id = ++this.serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.log.warn(`translation engine took longer than ${this.timeoutMs} ms (${msg.op}): stopping it`);
        const err = new Error('The translation took too long.');
        this.reset(err);
        void w.terminate();
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      w.postMessage({ ...msg, id });
    });
  }

  private reply(r: WorkerReply): void {
    const p = this.pending.get(r.id);
    if (!p) return;
    this.pending.delete(r.id);
    clearTimeout(p.timer);
    if (r.error !== undefined) p.reject(new Error(r.error));
    else p.resolve(r.result);
  }

  /** The worker is gone: every waiting call fails, nothing is loaded. */
  private reset(err: Error): void {
    this.worker = null;
    this.loaded.clear();
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }

  private armIdle(): void {
    clearTimeout(this.idleTimer);
    if (this.waiting > 0 || !this.worker) return;
    this.idleTimer = setTimeout(() => {
      if (this.waiting > 0 || !this.worker) return;
      const w = this.worker;
      this.reset(new Error('The translator was stopped while idle.'));
      this.log.log('translation engine stopped (idle)');
      void w.terminate();
    }, this.idleMs);
    this.idleTimer.unref();
  }
}
