import {
  getSystemUpdateQueryKey,
  useSystemCheckUpdate,
  useSystemInstallUpdate,
  useSystemUpdate,
  type UpdateInstall,
  type UpdateStatus,
} from "@outpost/api-client";
import { utcDate } from "@outpost/ui/outpost.js";
import { ago } from "../../app/format";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog, useConfirm } from "../../app/Dialog";
import { Rich } from "../../app/Rich";
import { useSocketEvent } from "../../app/realtime";
import { Markdown } from "../info/Markdown";
import { Banner, Icon } from "../../ui/outpost";
import { Kv } from "./parts";
import "./update.css";
import { useT } from "../../app/i18n";
import { systemMessages } from "./messages";

/**
 * The update check's result (core asks GitHub once a day), kept current by
 * the /system event "update". Admins only: the system namespace and
 * /api/system/update refuse everyone else, so render its users only for
 * admins.
 */
export function useUpdateStatus() {
  const qc = useQueryClient();
  const query = useSystemUpdate({
    query: {
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      // while installing: core restarts on the way (the socket drops), so ask too
      refetchInterval: (q) => (underWay(q.state.data?.install) ? 3_000 : false),
      retry: (n) => n < 2,
    },
  });
  useSocketEvent("/system", "update", (status) => qc.setQueryData(getSystemUpdateQueryKey(), status));
  return query;
}

/** An install asked for or running. */
export const underWay = (i: UpdateInstall | undefined) => i?.state === "requested" || i?.state === "running";

/** when this page was loaded: a run finished after it means new code to load */
const LOADED_AT = Date.now();

/**
 * Installing the newest release from the app: asks first (Outpost is away
 * for a few minutes), then core asks the host to run ./update.sh.
 */
function useInstall(status: UpdateStatus | undefined) {
  const t = useT(systemMessages);
  const qc = useQueryClient();
  const [confirmEl, confirm] = useConfirm();
  const mutation = useSystemInstallUpdate({ mutation: { onSuccess: (s) => qc.setQueryData(getSystemUpdateQueryKey(), s) } });
  const can = !!status?.available && !!status.latest && !!status.install.enabled && !underWay(status.install);
  const start = async () => {
    if (!status?.latest) return;
    const ok = await confirm({
      title: t("installTitle", { version: status.latest }),
      message: (
        <>
          {t("installConfirm")}
          {status.actionNeeded ? ` ${t("installActionNeeded")}` : ""}
        </>
      ),
      confirm: t("installNow"),
      tone: "primary",
    });
    if (ok) mutation.mutate();
  };
  return { can, start, mutation, confirmEl };
}

/** The progress or the last result of an install from the app. */
function InstallProgress({ status }: { status: UpdateStatus }) {
  const t = useT(systemMessages);
  const i = status.install;
  if (!i.enabled && i.state === "ready") return null;
  const log = i.log.length > 0 && (
    <details className="update-log" open={i.state === "running" || i.state === "failed"}>
      <summary className="label">{t("installOutput")}</summary>
      <pre>{i.log.slice(-40).join("\n")}</pre>
    </details>
  );
  if (i.state === "requested") {
    return (
      <>
        <p className="label">{t("installWaiting")}</p>
        {i.stuck && (
          <Banner tone="cau" title={t("installStuckTitle")}>
            <Rich text={t("installStuck")} />
          </Banner>
        )}
      </>
    );
  }
  if (i.state === "running") {
    return (
      <>
        <Banner tone="info" title={t("installRunning", { version: status.latest ?? "" })}>
          {t("installRunningBody")}
        </Banner>
        {log}
      </>
    );
  }
  if (i.state === "failed") {
    return (
      <>
        <Banner tone="crit" title={t("installFailed")}>
          {i.error} <Rich text={t("installFailedHint")} />
        </Banner>
        {log}
      </>
    );
  }
  if (i.state === "done" && i.finishedAt) {
    const fresh = i.finishedAt > LOADED_AT - 60_000;
    return (
      <>
        <p className="label">
          {i.from && i.to && i.from !== i.to
            ? t("installDone", { from: i.from, to: i.to, when: ago(i.finishedAt / 1000) })
            : t("installDoneSame", { when: ago(i.finishedAt / 1000) })}
        </p>
        {fresh && (
          <Banner
            tone="ok"
            title={t("installReloadTitle")}
            action={
              <button type="button" className="btn" onClick={() => window.location.reload()}>
                {t("installReload")}
              </button>
            }
          >
            {t("installReloadBody")}
          </Banner>
        )}
        {fresh && i.image && (
          <p className="body-sm fg2">
            <Rich text={t("installImage")} />
          </p>
        )}
        {log}
      </>
    );
  }
  return null;
}

/** "Later" hides the banner for one version, per browser. */
const DISMISS_KEY = "outpost-update-dismissed";
function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

const UPDATE_COMMAND = "./update.sh";

/** The release's notes, rendered like a docs page (its links stay text). */
function NotesDialog({ status, onClose }: { status: UpdateStatus; onClose: () => void }) {
  const t = useT(systemMessages);
  return (
    <Dialog title={t("whatsNewIn", { version: status.latest ?? "" })} onClose={onClose}>
      {status.notes ? (
        <Markdown markdown={status.notes} file="07-changelog.md" entries={[]} />
      ) : (
        <p className="label">{t("noNotes")}</p>
      )}
      <p className="label">
        {t("installWith")} <code>{UPDATE_COMMAND}</code> {t("installWithEnd")}
      </p>
    </Dialog>
  );
}

/** Home: an info banner (caution when the release needs action) while a newer release exists. Admins only. */
export function UpdateBanner() {
  const t = useT(systemMessages);
  const { data } = useUpdateStatus();
  const [dismissed, setDismissed] = useState(readDismissed);
  const [notes, setNotes] = useState(false);
  const install = useInstall(data);
  if (data && underWay(data.install)) {
    return (
      <Banner tone="info" title={t("installRunning", { version: data.latest ?? "" })}>
        {t("installRunningBody")}
      </Banner>
    );
  }
  if (!data?.available || !data.latest || dismissed === data.latest) return null;

  const later = () => {
    try {
      localStorage.setItem(DISMISS_KEY, data.latest!);
    } catch {
      /* storage unavailable: hidden until the next page load */
    }
    setDismissed(data.latest);
  };

  return (
    <>
      <Banner
        tone={data.actionNeeded ? "cau" : "info"}
        title={t("available2", { version: data.latest })}
        action={
          <div className="update-actions">
            {install.can && (
              <button type="button" className="btn btn-primary" onClick={() => void install.start()} disabled={install.mutation.isPending}>
                {t("installNow")}
              </button>
            )}
            <button type="button" className="btn" onClick={() => setNotes(true)}>
              {t("whatsNew")}
            </button>
            <button type="button" className="btn" onClick={later}>
              {t("later")}
            </button>
          </div>
        }
      >
        {t("installed")}: {data.installed ?? t("unknown")}
        {data.releasedAt ? t("released", { date: utcDate(data.releasedAt) }) : ""}
        {data.actionNeeded ? t("actionNeeded") : ""}
        {data.install.enabled ? (
          "."
        ) : (
          <>
            {t("onPiRun")} <code>{UPDATE_COMMAND}</code>.
          </>
        )}
      </Banner>
      {install.mutation.error && (
        <Banner tone="crit" title={t("installFailed")}>
          {install.mutation.error.message}
        </Banner>
      )}
      {notes && <NotesDialog status={data} onClose={() => setNotes(false)} />}
      {install.confirmEl}
    </>
  );
}

/** System: the installed version, the newest release, "Check now" and installing it. */
export function UpdateCard() {
  const t = useT(systemMessages);
  const qc = useQueryClient();
  const { data, error } = useUpdateStatus();
  const check = useSystemCheckUpdate({
    mutation: { onSuccess: (status) => qc.setQueryData(getSystemUpdateQueryKey(), status) },
  });
  const [notes, setNotes] = useState(false);
  const install = useInstall(data);
  const busy = check.isPending || !!data?.checking;

  let line: string;
  if (!data) line = error ? error.message : t("loading");
  else if (!data.enabled) line = t("checkOff");
  else if (data.available && data.install.enabled) line = t("availableInstall", { version: data.latest ?? "" });
  else if (data.available) line = t("availableRun", { version: data.latest ?? "", command: UPDATE_COMMAND });
  else if (data.checkedAt && !data.latest) line = t("noRelease");
  else if (data.checkedAt) line = t("upToDate");
  else line = t("notChecked");

  return (
    <article className="card">
      <div className="card-head">
        <h2 className="h2">{t("version")}</h2>
      </div>
      <p className="label">{line}</p>
      {data && (
        <Kv
          rows={[
            [t("installed"), data.installed ?? t("unknown")],
            [t("newest"), data.latest ? `${data.latest}${data.releasedAt ? ` (${utcDate(data.releasedAt)})` : ""}` : null],
            [t("lastChecked"), data.enabled ? (data.checkedAt ? ago(data.checkedAt / 1000) : t("never")) : null],
            [t("lastError"), data.error],
          ]}
        />
      )}
      {check.error && <Banner tone="crit" title={t("notCheckedTitle")}>{check.error.message}</Banner>}
      {data && <InstallProgress status={data} />}
      {install.mutation.error && (
        <Banner tone="crit" title={t("installFailed")}>
          {install.mutation.error.message}
        </Banner>
      )}
      <div className="update-actions">
        {install.can && (
          <button type="button" className="btn btn-primary" onClick={() => void install.start()} disabled={install.mutation.isPending}>
            <Icon name="download" />
            {t("installVersion", { version: data!.latest! })}
          </button>
        )}
        {data?.enabled && (
          <button type="button" className="btn" onClick={() => check.mutate()} disabled={busy}>
            <Icon name="refresh" />
            {busy ? t("checking") : t("checkNow")}
          </button>
        )}
        {data?.latest && data.notes && (
          <button type="button" className="btn" onClick={() => setNotes(true)}>
            {data.available ? t("whatsNew") : t("releaseNotes")}
          </button>
        )}
      </div>
      {notes && data && <NotesDialog status={data} onClose={() => setNotes(false)} />}
      {install.confirmEl}
    </article>
  );
}
