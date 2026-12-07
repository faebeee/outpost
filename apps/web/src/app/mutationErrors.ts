import { toast } from "@outpost/ui/outpost.js";
import type { Mutation, MutationCache } from "@tanstack/react-query";
import { translate } from "./i18n";
import { frameMessages } from "./messages";

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: {
      /**
       * true: a failure shows as a toast even while the component is on
       * screen (row buttons such as a supply's -/+ that have no room for
       * an error banner)
       */
      toastError?: boolean;
    };
  }
}

/** How many components (useMutation) still show each mutation. */
const watchers = new WeakMap<Mutation<unknown, unknown, unknown, unknown>, number>();

/** Counts the observers of every mutation (Mutation keeps its own list private). */
export function trackMutationObservers(cache: MutationCache) {
  return cache.subscribe((e) => {
    if (e.type === "observerAdded") watchers.set(e.mutation, (watchers.get(e.mutation) ?? 0) + 1);
    else if (e.type === "observerRemoved") watchers.set(e.mutation, Math.max(0, (watchers.get(e.mutation) ?? 1) - 1));
  });
}

/**
 * A failed change nobody would see otherwise: the screen or dialog that
 * started it is gone (the user moved on before the Pi answered), or the
 * mutation asked for a toast. Screens show the rest themselves, in a
 * banner next to what failed. 401 is left to the login.
 */
export function toastUnseenError(err: unknown, mutation: Mutation<unknown, unknown, unknown, unknown>) {
  const status = (err as { status?: number }).status;
  if (status === 401) return;
  const unseen = !watchers.get(mutation);
  if (!unseen && !mutation.meta?.toastError) return;
  const t = translate(frameMessages);
  // fetch's own errors ("Failed to fetch", "Load failed") say nothing: no answer at all means no link
  toast(status ? t("failed", { message: (err as Error).message }) : t("failedOffline"), { timeout: 8000 });
}
