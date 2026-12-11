import {
  ApiError,
  getNetworkStatusQueryKey,
  getNetworkWifiSetupStateQueryKey,
  networkSwitchHotspot,
  useNetworkStatus,
  useNetworkWifiSetupState,
  type NetworkStatus,
  type WifiSetupState,
} from "@outpost/api-client";
import { toast } from "@outpost/ui/outpost.js";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { useConfirm } from "../../app/Dialog";
import { useT } from "../../app/i18n";
import { Rich } from "../../app/Rich";
import { Badge, Banner } from "../../ui/outpost";
import { hotspotMessages } from "./hotspotMessages";
import "./hotspot.css";

const message = (err: unknown) => (err instanceof ApiError || err instanceof Error ? err.message : String(err));

/**
 * The Hotspot card on the Network screen (admins): whether the Pi's hotspot
 * runs and on which interface, start it (or move it) and stop it. With the
 * hotspot fallback installed the choice is kept for every start (core's
 * POST /api/network/hotspot; root's host helper switches it). Shown once the
 * host helper has reported; the Wi-Fi card says what to install before.
 */
export function HotspotCard() {
  const status = useNetworkStatus({ query: { refetchInterval: 5000 } }).data;
  const wifi = useNetworkWifiSetupState({ query: { retry: false, refetchOnWindowFocus: false } }).data;
  if (!status?.hotspot.helper || !wifi) return null;
  return <HotspotSwitch status={status} wifi={wifi} />;
}

function HotspotSwitch({ status, wifi }: { status: NetworkStatus; wifi: WifiSetupState }) {
  const t = useT(hotspotMessages);
  const id = useId();
  const qc = useQueryClient();
  const [confirmEl, confirm] = useConfirm();
  // the host helper's last run when the switch went out (the Pi's clock); polls until a newer one answers
  const [sent, setSent] = useState<{ at: number; on: boolean; iface: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const h = status.hotspot;
  const active = h.active;
  const runningOn = wifi.interfaces.find((i) => i.hotspot)?.name ?? (active ? status.interface : null);
  const names = wifi.interfaces.map((i) => i.name);
  const capable = wifi.interfaces.filter((i) => i.ap !== false).map((i) => i.name);
  const [choice, setChoice] = useState(() => runningOn ?? wifi.hotspotInterface ?? capable[0] ?? "");
  const iface = choice || runningOn || "";
  const mode = wifi.hotspotMode;
  const ssid = wifi.hotspotSsid ?? status.ssid ?? "Outpost";
  const bootIface = wifi.hotspotInterface ?? iface;

  // while a switch is out: poll status and the Wi-Fi state until the helper answered
  useEffect(() => {
    if (!sent) return;
    const timer = window.setInterval(() => {
      void qc.invalidateQueries({ queryKey: getNetworkStatusQueryKey() });
      void qc.invalidateQueries({ queryKey: getNetworkWifiSetupStateQueryKey() });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [sent, qc]);
  const answered = sent !== null && !h.pending && (h.appliedAt ?? 0) > sent.at;
  const answerError = h.error;
  const doneOn = sent ? t("doneOn", { iface: sent.iface }) : "";
  const doneOff = t("doneOff");
  useEffect(() => {
    if (!answered || !sent) return;
    if (answerError) setError(answerError);
    else toast(sent.on ? doneOn : doneOff);
    setSent(null);
  }, [answered, answerError, sent, doneOn, doneOff]);

  const send = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const before = await networkSwitchHotspot(on ? { state: "on", interface: iface || undefined } : { state: "off" });
      setSent({ at: before.appliedAt ?? 0, on, iface });
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    const ok = await confirm({ title: t("stopTitle"), message: t("stopBody", { ssid }), confirm: t("stopConfirm") });
    if (ok) await send(false);
  };

  // what "start" would change: nothing while it runs there and is kept for every start
  const keptOnBoot = mode === "always" || mode === null;
  const startLabel = !active ? t("start", { iface }) : runningOn && runningOn !== iface ? t("move", { iface }) : t("keepOn");
  const startNeeded = !active || (!!runningOn && runningOn !== iface) || !keptOnBoot;
  const stopNeeded = active || (mode !== null && mode !== "off");
  // the hotspot takes the interface that joins the Wi-Fi: it stops joining (two radios in always mode swap instead)
  const joinLost =
    !!wifi.joinSsid &&
    wifi.joinInterface === iface &&
    !(mode === "always" && !!wifi.hotspotInterface && wifi.hotspotInterface !== iface);

  const boot =
    mode === "always"
      ? t("bootAlways", { iface: bootIface })
      : mode === "off"
        ? t("bootOff", { iface: bootIface })
        : mode === "fallback"
          ? t("bootFallback", { iface: bootIface, wifi: wifi.joinSsid ?? t("yourWifi") })
          : t("bootUnknown");

  /** "wlan0 · runs the hotspot now" */
  const label = (name: string) => {
    const i = wifi.interfaces.find((x) => x.name === name);
    if (i?.ap === false) return `${name} · ${t("noApShort")}`;
    const now = !i ? "" : i.hotspot ? t("nowHotspot") : i.connection ? t("nowConnected", { name: i.connection }) : i.state;
    return now ? `${name} · ${now}` : name;
  };

  return (
    <article className="card hotspot-card">
      <div className="card-head">
        <h2 className="h2">{t("cardTitle")}</h2>
        <Badge state={active ? "ok" : "off"} className="badge-sm">
          {active ? t("on") : t("off")}
        </Badge>
      </div>
      <div className="vstack hotspot-body">
        <p className="body-sm">
          {active && runningOn ? <Rich text={t("runsOn", { ssid, iface: runningOn })} /> : t("notRunning")} {boot}
        </p>
        {sent !== null ? (
          <Banner tone="info" title={t("sending")}>
            {t("sendingBody")}
          </Banner>
        ) : (
          <>
            {error && (
              <Banner tone="crit" title={t("failed")}>
                {error}
              </Banner>
            )}
            {names.length > 0 && (
              <div className="field">
                <label className="label" htmlFor={`${id}-iface`}>
                  {t("iface")}
                </label>
                <select id={`${id}-iface`} className="select" value={iface} onChange={(e) => setChoice(e.target.value)}>
                  {names.map((n) => (
                    <option key={n} value={n} disabled={!capable.includes(n)}>
                      {label(n)}
                    </option>
                  ))}
                </select>
                {joinLost && <span className="help">{t("joinLost", { iface, wifi: wifi.joinSsid ?? "" })}</span>}
                {active && runningOn && runningOn !== iface && (
                  <span className="help">
                    <Rich text={t("moves", { ssid })} />
                  </span>
                )}
              </div>
            )}
            <div className="hotspot-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || h.pending || !startNeeded || (names.length > 0 && !capable.includes(iface))}
                onClick={() => void send(true)}
              >
                {startLabel}
              </button>
              <button type="button" className="btn btn-crit" disabled={busy || h.pending || !stopNeeded} onClick={() => void stop()}>
                {t("stop")}
              </button>
            </div>
          </>
        )}
      </div>
      {confirmEl}
    </article>
  );
}
