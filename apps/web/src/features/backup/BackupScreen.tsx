import { Screen } from "../../app/Screen";
import { useT } from "../../app/i18n";
import { moduleMessages } from "../modules/messages";
import { BackupCard } from "./BackupCard";
import { PackageCard } from "./PackageCard";
import "./backup.css";

/**
 * Backup (admins only): back up and restore this outpost (BackupCard), and
 * make an install package for another device (PackageCard). Both use the
 * system domain's API (/api/system/backup, /api/system/package).
 */
export function BackupScreen() {
  const t = useT(moduleMessages);
  return (
    <Screen module="backup" title={t("label.backup")}>
      <div className="backup">
        <BackupCard />
        <PackageCard />
      </div>
    </Screen>
  );
}
