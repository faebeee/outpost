import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "../app/AdminOnly";
import { NetworkScreen } from "../features/network/NetworkScreen";

/** Network (admins only): the Pi's Wi-Fi, hotspot or a Wi-Fi network; the devices on the hotspot, block them. */
export const Route = createFileRoute("/network")({
  component: () => (
    <AdminOnly id="network">
      <NetworkScreen />
    </AdminOnly>
  ),
});
