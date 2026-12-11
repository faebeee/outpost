import {
  useAssistantStatus,
  useLibraryBooks,
  useLibrarySync,
  useMapsJobs,
  useMapsRegions,
  useMapsStatus,
  useTranslateLanguages,
} from "@outpost/api-client";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { bytes } from "../../app/format";
import { useT, type T } from "../../app/i18n";
import { Screen } from "../../app/Screen";
import { Badge, Icon } from "../../ui/outpost";
import { isJobFinished } from "../maps/lib";
import { moduleMessages } from "../modules/messages";
import { isRunning, useModule } from "../modules/useModules";
import { setupMessages } from "./messages";
import "./setup.css";

type Tone = "ok" | "info" | "cau" | "off";

/** The back button of a Setup page, before its title: back to the overview. */
export function BackToSetup() {
  const t = useT(setupMessages);
  const label = useT(moduleMessages)("label.setup");
  return (
    <Link to="/setup" className="btn btn-ghost" aria-label={t("back")} title={t("back")}>
      <Icon name="back" />
      {label}
    </Link>
  );
}

/** Setup (admins): one card per installed module that needs data, each leading to its page. */
export function SetupScreen() {
  const t = useT(setupMessages);
  const title = useT(moduleMessages)("label.setup");
  const maps = isRunning(useModule("maps"));
  const library = isRunning(useModule("knowledge"));
  const translate = isRunning(useModule("translate"));
  const assistant = isRunning(useModule("assistant"));
  const any = maps || library || translate || assistant;
  return (
    <Screen module="setup" title={title}>
      <p className="help">{t("intro")}</p>
      {!any && <p className="empty">{t("notInstalled")}</p>}
      <div className="setup-grid">
        {maps && <MapsCard />}
        {library && <LibraryCard />}
        {translate && <TranslateCard />}
        {assistant && <AssistantCard />}
      </div>
    </Screen>
  );
}

function Card({ id, icon, to, line, tone, state }: { id: string; icon: string; to: string; line: ReactNode; tone: Tone; state: string }) {
  const t = useT(setupMessages);
  const label = useT(moduleMessages)(`label.${id}` as "label.maps");
  return (
    <Link to={to} className="card setup-card">
      <span className="setup-card-head">
        <Icon name={icon} />
        <span className="h2">{label}</span>
        <Badge state={tone} className="badge-sm">
          {state}
        </Badge>
      </span>
      <span className="body-sm fg2">{line}</span>
      <span className="setup-card-go label">
        {t("manage")}
        <Icon name="chevron" />
      </span>
    </Link>
  );
}

function MapsCard() {
  const t = useT(setupMessages);
  const status = useMapsStatus();
  const regions = useMapsRegions();
  const jobs = useMapsJobs({ query: { refetchInterval: 10_000 } });
  const list = regions.data?.regions ?? [];
  const busy = (jobs.data?.jobs ?? []).some((j) => !isJobFinished(j));
  const ready = status.data?.ready ?? true;
  const line = !ready ? t("mapsNotReady") : list.length ? t("regions", { count: list.length, size: bytes(list.reduce((n, r) => n + r.bytes, 0)) }) : t("nothingYet");
  return <Card id="maps" icon="map" to="/setup/maps" line={line} {...state(t, busy, !ready, list.length > 0)} />;
}

function LibraryCard() {
  const t = useT(setupMessages);
  const books = useLibraryBooks();
  const sync = useLibrarySync({ query: { refetchInterval: 10_000 } });
  const list = books.data?.books ?? [];
  const s = sync.data;
  const problem = s?.state !== "running" && (s?.result === "problems" || s?.result === "interrupted");
  const line = list.length ? t("books", { count: list.length, size: bytes(list.reduce((n, b) => n + (b.size ?? 0), 0)) }) : t("nothingYet");
  return <Card id="knowledge" icon="library" to="/setup/library" line={line} {...state(t, s?.state === "running", problem, list.length > 0)} />;
}

function TranslateCard() {
  const t = useT(setupMessages);
  const langs = useTranslateLanguages({ query: { refetchInterval: 10_000 } });
  const list = langs.data?.languages ?? [];
  const ready = list.filter((l) => l.toEnglish || l.fromEnglish).length;
  const busy = list.some((l) => l.state === "downloading" || l.state === "queued");
  const problem = list.some((l) => l.state === "failed" || l.update) || !!(langs.data?.catalogError && !langs.data.catalogUpdatedAt);
  const line = ready ? t("languages", { count: ready }) : t("nothingYet");
  return <Card id="translate" icon="translate" to="/setup/translate" line={line} {...state(t, busy, problem, ready > 0)} />;
}

function AssistantCard() {
  const t = useT(setupMessages);
  const status = useAssistantStatus();
  const n = status.data?.models ?? 0;
  return <Card id="assistant" icon="message" to="/setup/assistant" line={n ? t("models", { count: n }) : t("noModels")} {...state(t, false, false, n > 0)} />;
}

function state(t: T<(typeof setupMessages)["en"]>, busy: boolean, problem: boolean, has: boolean): { tone: Tone; state: string } {
  if (busy) return { tone: "info", state: t("downloading") };
  if (problem) return { tone: "cau", state: t("problem") };
  if (has) return { tone: "ok", state: t("ready") };
  return { tone: "off", state: t("nothingYet") };
}
