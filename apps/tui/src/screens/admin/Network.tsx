import {
  type NetworkInterface,
  type NetworkState,
  networkInterface,
  networkScan,
  networkSetCountry,
  networkSetInterface,
  useNetworkInterfaces,
} from "@outpost/api-client";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { useAction } from "../../ui/action";
import { clock, errorText, fit } from "../../ui/format";
import { Form } from "../../ui/Form";
import { useFrame } from "../../ui/frame";
import { List, step } from "../../ui/List";

type Mode = { at: "list" } | { at: "edit"; iface: NetworkInterface; password: string | null } | { at: "country" };

/** What an interface does now, in a few words. */
function jobText(i: NetworkInterface, s: NetworkState): string {
  if (i.type === "ethernet") return "cable";
  if (i.rescue) return `rescue hotspot ${s.rescue.ssid}`;
  if (i.job === "join") return `joins ${i.ssid ?? "?"}`;
  if (i.job === "hotspot") return `hotspot ${i.ssid ?? "?"}`;
  return i.connection ? `not used by Outpost (${i.connection})` : "not used";
}

/**
 * Network: every interface of the Pi; Enter on a Wi-Fi interface sets its
 * job (join a Wi-Fi or run a hotspot), as on the web app's interface pages.
 */
export function NetworkSection({ onBack }: { onBack: () => void }) {
  const { rows, columns } = useFrame();
  const state = useNetworkInterfaces({ query: { refetchInterval: (q) => (q.state.data?.applying ? 2_000 : 10_000) } });
  const { busy, run } = useAction("/api/network");
  const [at, setAt] = useState(0);
  const [mode, setMode] = useState<Mode>({ at: "list" });
  const back = () => setMode({ at: "list" });
  const list = state.data?.interfaces ?? [];
  const sel = list[Math.min(at, list.length - 1)];

  useInput(
    (input, key) => {
      if (key.escape) return onBack();
      const next = step(key, input, at, list.length);
      if (next !== null) return setAt(next);
      if (busy) return;
      if (input === "s") return void run(() => networkScan(), "Looking for Wi-Fi networks again.");
      if (input === "c") return setMode({ at: "country" });
      if (key.return && sel?.type === "wifi") {
        // the hotspot's password comes with the interface's own page
        void networkInterface(sel.name)
          .then((d) => setMode({ at: "edit", iface: d.interface, password: d.hotspotPassword }))
          .catch(() => setMode({ at: "edit", iface: sel, password: null }));
      }
    },
    { isActive: mode.at === "list" },
  );

  if (state.error) return <Text color="red">Can't read the network: {errorText(state.error)} (Esc back)</Text>;
  const s = state.data;
  if (!s) return <Text dimColor>Loading…</Text>;

  if (mode.at === "edit") return <InterfaceForm state={s} iface={mode.iface} password={mode.password} onDone={back} />;
  if (mode.at === "country") {
    return (
      <Form
        title="Wi-Fi country"
        intro={["Which channels and power the Wi-Fi may use (required by law)."]}
        busy={busy}
        submitLabel="save"
        fields={[{ name: "country", label: "Country", initial: s.country ?? "", max: 2, required: true, placeholder: "e.g. CH, DE, US" }]}
        onCancel={back}
        onSubmit={async (v) => {
          const country = v.country!.trim().toUpperCase();
          if (await run(() => networkSetCountry({ country }), `Wi-Fi country ${country} sent.`)) back();
        }}
      />
    );
  }

  return (
    <Box flexDirection="column">
      {!s.helper && <Text color="yellow">The Wi-Fi helper is not installed on the Pi: ./manage.sh network install-helper.</Text>}
      {s.applying && <Text color="cyan">Applying a change{s.applyingInterface ? ` to ${s.applyingInterface}` : ""}…</Text>}
      {s.error && (
        <Text color="red">
          {s.errorInterface ? `${s.errorInterface}: ` : ""}
          {s.error}
        </Text>
      )}
      <Text dimColor wrap="truncate-end">
        Country {s.country ?? "not set"} · rescue hotspot {s.rescue.ssid}
        {s.rescue.device ? ` runs on ${s.rescue.device}` : " (opens at boot without any connection)"}
      </Text>
      <Box marginTop={1} flexDirection="column">
        <List
          items={list}
          selected={at}
          height={rows - 8}
          empty="No interface reported yet."
          render={(i) => (
            <Text wrap="truncate-end">
              <Text color={i.connected ? "green" : "gray"}>{i.connected ? "● " : "○ "}</Text>
              {fit(i.name, 10)}
              <Text dimColor>
                {fit(i.address ?? "", 17)}
                {fit(i.state, 14)}
              </Text>
              {fit(jobText(i, s), Math.max(16, columns - 50))}
            </Text>
          )}
        />
      </Box>
      <Text dimColor>
        ↑↓ select{sel?.type === "wifi" ? " · Enter set its job" : ""} · s scan · c country · Esc back
        {busy ? " · working…" : ""}
      </Text>
    </Box>
  );
}

/** One Wi-Fi interface's job: join a Wi-Fi, run a hotspot, or not used. */
function InterfaceForm({ state: s, iface: i, password, onDone }: { state: NetworkState; iface: NetworkInterface; password: string | null; onDone: () => void }) {
  const { busy, run } = useAction("/api/network");
  const [error, setError] = useState<string | null>(null);
  const nearby = [...s.networks].sort((a, b) => b.signal - a.signal).slice(0, 6);
  const jobs = [
    { value: "join", label: "Join a Wi-Fi" },
    ...(i.canHotspot === false ? [] : [{ value: "hotspot", label: "Run a hotspot" }]),
    { value: "off", label: "Not used by Outpost" },
  ];
  return (
    <Box flexDirection="column">
      {nearby.length > 0 && (
        <Text dimColor wrap="truncate-end">
          Nearby: {nearby.map((n) => `${n.ssid} (${n.signal}%${n.secure ? "" : ", open"})`).join(" · ")}
        </Text>
      )}
      <Form
        title={`${i.name}: ${jobText(i, s)}`}
        intro={(v) => [
          v.job === "off"
            ? `Outpost leaves ${i.name} alone (its own profile goes).`
            : `Kept at every boot. If it fails, or would leave the Pi without any connection, ${i.name} goes back as it was.`,
          "An SSH session over this interface may drop; the change is applied anyway.",
        ]}
        busy={busy}
        error={error}
        submitLabel="apply"
        fields={[
          { name: "job", label: "Job", kind: "choice", initial: i.job ?? "off", options: jobs },
          {
            name: "ssid",
            label: "Network name",
            initial: i.ssid ?? "",
            max: 32,
            required: true,
            when: (v) => v.job !== "off",
          },
          {
            name: "password",
            label: "Password",
            // a hotspot's password is shown as typed: a typo would lock every device out
            mask: false,
            initial: i.job === "hotspot" ? (password ?? "") : "",
            max: 64,
            placeholder: "empty: an open network",
            when: (v) => v.job !== "off",
          },
        ]}
        onCancel={onDone}
        onSubmit={async (v) => {
          const job = v.job as "join" | "hotspot" | "off";
          const pw = v.password ?? "";
          if (job !== "off" && pw && (pw.length < 8 || pw.length > 64)) return setError("A password has 8 to 63 characters (or empty: open).");
          setError(null);
          const ok = await run(
            () => networkSetInterface(i.name, job === "off" ? { job } : { job, ssid: v.ssid!.trim(), password: pw }),
            `Sent at ${clock(Date.now() / 1000)}: the Pi applies it in a few seconds.`,
          );
          if (ok) onDone();
        }}
      />
    </Box>
  );
}
