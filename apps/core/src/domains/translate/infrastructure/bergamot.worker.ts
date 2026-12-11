/**
 * The translation engine's thread (BergamotEngine starts it): Bergamot,
 * the engine of Firefox's translations, compiled to WebAssembly
 * (@browsermt/bergamot-translator). It runs here, apart from core's event
 * loop, so a long translation never holds up the API.
 *
 * The package's own worker script expects a browser (fetch of the .wasm,
 * importScripts); this one loads the same Emscripten glue and .wasm from
 * the package's folder, links the integer GEMM functions the .wasm brings
 * itself (Firefox would pass faster native ones) and reads the model files
 * from disk. Messages: { id, op, ... } in, { id, result } or { id, error }
 * out.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInThisContext } from 'node:vm';
import { parentPort, workerData } from 'node:worker_threads';

/* eslint-disable @typescript-eslint/no-explicit-any -- the Emscripten module has no types */
type Bergamot = any;

/** The GEMM functions the .wasm imports, and the fallback it exports for each. */
const GEMM_FALLBACK: Record<string, string> = {
  int8_prepare_a: 'int8PrepareAFallback',
  int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback',
  int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};

/** Marian's options for every model (bergamot-translator's defaults for the web). */
const BASE_CONFIG: Record<string, string> = {
  'beam-size': '1',
  normalize: '1.0',
  'word-penalty': '0',
  'cpu-threads': '0',
  'gemm-precision': 'int8shiftAlphaAll',
  'skip-cost': 'true',
};
const FIXED_CONFIG: Record<string, string> = {
  alignment: 'soft',
  quiet: 'true',
  'quiet-translation': 'true',
  'max-length-break': '128',
  'mini-batch-words': '1024',
  workspace: '128',
  'max-length-factor': '2.0',
};

export interface LoadMessage {
  id: number;
  op: 'load';
  pair: string;
  model: string;
  lex: string;
  vocabs: string[];
  qualityModel: string | null;
  config: Record<string, string>;
}
export interface TranslateMessage {
  id: number;
  op: 'translate';
  /** one pair, or two to pivot (from -> en -> to) */
  pairs: string[];
  texts: string[];
}
export interface FreeMessage {
  id: number;
  op: 'free';
  pair: string;
}
export type WorkerRequest = LoadMessage | TranslateMessage | FreeMessage;
export type WorkerReply = { id: number; result?: unknown; error?: string };

function loadBergamot(dir: string): Promise<Bergamot> {
  const wasm = readFileSync(join(dir, 'bergamot-translator-worker.wasm'));
  const glue = join(dir, 'bergamot-translator-worker.js');
  return new Promise((resolve, reject) => {
    const Module: Bergamot = {
      instantiateWasm(info: Record<string, unknown>, accept: (instance: unknown) => void) {
        const gemm = Object.fromEntries(Object.entries(GEMM_FALLBACK).map(([name, fallback]) => [name, (...args: unknown[]) => Module.asm[fallback](...args)]));
        // core's tsconfig has no DOM types, where WebAssembly's are
        const wa = (globalThis as any).WebAssembly;
        wa.instantiate(wasm, { ...info, wasm_gemm: gemm }).then(({ instance }: { instance: unknown }) => accept(instance), reject);
        return {};
      },
      onRuntimeInitialized: () => resolve(Module),
      onAbort: (what: unknown) => reject(new Error(`The translation engine stopped: ${String(what)}`)),
      print: () => undefined,
      printErr: () => undefined,
    };
    // the glue starts with `var Module = typeof Module != "undefined" ? Module : {}`
    (globalThis as any).Module = Module;
    runInThisContext(readFileSync(glue, 'utf8'), { filename: glue });
  });
}

function yaml(config: Record<string, string>): string {
  return Object.entries(config).map(([k, v]) => `${k}: ${v}\n`).join('');
}

function aligned(b: Bergamot, path: string, alignment: number): Bergamot {
  const bytes = readFileSync(path);
  const memory = new b.AlignedMemory(bytes.byteLength, alignment);
  memory.getByteArrayView().set(bytes);
  return memory;
}

async function main(): Promise<void> {
  const port = parentPort;
  if (!port) return;
  const b = await loadBergamot((workerData as { packageDir: string }).packageDir).catch((err: Error) => err);
  if (b instanceof Error) {
    port.postMessage({ id: 0, error: b.message } satisfies WorkerReply);
    return;
  }
  const service = new b.BlockingService({ cacheSize: 0 });
  const models = new Map<string, Bergamot>();
  port.postMessage({ id: 0, result: 'ready' } satisfies WorkerReply);

  const handle = (m: WorkerRequest): unknown => {
    if (m.op === 'load') {
      if (models.has(m.pair)) return true;
      const unique = [...new Set(m.vocabs)];
      const vocabs = new b.AlignedMemoryList();
      for (const v of unique) vocabs.push_back(aligned(b, v, 64));
      const config = yaml({ ...BASE_CONFIG, ...m.config, ...FIXED_CONFIG });
      const quality = m.qualityModel ? aligned(b, m.qualityModel, 64) : null;
      models.set(m.pair, new b.TranslationModel(config, aligned(b, m.model, 256), aligned(b, m.lex, 64), vocabs, quality));
      return true;
    }
    if (m.op === 'free') {
      models.get(m.pair)?.delete();
      models.delete(m.pair);
      return true;
    }
    const chain = m.pairs.map((p) => {
      const model = models.get(p);
      if (!model) throw new Error(`The model ${p} is not loaded.`);
      return model;
    });
    if (chain.length < 1 || chain.length > 2) throw new Error('One model, or two to translate through English.');
    const input = new b.VectorString();
    const options = new b.VectorResponseOptions();
    for (const t of m.texts) {
      input.push_back(t);
      options.push_back({ alignment: false, html: false, qualityScores: false });
    }
    const responses = chain.length === 2 ? service.translateViaPivoting(chain[0], chain[1], input, options) : service.translate(chain[0], input, options);
    input.delete();
    options.delete();
    const out: string[] = [];
    for (let i = 0; i < m.texts.length; i++) out.push(responses.get(i).getTranslatedText());
    responses.delete();
    return out;
  };

  port.on('message', (m: WorkerRequest) => {
    try {
      port.postMessage({ id: m.id, result: handle(m) } satisfies WorkerReply);
    } catch (err) {
      port.postMessage({ id: m.id, error: err instanceof Error ? err.message : String(err) } satisfies WorkerReply);
    }
  });
}

void main();
