import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "../app/AdminOnly";
import { SetupLibrary } from "../features/setup/SetupPages";

/** Setup > Library (admins only). */
export const Route = createFileRoute("/setup/library")({
  component: () => (
    <AdminOnly id="setup">
      <SetupLibrary />
    </AdminOnly>
  ),
});
