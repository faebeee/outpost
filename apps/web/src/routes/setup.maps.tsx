import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "../app/AdminOnly";
import { SetupMaps } from "../features/setup/SetupMaps";

/** Setup > Maps (admins only). */
export const Route = createFileRoute("/setup/maps")({
  component: () => (
    <AdminOnly id="setup">
      <SetupMaps />
    </AdminOnly>
  ),
});
