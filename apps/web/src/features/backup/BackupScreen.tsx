import { Screen } from "../../app/Screen";
import { useT } from "../../app/i18n";
import { moduleMessages } from "../modules/messages";
import { BackupCard } from "./BackupCard";
import { PackageCard } from "./PackageCard";
import { StorageCard } from "./Storage";
import "./backup.css";

/**
 * Backup (admins only): back up and restore this outpost (BackupCard), make
 * an install package for another device (PackageCard) and choose where
 * maps, books and files are kept (StorageCard). They use the system
 * domain's API (/api/system/backup, /api/system/package, /api/system/storage).
 */
export function BackupScreen() {
  const t = useT(moduleMessages);
  return (
    <Screen module="backup" title={t("label.backup")}>
      <div className="backup">
        <BackupCard />
        <PackageCard />
        <StorageCard />
      </div>
    </Screen>
  );
}
