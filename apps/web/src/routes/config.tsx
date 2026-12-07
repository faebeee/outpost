import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "../app/AdminOnly";
import { ConfigScreen } from "../features/config/ConfigScreen";

/** Config: turn the outpost's features on and off (served by core, always on: no ModuleGate). Admins only. */
export const Route = createFileRoute("/config")({
  component: () => (
    <AdminOnly id="config">
      <ConfigScreen />
    </AdminOnly>
  ),
});
