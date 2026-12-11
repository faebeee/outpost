import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "../app/AdminOnly";
import { SetupAssistant } from "../features/setup/SetupPages";

/** Setup > Assistant (admins only). */
export const Route = createFileRoute("/setup/assistant")({
  component: () => (
    <AdminOnly id="setup">
      <SetupAssistant />
    </AdminOnly>
  ),
});
