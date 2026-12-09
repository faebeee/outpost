import { useDriveState } from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, type ReactNode } from "react";
import { Banner } from "../ui/outpost";
import { AuthFrame, useMe } from "./auth";
import { driveMessages } from "./driveMessages";
import { useT } from "./i18n";
import { Rich } from "./Rich";

/**
 * Blocks every screen while the storage drive (maps, books and shared
 * files, Backup > Storage) is missing: unplugged, or not mounted when the
 * Pi started. Core keeps those modules off meanwhile and restarts itself
 * once the drive is back (GET /api/system/drive, every account); then the
 * app's data is fetched again and the screens come back.
 */
export function DriveGate({ children }: { children: ReactNode }) {
  const t = useT(driveMessages);
  const { isAdmin } = useMe();
  const qc = useQueryClient();
  const q = useDriveState({
    query: {
      retry: false,
      refetchOnWindowFocus: true,
      refetchInterval: (query) => {
        const d = query.state.data;
        // core is away while it restarts: keep asking
        return d?.missing || d?.restarting || d?.needsStart || query.state.error ? 3_000 : 30_000;
      },
    },
  });
  const d = q.data;
  const blocked = !!d && (d.missing || d.restarting || d.needsStart);
  const wasBlocked = useRef(false);
  useEffect(() => {
    if (blocked) wasBlocked.current = true;
    else if (d && wasBlocked.current) {
      // a new core with the drive: modules, maps, books and files again
      wasBlocked.current = false;
      void qc.invalidateQueries();
    }
  }, [blocked, d, qc]);

  if (!blocked) return <>{children}</>;
  const name = d.name ?? t("driveUnnamed");
  return (
    <AuthFrame title={t("driveTitle")}>
      <div className="auth-form">
        {d.missing ? (
          <Banner tone="crit" title={t("driveMissingTitle")}>
            <Rich text={t("driveMissing", { name })} />
          </Banner>
        ) : d.restarting ? (
          <Banner tone="info" title={t("driveRestartingTitle")}>
            {t("driveRestarting")}
          </Banner>
        ) : (
          <Banner tone="cau" title={t("driveStartTitle")}>
            <Rich text={t("driveStart")} />
          </Banner>
        )}
        {d.missing && isAdmin && d.folder && (
          <p className="body-sm fg2">
            <Rich text={t("driveMissingAdmin", { folder: d.folder })} />
          </p>
        )}
      </div>
    </AuthFrame>
  );
}
