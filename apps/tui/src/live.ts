import { connect, type Namespace, type NamespaceSocket } from "@outpost/api-client";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

/** One socket per namespace for the whole run (opened after the login: it carries the session cookie). */
const sockets = new Map<Namespace, NamespaceSocket<Namespace>>();

export function socketOf(ns: Namespace): NamespaceSocket<Namespace> {
  let s = sockets.get(ns);
  if (!s) {
    s = connect(ns) as unknown as NamespaceSocket<Namespace>;
    sockets.set(ns, s);
  }
  return s;
}

/** Sends an event to core on a namespace, now and again after every reconnect, until the returned function is called. */
export function useEmitWhileShown(ns: Namespace, event: string, data: unknown, undo?: { event: string; data: unknown }): void {
  useEffect(() => {
    const s = socketOf(ns) as unknown as {
      emit: (e: string, d: unknown) => void;
      on: (e: string, f: () => void) => void;
      off: (e: string, f: () => void) => void;
      connected: boolean;
    };
    const send = () => s.emit(event, data);
    if (s.connected) send();
    s.on("connect", send);
    return () => {
      s.off("connect", send);
      if (undo) s.emit(undo.event, undo.data);
    };
  }, [ns, event, JSON.stringify(data)]);
}

export function closeSockets(): void {
  for (const s of sockets.values()) s.disconnect();
  sockets.clear();
}

/** Calls `handler` on a namespace's event while the component is shown. */
export function useSocketEvent(ns: Namespace, event: string, handler: (data: never) => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const s = socketOf(ns) as unknown as { on: (e: string, f: (d: never) => void) => void; off: (e: string, f: (d: never) => void) => void };
    const f = (d: never) => ref.current(d);
    s.on(event, f);
    return () => s.off(event, f);
  }, [ns, event]);
}

/**
 * Re-reads every query whose path starts with one of `prefixes`
 * ("/api/board" covers "/api/board/posts" and "/api/board/status"; query
 * keys match element by element, so a key alone can't say that).
 */
export function refresh(qc: QueryClient, ...prefixes: string[]): void {
  void qc.invalidateQueries({
    predicate: (q) => {
      const path = String(q.queryKey[0] ?? "");
      return prefixes.some((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`));
    },
  });
}

/** Re-reads these queries (path prefixes, see refresh) when the namespace says something changed. */
export function useRefetchOn(ns: Namespace, event: string, prefixes: string[]): void {
  const qc = useQueryClient();
  useSocketEvent(ns, event, () => refresh(qc, ...prefixes));
}
