import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "../app/AdminOnly";
import { InterfaceScreen } from "../features/network/InterfaceScreen";

/** Network > one Wi-Fi interface (admins only): join a Wi-Fi network or run a hotspot. */
export const Route = createFileRoute("/network/$iface")({
  component: function NetworkInterfaceRoute() {
    const { iface } = Route.useParams();
    return (
      <AdminOnly id="network">
        <InterfaceScreen iface={iface} />
      </AdminOnly>
    );
  },
});
