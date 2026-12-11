import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "../app/AdminOnly";
import { SetupScreen } from "../features/setup/SetupScreen";

/** Setup: the data of the modules (admins only). */
export const Route = createFileRoute("/setup/")({
  component: () => (
    <AdminOnly id="setup">
      <SetupScreen />
    </AdminOnly>
  ),
});
