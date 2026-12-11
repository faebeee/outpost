import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "../app/AdminOnly";
import { SetupTranslate } from "../features/setup/SetupPages";

/** Setup > Translate (admins only). */
export const Route = createFileRoute("/setup/translate")({
  component: () => (
    <AdminOnly id="setup">
      <SetupTranslate />
    </AdminOnly>
  ),
});
