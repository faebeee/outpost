import { createFileRoute } from "@tanstack/react-router";
import { AdminOnly } from "../app/AdminOnly";
import { BackupScreen } from "../features/backup/BackupScreen";

/** Backup: back up, restore, install package (served by core, always on: no ModuleGate). Admins only. */
export const Route = createFileRoute("/backup")({
  component: () => (
    <AdminOnly id="backup">
      <BackupScreen />
    </AdminOnly>
  ),
});
