import {
  getMapsRoutesQueryKey,
  mapsCreateRoute,
  mapsDeleteRoute,
  mapsUpdateRoute,
  useMapsRoutes,
  type CreateRouteRequest,
  type Route,
  type RoutesResponse,
  type UpdateRouteRequest,
} from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

const EMPTY: Route[] = [];

/**
 * Every planned route (few, and small): loaded once, kept in the query
 * cache and updated from each answer. Refreshed every minute, so a route
 * another account or a sync brought shows up.
 */
export function useRoutes(enabled: boolean) {
  const qc = useQueryClient();
  const { data } = useMapsRoutes({ query: { enabled, refetchInterval: 60_000 } });
  const key = getMapsRoutesQueryKey();

  const edit = useCallback(
    (fn: (routes: Route[]) => Route[]) => qc.setQueryData<RoutesResponse>(key, (prev) => ({ routes: fn(prev?.routes ?? []) })),
    // the key is a constant
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc],
  );

  const create = useCallback(
    async (body: CreateRouteRequest): Promise<Route> => {
      const route = await mapsCreateRoute(body);
      edit((prev) => [...prev, route]);
      return route;
    },
    [edit],
  );

  const update = useCallback(
    async (id: string, body: UpdateRouteRequest): Promise<Route> => {
      const route = await mapsUpdateRoute(id, body);
      edit((prev) => prev.map((r) => (r.id === id ? route : r)));
      return route;
    },
    [edit],
  );

  const remove = useCallback(
    async (id: string): Promise<void> => {
      await mapsDeleteRoute(id);
      edit((prev) => prev.filter((r) => r.id !== id));
    },
    [edit],
  );

  return { routes: data?.routes ?? EMPTY, create, update, remove };
}
