import { Screen } from "../../app/Screen";
import { useT } from "../../app/i18n";
import { FeatureSwitches } from "../modules/FeatureSwitches";
import { moduleMessages } from "../modules/messages";
import { SshCard } from "./SshCard";
import "./config.css";

/**
 * Config (admins only): what this outpost offers. The features an admin
 * turns on and off (FeatureSwitches) and SSH on the Pi (SshCard); the read-only .env values stay
 * on Settings; a module is started on its own screen (START).
 */
export function ConfigScreen() {
  const t = useT(moduleMessages);
  return (
    <Screen module="config" title={t("label.config")}>
      <div className="config">
        <FeatureSwitches />
        <SshCard />
      </div>
    </Screen>
  );
}
