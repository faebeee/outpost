import { createFileRoute } from "@tanstack/react-router";
import { MapsScreen } from "../features/maps/MapsScreen";

type Search = { place?: string; route?: string };

const ID = /^[\w-]{1,64}$/;

/** Maps: offline vector maps, regions and saved places. */
export const Route = createFileRoute("/maps")({
  // ?place=<id>: a saved place to show (the overall search)
  // ?route=<id>: a planned route to show (Home's log)
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search.place === "string" && ID.test(search.place) ? { place: search.place } : {}),
    ...(typeof search.route === "string" && ID.test(search.route) ? { route: search.route } : {}),
  }),
  component: MapsRoute,
});

function MapsRoute() {
  const { place, route } = Route.useSearch();
  return <MapsScreen place={place} route={route} />;
}
