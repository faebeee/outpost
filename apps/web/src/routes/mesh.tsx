import { createFileRoute } from "@tanstack/react-router";
import { MeshScreen } from "../features/mesh/MeshScreen";

type Search = { c?: string };

/** Mesh: the channels and direct messages of the LoRa radio. */
export const Route = createFileRoute("/mesh")({
  // ?c=<conversation>: "ch:<index>" or "node:<id>"
  validateSearch: (search: Record<string, unknown>): Search => {
    const c = search.c;
    return typeof c === "string" && /^(ch:[0-7]|node:(![0-9a-f]{8}|[0-9a-f]{12}))$/.test(c) ? { c } : {};
  },
  component: MeshRoute,
});

function MeshRoute() {
  const { c } = Route.useSearch();
  return <MeshScreen conversation={c} />;
}
