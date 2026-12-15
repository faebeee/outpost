import { Screen } from "../../app/Screen";
import { useT } from "../../app/i18n";
import { FeatureSwitches } from "../modules/FeatureSwitches";
import { moduleMessages } from "../modules/messages";
import { NameCard } from "./NameCard";
import { SshCard } from "./SshCard";
import { StorageCard } from "./Storage";
import "./config.css";

/**
 * Config (admins only): this outpost's name (NameCard), what it offers and
 * how the Pi is set up.
 * The features an admin turns on and off (FeatureSwitches), where maps,
 * books and files are kept (StorageCard, /api/system/storage) and SSH on
 * the Pi (SshCard); the read-only .env values stay
 * on Settings; a module is started on its own screen (START).
 */
export function ConfigScreen() {
  const t = useT(moduleMessages);
  return (
    <Screen module="config" title={t("label.config")}>
      <div className="config">
        <NameCard />
        <FeatureSwitches />
        <StorageCard />
        <SshCard />
      </div>
    </Screen>
  );
}
