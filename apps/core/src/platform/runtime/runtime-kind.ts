import { existsSync } from 'node:fs';

/** How core runs: in a container, as a process of the host (process mode), or from a checkout in development. */
export type RuntimeKind = 'container' | 'processes' | 'development';

export interface RuntimeWhere {
  kind: RuntimeKind;
  /** the container engine, when core runs in a container: podman (/run/.containerenv), docker (/.dockerenv) */
  engine: 'podman' | 'docker' | null;
}

/**
 * Where core runs. lib/run-core.sh sets OUTPOST_RUNTIME=processes (process
 * mode, outpost.service); Podman puts /run/.containerenv into every
 * container, Docker /.dockerenv. Anything else is a development run
 * (npm run dev:core from a checkout).
 */
export function runtimeWhere(
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync,
): RuntimeWhere {
  const engine = exists('/run/.containerenv') ? 'podman' : exists('/.dockerenv') ? 'docker' : null;
  if (engine) return { kind: 'container', engine };
  if (env.OUTPOST_RUNTIME === 'processes') return { kind: 'processes', engine: null };
  return { kind: 'development', engine: null };
}
