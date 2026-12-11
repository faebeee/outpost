import { useT } from "../../app/i18n";
import { Screen } from "../../app/Screen";
import { AssistantModelsSetup } from "../assistant/AssistantScreen";
import { Catalog, CatalogContext } from "../library/Catalog";
import { ModuleGate } from "../modules/ModuleGate";
import { moduleMessages } from "../modules/messages";
import { TranslateLanguagesSetup } from "../translate/TranslateScreen";
import { BackToSetup } from "./SetupScreen";

/** Setup > Library (admins): choose the books (download, delete), retry the sync. */
export function SetupLibrary() {
  const label = useT(moduleMessages)("label.knowledge");
  return (
    <Screen module="setup" title={label} context={<CatalogContext />} back={<BackToSetup />}>
      <ModuleGate id="knowledge">
        <Catalog />
      </ModuleGate>
    </Screen>
  );
}

/** Setup > Translate (admins): download, update and delete languages. */
export function SetupTranslate() {
  const label = useT(moduleMessages)("label.translate");
  return (
    <Screen module="setup" title={label} back={<BackToSetup />}>
      <ModuleGate id="translate">
        <TranslateLanguagesSetup />
      </ModuleGate>
    </Screen>
  );
}

/** Setup > Assistant (admins, read only): Ollama's models and how to add one. */
export function SetupAssistant() {
  const label = useT(moduleMessages)("label.assistant");
  return (
    <Screen module="setup" title={label} back={<BackToSetup />}>
      <ModuleGate id="assistant">
        <AssistantModelsSetup />
      </ModuleGate>
    </Screen>
  );
}
