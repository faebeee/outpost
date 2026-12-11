import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "../app/AdminOnly";
import { NetworkScreen } from "../features/network/NetworkScreen";

/** Network (admins only): every interface of the Pi; each Wi-Fi interface has its own page. */
export const Route = createFileRoute("/network/")({
  component: () => (
    <AdminOnly id="network">
      <NetworkScreen />
    </AdminOnly>
  ),
});
