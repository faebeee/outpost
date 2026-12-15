import type { MeshStats, MeshStatus } from '../domain/mesh.dto';

/** Above this, the channel is busy: Meshtastic itself starts holding back its own traffic (percent). */
export const BUSY_CHANNEL = 25;
/** Above this, the radio sends close to the 10 % per hour Europe's 868 MHz band allows (percent). */
export const HIGH_AIRTIME = 8;
export const LOW_BATTERY = 20;
/** More than this share of received packets corrupt, with enough of them to tell. */
export const BAD_RX_SHARE = 0.2;
const BAD_RX_MIN = 50;
/** Connected this long without a report from the radio about itself: telemetry seems off (seconds). */
const NO_TELEMETRY_S = 40 * 60;

export type HealthLevel = 'ok' | 'info' | 'warn' | 'fail';

/** The radio's health in English, for the diagnostics report. */
export interface RadioHealth {
  status: HealthLevel;
  summary: string;
  details: string[];
  fix: string | null;
}

const RANK: Record<HealthLevel, number> = { ok: 0, info: 1, warn: 2, fail: 3 };

function ago(seconds: number): string {
  if (seconds < 90) return `${Math.max(0, Math.round(seconds))} s`;
  if (seconds < 90 * 60) return `${Math.round(seconds / 60)} min`;
  if (seconds < 48 * 3600) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86_400)} days`;
}

const pct = (v: number) => `${v.toFixed(1)} %`;

/**
 * Judges the radio from its status and statistics: the connection first,
 * then what the radio reported (channel load, airtime, battery, corrupt
 * packets, a full queue) and what the link saw (unreadable frames).
 */
export function radioHealth(status: MeshStatus, stats: MeshStats, nowS = Math.floor(Date.now() / 1000)): RadioHealth {
  if (status.state === 'off') return { status: 'info', summary: 'Switched off', details: [], fix: null };
  if (status.state === 'no-device') {
    return {
      status: 'warn',
      summary: 'No radio connected',
      details: [status.error ?? '', status.device ? `Device: ${status.device}` : 'No device set (MESH_DEVICE).'].filter(Boolean),
      fix: 'Plug the radio into the Pi by USB. If it was never set up here, run ./install.sh after plugging it in.',
    };
  }
  if (status.state === 'connecting') return { status: 'info', summary: 'Connecting to the radio', details: [], fix: null };
  if (status.state === 'error') {
    return {
      status: 'fail',
      summary: "The radio doesn't answer",
      details: [status.error ?? ''].filter(Boolean),
      fix: "Unplug the radio and plug it in again. Check that it runs Meshtastic or MeshCore's USB companion firmware, and MESH_FIRMWARE in .env.",
    };
  }

  const r = status.radio;
  const firmware = r ? `${r.firmware === 'meshcore' ? 'MeshCore' : 'Meshtastic'}${r.firmwareVersion ? ` ${r.firmwareVersion}` : ''}` : 'unknown firmware';
  const since = stats.link.connectedSince;
  let level: HealthLevel = 'ok';
  const details: string[] = [];
  const fixes: string[] = [];
  const raise = (to: HealthLevel) => {
    if (RANK[to] > RANK[level]) level = to;
  };

  details.push(`${r?.name ?? 'Radio'} (${[firmware, r?.model].filter(Boolean).join(', ')}) on ${status.device ?? 'its device'}.`);
  if (stats.link.connections > 1) details.push(`Connected ${stats.link.connections} times since core started: it was unplugged or restarted.`);

  const s = stats.radio;
  if (s) {
    details.push(`Last report from the radio ${ago(nowS - (s.at ?? nowS))} ago.`);
    if (s.batteryLevel !== null) {
      const powered = s.batteryLevel > 100;
      details.push(`Battery: ${powered ? 'powered' : `${s.batteryLevel} %`}${s.voltage !== null ? `, ${s.voltage.toFixed(2)} V` : ''}.`);
      if (!powered && s.batteryLevel <= LOW_BATTERY) {
        raise('warn');
        fixes.push("Charge the radio's battery, or power it from the Pi's USB.");
      }
    }
    if (s.channelUtilization !== null) {
      details.push(`Channel busy ${pct(s.channelUtilization)} of the time.`);
      if (s.channelUtilization > BUSY_CHANNEL) {
        raise('warn');
        fixes.push('The channel is busy: messages may be delayed or lost. Fewer nodes sending positions and telemetry often, or a different channel or preset, helps.');
      }
    }
    if (s.airUtilTx !== null) {
      details.push(`This radio sent ${pct(s.airUtilTx)} of the last hour.`);
      if (s.airUtilTx > HIGH_AIRTIME) {
        raise('warn');
        fixes.push('This radio sends a lot: in Europe it may send at most 10 % of an hour on 868 MHz. Lower MESH_SEND_PER_MINUTE, or how often the radio sends its position and telemetry.');
      }
    }
    if (s.packetsRx !== null) {
      const bad = s.packetsRxBad ?? 0;
      details.push(`Packets: ${s.packetsTx ?? '?'} sent, ${s.packetsRx} received (${bad} corrupt, ${s.packetsRxDupe ?? 0} duplicates), ${s.packetsRelayed ?? 0} relayed.`);
      if (s.packetsRx + bad >= BAD_RX_MIN && bad / (s.packetsRx + bad) > BAD_RX_SHARE) {
        raise('warn');
        fixes.push('Many packets arrive corrupt: interference or a weak signal. Check the antenna (never run the radio without one) and place it higher, away from the Pi.');
      }
    }
    if (s.packetsTxDropped) {
      raise('info');
      details.push(`${s.packetsTxDropped} packets dropped before sending (the queue was full).`);
    }
    if (s.queueFree !== null && s.queueMax) details.push(`Send queue: ${s.queueMax - s.queueFree} of ${s.queueMax} waiting.`);
    if (s.queueFree === 0 && s.queueMax) {
      raise('warn');
      fixes.push('The radio\'s send queue is full: it can\'t keep up. Wait, and send fewer messages at once.');
    }
    if (s.nodesOnline !== null) details.push(`Nodes: ${s.nodesOnline} online of ${s.nodesTotal ?? '?'} the radio knows.`);
    if (s.noiseFloor !== null) details.push(`Noise floor: ${s.noiseFloor} dBm.`);
  } else if (r?.firmware === 'meshtastic' && since !== null && nowS - since > NO_TELEMETRY_S) {
    raise('info');
    details.push(`The radio sent no report about itself in ${ago(nowS - since)}.`);
    fixes.push("Turn on the radio's device telemetry in its app (Telemetry > Device metrics).");
  }
  if (stats.link.framesUnreadable > 0) {
    raise('info');
    details.push(`${stats.link.framesUnreadable} of ${stats.link.framesIn} frames from the radio couldn't be read.`);
  }

  const summary =
    level === 'ok' ? `Connected${since !== null ? ` for ${ago(nowS - since)}` : ''}` : level === 'info' ? 'Connected, worth a look' : 'Connected, with problems';
  return { status: level, summary, details, fix: fixes.length ? fixes.join(' ') : null };
}
