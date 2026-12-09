import {
  getStorageStateQueryKey,
  useStorageChoose,
  useStorageScan,
  useStorageState,
  type StorageDrive,
  type StorageState,
} from "@outpost/api-client";
import { toast } from "@outpost/ui/outpost.js";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useConfirm } from "../../app/Dialog";
import { bytes } from "../../app/format";
import { useT, type T } from "../../app/i18n";
import { Rich } from "../../app/Rich";
import { Banner, Icon } from "../../ui/outpost";
import { Kv } from "../system/parts";
import "../system/update.css";
import "./storage.css";
import { storageMessages } from "./storageMessages";

type Tm = T<(typeof storageMessages)["en"]>;
/** "data" (the data folder) or a drive's UUID */
type Choice = string;

const driveName = (t: Tm, d: StorageDrive | undefined) => d?.label ?? t("storageUnnamed");

/** Where the data is now: "data", the drive's UUID, or null (its drive is unplugged). */
function current(s: StorageState): Choice | null {
  return s.location === "data" ? "data" : (s.drives.find((d) => d.inUse)?.uuid ?? null);
}

/**
 * The storage state, the choice and the move: polls while the helper has a
 * request or a move runs (core restarts during one, so errors are expected
 * then), and calls onMoved once a choice is through: ran tells whether a
 * move ran (false: the data was there already).
 */
function useStorage(onMoved: (s: StorageState, ran: boolean) => void) {
  const qc = useQueryClient();
  const [watch, setWatch] = useState<{ since: number | null } | null>(null);
  const q = useStorageState({
    query: {
      retry: false,
      refetchInterval: (query) => {
        const s = query.state.data;
        return watch || s?.requested != null || s?.run.state === "running" ? 1_500 : false;
      },
    },
  });
  const set = (s: StorageState) => qc.setQueryData(getStorageStateQueryKey(), s);
  const choose = useStorageChoose({ mutation: { onSuccess: set } });
  const scan = useStorageScan({ mutation: { onSuccess: set, meta: { toastError: true } } });
  const moved = useRef(onMoved);
  moved.current = onMoved;

  // a move has ended once the helper took the request and its run (a new one) finished
  useEffect(() => {
    const s = q.data;
    if (!watch || !s || s.requested !== null || s.run.state === "running" || s.run.startedAt === watch.since) return;
    setWatch(null);
    moved.current(s, true);
  }, [q.data, watch]);

  const move = async (choice: Choice) => {
    const since = q.data?.run.startedAt ?? null;
    const s = await choose.mutateAsync({ data: choice === "data" ? { target: "data" } : { target: "drive", uuid: choice } });
    // nothing to move (already there): done at once
    if (s.requested === null || s.requested === "scan") moved.current(s, false);
    else setWatch({ since });
  };
  return { q, choose, scan, move, moving: watch !== null || q.data?.run.state === "running" };
}

/** The data folder and every USB drive, as one choice. */
function Picker({ s, value, onChange, disabled }: { s: StorageState; value: Choice | null; onChange: (c: Choice) => void; disabled?: boolean }) {
  const t = useT(storageMessages);
  const now = current(s);
  return (
    <fieldset className="storage-picker" disabled={disabled}>
      <legend className="sr-only">{t("storageTitle")}</legend>
      <label className="check storage-option">
        <input type="radio" name="storage" checked={value === "data"} onChange={() => onChange("data")} />
        <span className="row-main">
          <span className="row-title">{t("storageSd")}</span>
          <span className="row-meta">{t("storageSdHint", { free: bytes(s.dataFree) })}</span>
        </span>
        {now === "data" && <span className="label">{t("storageNow")}</span>}
      </label>
      {s.drives.map((d) => {
        const fs = d.fsType ?? "?";
        return (
          <label key={d.uuid} className={`check storage-option${d.supported ? "" : " is-off"}`}>
            <input type="radio" name="storage" disabled={!d.supported} checked={value === d.uuid} onChange={() => onChange(d.uuid)} />
            <span className="row-main">
              <span className="row-title">{driveName(t, d)}</span>
              <span className="row-meta">
                {!d.supported
                  ? t("storageUnsupported", { fs })
                  : d.free != null
                    ? t("storageDriveFree", { size: bytes(d.size), fs, free: bytes(d.free) })
                    : t("storageDriveHint", { size: bytes(d.size), fs })}
              </span>
            </span>
            {d.inUse && <span className="label">{t("storageNow")}</span>}
          </label>
        );
      })}
      {s.drives.length === 0 && <p className="body-sm fg2">{t("storageNoDrives")}</p>}
    </fieldset>
  );
}

/** What the helper says while or after a move: moving, stuck, the last failure. */
function Status({ s, moving, error }: { s: StorageState; moving: boolean; error: Error | null }) {
  const t = useT(storageMessages);
  return (
    <>
      {moving && (
        <Banner tone="info" title={t("storageTitle")}>
          {t("storageMoving")}
        </Banner>
      )}
      {s.stuck && (
        <Banner tone="cau" title={t("storageStuckTitle")}>
          <Rich text={t("storageStuck")} />
        </Banner>
      )}
      {!moving && s.run.state === "failed" && s.run.error && (
        <Banner tone="crit" title={t("storageFailed")}>
          {s.run.error}
        </Banner>
      )}
      {error && (
        <Banner tone="crit" title={t("storageFailed")}>
          {error.message}
        </Banner>
      )}
    </>
  );
}

function movedToast(t: Tm, s: StorageState, ran: boolean) {
  if (!ran || s.run.state !== "done") return;
  toast(s.location === "drive" ? t("storageMovedDrive", { name: driveName(t, s.drives.find((d) => d.inUse)) }) : t("storageMovedBack"));
}

/**
 * Storage (Backup screen, admins): where maps, books and shared files are,
 * and moving them to a USB drive or back. Root's host helper (host/storage)
 * mounts the drive and moves the data; Outpost restarts on the way.
 */
export function StorageCard() {
  const t = useT(storageMessages);
  const [confirmEl, confirm] = useConfirm();
  const { q, choose, scan, move, moving } = useStorage((s, ran) => movedToast(t, s, ran));
  const [picked, setPicked] = useState<Choice | null>(null);
  const s = q.data;
  if (!s) return null;

  const now = current(s);
  const value = picked ?? now;
  const busy = moving || choose.isPending || (s.requested !== null && s.requested !== "scan");
  const target = s.drives.find((d) => d.uuid === value);
  const go = async () => {
    if (!value || value === now) return;
    const ok = await confirm({
      title: t("storageConfirmTitle"),
      message: value === "data" ? t("storageConfirmBack") : t("storageConfirmDrive", { name: driveName(t, target) }),
      confirm: t("storageConfirmAction"),
      tone: "primary",
    });
    if (!ok) return;
    await move(value).catch(() => undefined);
    setPicked(null);
  };

  return (
    <article className="card" id="storage">
      <div className="card-head">
        <h2 className="h2">{t("storageTitle")}</h2>
      </div>
      <p className="help">{t("storageIntro")}</p>
      {s.available && (
        <Kv
          rows={[
            [t("storageWhere"), s.location === "drive" ? t("storageOnDrive", { name: driveName(t, s.drives.find((d) => d.inUse)) }) : t("storageInData")],
            [t("storageFreeLabel"), bytes(s.location === "drive" ? s.drives.find((d) => d.inUse)?.free : s.dataFree)],
          ]}
        />
      )}
      {s.location === "drive" && !s.largePresent && <Banner tone="crit" title={t("storageMissing")} />}
      {!s.available ? (
        <p className="body-sm fg2">
          <Rich text={t("storageNotSetUp")} />
        </p>
      ) : (
        <>
          <Picker s={s} value={value} onChange={setPicked} disabled={busy} />
          <div className="update-actions">
            <button type="button" className="btn btn-ghost" disabled={busy || scan.isPending} onClick={() => scan.mutate()}>
              <Icon name="refresh" />
              {t("storageScan")}
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || !value || value === now} onClick={() => void go()}>
              {t("storageMove")}
            </button>
          </div>
          <Status s={s} moving={moving} error={choose.error} />
        </>
      )}
      {confirmEl}
    </article>
  );
}

/**
 * The first run's question, right after the first admin is made: where
 * maps, books and shared files should go. Skipped by itself where it can't
 * be answered (no storage helper: not a Pi, or not set up); "Decide later"
 * leaves it to Home's first steps and the Backup screen.
 */
export function StorageWelcome({ onDone }: { onDone: () => void }) {
  const t = useT(storageMessages);
  const { q, choose, scan, move, moving } = useStorage((s, ran) => {
    movedToast(t, s, ran);
    // a failed move stays here, with its error, to choose again
    if (!ran || s.run.state !== "failed") onDone();
  });
  const [picked, setPicked] = useState<Choice | null>(null);
  const s = q.data;
  const unavailable = (q.isError && !s) || (s && !s.available);
  useEffect(() => {
    if (unavailable) onDone();
  }, [unavailable, onDone]);
  if (!s || !s.available) return null;

  // a drive is the better place: offered first when there is one
  const value = picked ?? s.drives.find((d) => d.supported)?.uuid ?? "data";
  const busy = moving || choose.isPending || (s.requested !== null && s.requested !== "scan");
  return (
    <div className="auth-form storage-welcome">
      <h2 className="h2">{t("storageAskTitle")}</h2>
      <p className="body-sm fg2">{t("storageAskBody")}</p>
      <Picker s={s} value={value} onChange={setPicked} disabled={busy} />
      <button type="button" className="btn btn-ghost" disabled={busy || scan.isPending} onClick={() => scan.mutate()}>
        <Icon name="refresh" />
        {t("storageScan")}
      </button>
      <Status s={s} moving={moving} error={choose.error} />
      <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void move(value).catch(() => undefined)}>
        {t("storageContinue")}
      </button>
      <button type="button" className="btn btn-ghost btn-block" disabled={busy} onClick={onDone}>
        {t("storageLater")}
      </button>
    </div>
  );
}
