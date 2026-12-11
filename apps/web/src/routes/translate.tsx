import { createFileRoute } from "@tanstack/react-router";
import { TranslateScreen } from "../features/translate/TranslateScreen";

export const Route = createFileRoute("/translate")({ component: TranslateScreen });
