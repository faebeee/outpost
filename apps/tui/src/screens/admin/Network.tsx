import {
  type HotspotClient,
  networkBlock,
  networkForget,
  networkSetName,
  networkUnblock,
  networkWifiSetupApply,
  networkWifiSetupScan,
  type WifiSetupState,
  useNetworkClients,
  useNetworkStatus,
  useNetworkWifiSetupState,
} from "@outpost/api-client";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { useAction } from "../../ui/action";
import { ago, clock, errorText, fit } from "../../ui/format";
import { Confirm, Form } from "../../ui/Form";
import { useFrame } from "../../ui/frame";
import { List, step } from "../../ui/List";

type Mode =
  | { at: "list" }
  | { at: "wifi" }
  | { at: "name"; client: HotspotClient }
  | { at: "block"; client: HotspotClient }
  | { at: "forget"; client: HotspotClient };

const label = (c: HotspotClient) => c.name || c.hostname || c.vendor || c.mac;

/**
 * Network: the hotspot's state, the devices on it (name, block, forget) and
 * the Wi-Fi settings (hotspot or a Wi-Fi network, interfaces, country).
 */
export function NetworkSection({ onBack }: { onBack: () => void }) {
  const { rows, columns } = useFrame();
  const status = useNetworkStatus({ query: { refetchInterval: 5_000 } });
  const clients = useNetworkClients({ query: { refetchInterval: 5_000 } });
  const wifi = useNetworkWifiSetupState({ query: { refetchInterval: (q) => (q.state.data?.applying ? 2_000 : 15_000) } });
  const { busy, run } = useAction("/api/network");
  const [at, setAt] = useState(0);
  const [mode, setMode] = useState<Mode>({ at: "list" });
  const back = () => setMode({ at: "list" });

  const list = [...(clients.data ?? [])].sort(
    (a, b) => Number(b.connected) - Number(a.connected) || Number(b.blocked) - Number(a.blocked) || label(a).localeCompare(label(b)),
  );
  const sel = list[Math.min(at, list.length - 1)];

  useInput(
    (input, key) => {
      if (key.escape) return onBack();
      const next = step(key, input, at, list.length);
      if (next !== null) return setAt(next);
      if (busy) return;
      if (input === "w") return setMode({ at: "wifi" });
      if (input === "s") return void run(() => networkWifiSetupScan(), "Looked for Wi-Fi networks again.");
      if (!sel) return;
      if (input === "N") setMode({ at: "name", client: sel });
      if (input === "b") {
        if (sel.blocked) void run(() => networkUnblock(sel.mac), `${label(sel)} may join again.`);
        else setMode({ at: "block", client: sel });
      }
      if (input === "f" && !sel.connected) setMode({ at: "forget", client: sel });
    },
    { isActive: mode.at === "list" },
  );

  if (status.error) return <Text color="red">Can't read the network: {errorText(status.error)} (Esc back)</Text>;
  const s = status.data;
  if (!s) return <Text dimColor>Loading…</Text>;

  if (mode.at === "wifi") {
    if (!wifi.data) return <Text dimColor>Loading the Wi-Fi settings…</Text>;
    return <WifiForm state={wifi.data} onDone={back} />;
  }
  if (mode.at === "name") {
    return (
      <Form
        title={`Name for ${mode.client.mac}`}
        busy={busy}
        submitLabel="save"
        fields={[{ name: "name", label: "Name", max: 60, initial: mode.client.name ?? "", placeholder: "empty: no name" }]}
        onCancel={back}
        onSubmit={async (v) => {
          if (await run(() => networkSetName(mode.client.mac, { name: v.name!.trim() || null }), "Name saved.")) back();
        }}
      />
    );
  }

  const h = s.hotspot;
  const w = wifi.data;
  return (
    <Box flexDirection="column">
      <Text>
        <Text bold>Hotspot </Text>
        <Text color={h.active ? "green" : "gray"}>{h.active ? "ON" : "OFF"}</Text>
        <Text dimColor>
          {s.ssid ? ` · ${s.ssid}` : ""}
          {s.interface ? ` on ${s.interface}` : ""}
          {s.channel ? ` · channel ${s.channel}` : ""} · {s.connected} connected · {s.blocked} blocked
        </Text>
      </Text>
      {w && (
        <Text dimColor wrap="truncate-end">
          Wi-Fi settings:{" "}
          {w.hotspotMode === "off"
            ? `hotspot stopped${w.joinSsid ? `, joins ${w.joinSsid}${w.joinInterface ? ` with ${w.joinInterface}` : ""}` : ""} (opens only without another connection)`
            : w.hotspotMode === "fallback" && w.joinSsid
            ? `joins ${w.joinSsid}${w.joinInterface ? ` with ${w.joinInterface}` : ""}, hotspot only when it is out of range`
            : `hotspot${w.hotspotInterface ? ` on ${w.hotspotInterface}` : ""}${w.joinSsid && w.joinInterface ? `, ${w.joinInterface} also joins ${w.joinSsid}` : ""}`}
          {w.country ? ` · country ${w.country}` : ""}
        </Text>
      )}
      {w?.applying ? (
        <Text color="cyan">Applying the Wi-Fi settings…</Text>
      ) : w?.hotspotOpen ? (
        <Text color="yellow">The hotspot is open (no password): press w to set one.</Text>
      ) : null}
      {w?.error && <Text color="red">Wi-Fi settings: {w.error}</Text>}
      {h.error && <Text color="red">Hotspot: {h.error}</Text>}
      {!h.helper && <Text color="yellow">The network host helper is not installed: the Wi-Fi settings can't be applied (./install.sh offers it).</Text>}
      {s.enforcer.error && <Text color="red">Block list: {s.enforcer.error}</Text>}

      <Box marginTop={1} flexDirection="column">
        <Text bold>Devices</Text>
        <List
          items={list}
          selected={at}
          height={rows - 10}
          empty={s.leasesReadable ? "No device has joined the hotspot yet." : "The hotspot's device list can't be read here."}
          render={(c) => (
            <Text wrap="truncate-end">
              <Text color={c.blocked ? "red" : c.connected ? "green" : "gray"}>{c.blocked ? "■ " : c.connected ? "● " : "○ "}</Text>
              {fit(label(c), Math.max(16, columns - 64))}
              <Text dimColor>
                {" "}
                {fit(c.ip ?? "", 16)}
                {fit(c.mac, 18)}
                {c.connected ? (c.station?.signalDbm != null ? `${c.station.signalDbm} dBm` : "online") : c.lastSeen ? ago(c.lastSeen) : ""}
              </Text>
              {c.you ? <Text color="cyan"> · you</Text> : null}
            </Text>
          )}
        />
      </Box>
      {mode.at === "block" ? (
        <Confirm
          question={`Block ${label(mode.client)}? It can't join the hotspot until you unblock it.${mode.client.you ? " That is the device you're using." : ""}`}
          onNo={back}
          onYes={() => {
            const c = mode.client;
            back();
            void run(() => networkBlock(c.mac, {}), `${label(c)} blocked.`);
          }}
        />
      ) : mode.at === "forget" ? (
        <Confirm
          question={`Forget ${label(mode.client)} (its name and history)?`}
          onNo={back}
          onYes={() => {
            const c = mode.client;
            back();
            void run(() => networkForget(c.mac), `${label(c)} forgotten.`);
          }}
        />
      ) : (
        <Text dimColor>
          ↑↓ select · b {sel?.blocked ? "unblock" : "block"} · N name{sel && !sel.connected ? " · f forget" : ""} · w Wi-Fi settings · s scan · Esc back
          {busy ? " · working…" : ""}
        </Text>
      )}
    </Box>
  );
}

/** Where Outpost is once the Pi joined a Wi-Fi: its .local name. */
function joinedUrl(s: WifiSetupState): string {
  return `https://${s.hostname ?? "outpost"}.local:${s.port}`;
}

/**
 * The Wi-Fi settings, as in the web app's Network screen: the Pi runs its
 * hotspot (and may join a Wi-Fi with a second interface), or joins a Wi-Fi
 * and opens the hotspot only when that is out of range.
 */
function WifiForm({ state: s, onDone }: { state: WifiSetupState; onDone: () => void }) {
  const { busy, run } = useAction("/api/network");
  const [error, setError] = useState<string | null>(null);
  const names = s.interfaces.map((i) => i.name);
  const canAp = s.interfaces.filter((i) => i.ap !== false).map((i) => i.name);
  const hotspotNow = s.interfaces.find((i) => i.hotspot)?.name ?? null;
  const two = names.length >= 2;
  const hotspotName = s.hotspotSsid ?? "Outpost";
  const isWifi = (s.hotspotMode === "fallback" || s.hotspotMode === "off") && !!s.joinSsid;
  const iface = (n: string) => {
    const i = s.interfaces.find((x) => x.name === n);
    const now = !i ? "" : i.hotspot ? "hotspot now" : i.connection ? `on ${i.connection}` : i.state;
    return { value: n, label: now ? `${n} (${now})` : n };
  };
  const nearby = [...s.networks].sort((a, b) => b.signal - a.signal).slice(0, 6);

  if (!s.helper) {
    return (
      <Box flexDirection="column">
        <Text color="yellow">The network host helper is not installed, so the Wi-Fi settings can't be applied. Re-run ./install.sh and let it install the helper.</Text>
        <EscBack onBack={onDone} />
      </Box>
    );
  }
  if (!names.length) {
    return (
      <Box flexDirection="column">
        <Text color="yellow">No Wi-Fi interface found on this Pi.</Text>
        <EscBack onBack={onDone} />
      </Box>
    );
  }

  /** what the new settings do to connections (an SSH session over the Wi-Fi may well be one of them) */
  const effects = (v: Record<string, string>): string[] => {
    const hotspot = v.mode === "hotspot" ? v.hotspot! : null;
    const join = v.mode === "wifi" ? v.join! : v.also && v.also !== "-" ? v.also : null;
    const wifi = v.ssid?.trim() || "the Wi-Fi";
    const out: string[] = [];
    if (!hotspot && join) out.push(`The hotspot closes; reach Outpost on ${wifi} at ${joinedUrl(s)}. If the Pi can't join it, the hotspot comes back within a minute.`);
    else if (hotspot && hotspotNow && hotspot !== hotspotNow) out.push(`The hotspot moves to ${hotspot}: devices on it lose the connection for a moment.`);
    else if (hotspot && !hotspotNow) out.push(`The Pi opens its hotspot ${hotspotName} on ${hotspot}: devices on your Wi-Fi lose the Pi.`);
    if (hotspot && hotspotNow && v.hotspotPassword) out.push(`The hotspot restarts with the new password: devices on ${hotspotName} join again with it.`);
    out.push("An SSH session over the Wi-Fi being changed may drop; the settings are applied anyway.");
    return out;
  };

  return (
    <Box flexDirection="column">
      {nearby.length > 0 && (
        <Text dimColor wrap="truncate-end">
          Nearby: {nearby.map((n) => `${n.ssid} (${n.signal}%${n.secure ? "" : ", open"})`).join(" · ")}
        </Text>
      )}
      <Form
        title="Wi-Fi settings"
        intro={effects}
        busy={busy}
        error={error}
        submitLabel="apply"
        fields={[
          {
            name: "mode",
            label: "Mode",
            kind: "choice",
            initial: isWifi ? "wifi" : "hotspot",
            options: [
              { value: "hotspot", label: `Hotspot ${hotspotName}` },
              { value: "wifi", label: "Join a Wi-Fi" },
            ],
          },
          {
            name: "hotspot",
            label: "Hotspot on",
            kind: "choice",
            initial: s.hotspotInterface ?? hotspotNow ?? canAp[0],
            options: (canAp.length ? canAp : names).map(iface),
            when: (v) => v.mode === "hotspot",
          },
          {
            name: "also",
            label: "Also join with",
            kind: "choice",
            initial: s.joinSsid && s.joinInterface && !isWifi ? s.joinInterface : "-",
            options: [{ value: "-", label: "none" }, ...names.map(iface)],
            when: (v) => two && v.mode === "hotspot",
          },
          {
            name: "join",
            label: "Join with",
            kind: "choice",
            initial: s.joinInterface ?? names[0],
            options: names.map(iface),
            when: (v) => two && v.mode === "wifi",
          },
          {
            name: "ssid",
            label: "Wi-Fi name",
            initial: s.joinSsid ?? "",
            max: 32,
            required: true,
            when: (v) => v.mode === "wifi" || (!!v.also && v.also !== "-"),
          },
          {
            name: "password",
            label: "Password",
            mask: true,
            max: 64,
            placeholder: "empty: the saved one, or an open Wi-Fi",
            when: (v) => v.mode === "wifi" || (!!v.also && v.also !== "-"),
          },
          {
            // shown as typed: a typo would lock every device out of the hotspot
            name: "hotspotPassword",
            label: s.hotspotOpen ? "Hotspot password" : "New hotspot password",
            max: 63,
            required: s.hotspotOpen,
            placeholder: s.hotspotOpen ? "required: the hotspot is open" : "empty: keep it",
            when: (v) => s.hotspotOpen || v.mode === "hotspot",
          },
          { name: "country", label: "Country", initial: s.country ?? "", max: 2, placeholder: "e.g. CH, DE, US" },
        ]}
        onCancel={onDone}
        onSubmit={async (v) => {
          const country = (v.country ?? "").trim().toUpperCase();
          if (!/^[A-Z]{2}$/.test(country)) return setError("Country: the two-letter code, e.g. CH.");
          const hotspot = v.mode === "hotspot" ? v.hotspot! : null;
          const join = v.mode === "wifi" ? (v.join ?? names[0]!) : v.also && v.also !== "-" ? v.also : null;
          if (hotspot && join === hotspot) return setError("The hotspot and the Wi-Fi need two different interfaces.");
          if (v.password && v.password.length < 8) return setError("A Wi-Fi password has 8 to 63 characters.");
          const hotspotPassword = v.hotspotPassword ?? "";
          if (s.hotspotOpen && !hotspotPassword) return setError("The hotspot is open: choose a password for it.");
          if (hotspotPassword && (hotspotPassword.length < 8 || !/^[\x20-\x7e]+$/.test(hotspotPassword) || hotspotPassword.includes('"'))) {
            return setError("The hotspot password has 8 to 63 characters (letters, digits, punctuation, no double quote).");
          }
          setError(null);
          const ok = await run(
            () =>
              networkWifiSetupApply({
                hotspotInterface: hotspot,
                joinInterface: join,
                ssid: join ? v.ssid!.trim() : undefined,
                password: join ? v.password : undefined,
                hotspotPassword: hotspotPassword || undefined,
                country,
              }),
            `Wi-Fi settings sent at ${clock(Date.now() / 1000)}: the Pi applies them in a few seconds.`,
          );
          if (ok) onDone();
        }}
      />
    </Box>
  );
}

function EscBack({ onBack }: { onBack: () => void }) {
  useInput((_i, key) => void (key.escape && onBack()));
  return <Text dimColor>Esc back</Text>;
}
