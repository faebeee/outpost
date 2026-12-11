import { useDashboardSetup, type DashboardSetupStepId } from "@outpost/api-client";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useT, type T } from "../../app/i18n";
import { Icon, Progress } from "../../ui/outpost";
import { homeMessages } from "./messages";

/** Hidden on this device (an admin who knows the way around). */
const HIDDEN_KEY = "outpost-home-setup-hidden";

type StepId = DashboardSetupStepId | "connect";
type Step = { id: StepId; done: boolean; count: number };

const STEP: Record<StepId, { icon: string; to: string; hash?: string }> = {
  accounts: { icon: "users", to: "/users" },
  storage: { icon: "storage", to: "/config", hash: "storage" },
  connect: { icon: "qr", to: "/connect" },
  maps: { icon: "map", to: "/setup/maps" },
  library: { icon: "library", to: "/setup/library" },
  supplies: { icon: "crate", to: "/supplies" },
  backup: { icon: "storage", to: "/backup" },
};

function readHidden() {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Home's "First steps" for admins after an install: accounts for the team, phones on HTTPS, where maps, books and files go, a map region, a book, the supplies, a backup.
 * What is done comes from core (`/api/dashboard/setup`); "phones on
 * HTTPS" is this device's own connection. Gone once every step is done,
 * or when hidden on this device.
 */
export function SetupChecklist() {
  const t = useT(homeMessages);
  const [hidden, setHidden] = useState(readHidden);
  const setup = useDashboardSetup({ query: { enabled: !hidden } });
  if (hidden || !setup.data) return null;

  const fromCore: Step[] = setup.data.steps;
  // after accounts: the phones need the certificate before most else works well on them
  const after = fromCore.findIndex((s) => s.id === "accounts") + 1;
  const steps: Step[] = [
    ...fromCore.slice(0, after),
    { id: "connect", done: window.location.protocol === "https:", count: 0 },
    ...fromCore.slice(after),
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;

  const hide = () => {
    try {
      localStorage.setItem(HIDDEN_KEY, "1");
    } catch {
      // private mode: hidden until the page reloads
    }
    setHidden(true);
  };

  return (
    <section className="card dash-panel dash-setup" aria-labelledby="dash-setup-title">
      <div className="card-head">
        <h2 className="h2" id="dash-setup-title">
          {t("setupTitle")}
        </h2>
        <span className="label">{t("setupCount", { done, of: steps.length })}</span>
        <button type="button" className="btn btn-ghost btn-sm dash-setup-hide" onClick={hide}>
          {t("setupHide")}
        </button>
      </div>
      <p className="help">{t("setupIntro")}</p>
      <Progress ratio={done / steps.length} />
      <ul className="list">
        {steps.map((s) => (
          <li key={s.id} className={s.done ? "is-done" : undefined}>
            <Link className="row" to={STEP[s.id].to} hash={STEP[s.id].hash}>
              <Icon name={s.done ? "ok" : STEP[s.id].icon} className={s.done ? "i-ok" : undefined} />
              <span className="row-main">
                <span className="row-title">{t(`setup.${s.id}`)}</span>
                <span className="row-meta">{s.done ? doneText(t, s) : t(`setup.${s.id}Hint`)}</span>
              </span>
              <span className="sr-only">{s.done ? t("setupDone") : t("setupOpen")}</span>
              <Icon name="chevron" className="i-sm" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function doneText(t: T<(typeof homeMessages)["en"]>, s: Step): string {
  switch (s.id) {
    case "accounts":
      return t("setup.accountsDone", { count: s.count });
    case "maps":
      return t("setup.mapsDone", { count: s.count });
    case "library":
      return t("setup.libraryDone", { count: s.count });
    case "supplies":
      return t("setup.suppliesDone", { count: s.count });
    default:
      return t("setupDone");
  }
}
