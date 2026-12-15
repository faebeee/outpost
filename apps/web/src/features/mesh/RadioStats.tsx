import { useMeshStats, type MeshLoadSample, type MeshRadioStats, type MeshStats } from "@outpost/api-client";
import { Dialog } from "../../app/Dialog";
import { formatDate, formatNumber, useT, type T } from "../../app/i18n";
import { Banner } from "../../ui/outpost";
import { fmtBytes, fmtUptime } from "../system/format";
import { Bar, Kv } from "../system/parts";
import { meshMessages } from "./messages";

type MT = T<(typeof meshMessages)["en"]>;

// the same limits as core's radio-health.ts (the Diagnostics check)
/** Above this the channel is busy: Meshtastic holds back its own traffic (percent). */
const BUSY_CHANNEL = 25;
/** Above this the radio nears the 10 % per hour Europe allows on 868 MHz (percent). */
const HIGH_AIRTIME = 8;
const LOW_BATTERY = 20;
/** while the dialog is open */
const REFRESH_MS = 15_000;

const num = (v: number | null | undefined) => (v == null ? null : formatNumber(v));
const pct = (v: number | null | undefined) => (v == null ? null : `${formatNumber(v, undefined, { maximumFractionDigits: 1 })} %`);
const when = (s: number | null | undefined) => (s == null ? null : formatDate(s * 1000, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }));

/** What the radio reports about itself, the USB link and what this outpost keeps: a dialog. */
export function RadioStatsDialog({ onClose }: { onClose: () => void }) {
  const t = useT(meshMessages);
  const stats = useMeshStats({ query: { refetchInterval: REFRESH_MS } });
  const s = stats.data;
  return (
    <Dialog
      title={t("statsTitle")}
      onClose={onClose}
      actions={
        <button type="button" className="btn" onClick={onClose}>
          {t("closeNodes")}
        </button>
      }
    >
      {stats.error && (
        <Banner tone="crit" title={t("loadFailed")}>
          {stats.error.message}
        </Banner>
      )}
      {s && <Stats t={t} s={s} />}
    </Dialog>
  );
}

function Stats({ t, s }: { t: MT; s: MeshStats }) {
  const r = s.radio;
  return (
    <div className="mesh-stats">
      <section aria-labelledby="mesh-stats-radio">
        <h3 id="mesh-stats-radio" className="label">
          {t("statsRadio")}
        </h3>
        {r ? (
          <>
            <p className="help">{t("statsReported", { when: when(r.at) ?? "" })}</p>
            <Load t={t} r={r} history={s.load} />
            <Kv
              rows={[
                [t("battery"), r.batteryLevel == null ? null : r.batteryLevel > 100 ? t("statsPowered") : `${r.batteryLevel} %`],
                [t("statsVoltage"), r.voltage == null ? null : `${formatNumber(r.voltage, undefined, { maximumFractionDigits: 2 })} V`],
                [t("statsUptime"), r.uptimeSeconds == null ? null : fmtUptime(r.uptimeSeconds)],
                [t("statsNodesOnline"), r.nodesOnline == null ? null : t("statsOf", { a: formatNumber(r.nodesOnline), b: formatNumber(r.nodesTotal ?? 0) })],
                [t("statsNoise"), r.noiseFloor == null ? null : `${r.noiseFloor} dBm`],
                [t("statsQueue"), r.queueMax ? t("statsOf", { a: formatNumber(r.queueMax - (r.queueFree ?? 0)), b: formatNumber(r.queueMax) }) : null],
                [t("statsMemory"), r.heapTotalBytes ? t("statsFreeOf", { a: fmtBytes(r.heapFreeBytes), b: fmtBytes(r.heapTotalBytes) }) : null],
              ]}
            />
            {r.batteryLevel != null && r.batteryLevel <= LOW_BATTERY && <Banner tone="cau" title={t("statsLowBattery")} />}
          </>
        ) : (
          <p className="help">{s.firmware === "meshcore" ? t("statsNoneMeshCore") : t("statsNone")}</p>
        )}
      </section>

      {r?.packetsRx != null && (
        <section aria-labelledby="mesh-stats-packets">
          <h3 id="mesh-stats-packets" className="label">
            {t("statsPackets")}
          </h3>
          <Kv
            rows={[
              [t("statsSent"), num(r.packetsTx)],
              [t("statsReceived"), num(r.packetsRx)],
              [t("statsCorrupt"), num(r.packetsRxBad)],
              [t("statsDuplicates"), num(r.packetsRxDupe)],
              [t("statsRelayed"), num(r.packetsRelayed)],
              [t("statsRelaysCanceled"), num(r.relaysCanceled)],
              [t("statsDropped"), num(r.packetsTxDropped)],
            ]}
          />
        </section>
      )}

      <section aria-labelledby="mesh-stats-link">
        <h3 id="mesh-stats-link" className="label">
          {t("statsLink")}
        </h3>
        <Kv
          rows={[
            [t("statsConnectedSince"), when(s.link.connectedSince) ?? t("statsNotConnected")],
            [t("statsConnections"), num(s.link.connections)],
            [t("statsData"), t("statsInOut", { in: fmtBytes(s.link.bytesIn), out: fmtBytes(s.link.bytesOut) })],
            [t("statsFrames"), t("statsInOut", { in: formatNumber(s.link.framesIn), out: formatNumber(s.link.framesOut) })],
            [t("statsUnreadable"), num(s.link.framesUnreadable)],
            [t("statsLastData"), when(s.link.lastFrameAt)],
          ]}
        />
      </section>

      <section aria-labelledby="mesh-stats-here">
        <h3 id="mesh-stats-here" className="label">
          {t("statsHere")}
        </h3>
        <Kv
          rows={[
            [t("statsMessagesIn"), t("statsDay", { all: formatNumber(s.messages.received), day: formatNumber(s.messages.received24h) })],
            [t("statsMessagesOut"), t("statsDay", { all: formatNumber(s.messages.sent), day: formatNumber(s.messages.sent24h) })],
            [t("statsDelivered"), num(s.messages.delivered)],
            [t("statsFailed"), num(s.messages.failed)],
            [t("statsHeard"), t("statsHeardValue", { m15: formatNumber(s.nodes.heard15m), h1: formatNumber(s.nodes.heard1h), h24: formatNumber(s.nodes.heard24h), total: formatNumber(s.nodes.total) })],
            [t("statsLocated"), num(s.nodes.located)],
          ]}
        />
      </section>
    </div>
  );
}

/** Channel load and own airtime: bars, and the reports since core started as a strip. */
function Load({ t, r, history }: { t: MT; r: MeshRadioStats; history: MeshLoadSample[] }) {
  const busy = r.channelUtilization;
  const air = r.airUtilTx;
  if (busy == null && air == null) return null;
  return (
    <div className="mesh-load">
      {busy != null && (
        <div className="mesh-load-row">
          <span className="label">{t("statsChannel")}</span>
          <Bar ratio={busy / 100} cells={20} tone={busy > BUSY_CHANNEL ? "cau" : undefined} label={t("statsChannel")} />
          <span className="mesh-load-value">{pct(busy)}</span>
        </div>
      )}
      {air != null && (
        <div className="mesh-load-row">
          <span className="label">{t("statsAirtime")}</span>
          <Bar ratio={air / 10} cells={20} tone={air > HIGH_AIRTIME ? "cau" : undefined} label={t("statsAirtime")} />
          <span className="mesh-load-value">{pct(air)}</span>
        </div>
      )}
      {busy != null && busy > BUSY_CHANNEL && <p className="help">{t("statsBusyHint")}</p>}
      {air != null && air > HIGH_AIRTIME && <p className="help">{t("statsAirtimeHint")}</p>}
      {history.length > 1 && (
        <div className="mesh-history" role="img" aria-label={t("statsHistory", { count: history.length })}>
          {history.map((h) => (
            <i
              key={h.at}
              className={h.channelUtilization != null && h.channelUtilization > BUSY_CHANNEL ? "is-busy" : undefined}
              style={{ blockSize: `${Math.max(4, Math.min(100, h.channelUtilization ?? 0))}%` }}
              title={`${when(h.at)}: ${pct(h.channelUtilization) ?? "--"}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
