import { type AttentionItem, type DashboardCheck, type DashboardLogEntry, useDashboardGet, useSystemVitals } from "@outpost/api-client";
import { Box, Text } from "ink";
import { useRefetchOn } from "../live";
import { ago, bytes, duration, errorText, fit, TONE } from "../ui/format";
import { useFrame } from "../ui/frame";

const s = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The sentence for an item of core's digest (as on the web app's Home). */
function attentionText(a: AttentionItem): string {
  switch (a.kind) {
    case "system.power":
      return "Under-voltage: the power supply is too weak";
    case "system.disk":
      return `System disk ${a.value} % full`;
    case "system.temp":
      return `CPU at ${a.value} °C`;
    case "system.memory":
      return `Memory ${a.value} % in use`;
    case "network.hotspotOpen":
      return "The hotspot is open: anyone nearby can join it. Set its password (Admin > Network)";
    case "supplies.expired":
      return `${s(a.value, "supply has", "supplies have")} expired`;
    case "supplies.expiring":
      return `${s(a.value, "supply expires", "supplies expire")} soon`;
    case "supplies.low":
      return `${s(a.value, "supply is", "supplies are")} low`;
    case "supplies.water":
      return `Water for ${Math.round(a.value * 10) / 10} days`;
    case "mission.active":
      return `Mission under way: ${a.name ?? ""}`;
    case "mission.soon":
      return `${a.name ?? ""} starts ${a.at ? a.at.replace("T", " ").slice(0, 16) : "soon"}`;
    case "board.needs":
      return `${s(a.value, "open need", "open needs")} on the board`;
    default:
      return a.kind;
  }
}

function checkText(c: DashboardCheck): string {
  switch (c.id) {
    case "modules":
      return `${c.value ?? "?"}/${c.of ?? "?"} running`;
    case "internet":
      return c.state ?? "?";
    case "power":
      return c.value != null ? `${c.value.toFixed(2)} V` : "–";
    case "temperature":
      return c.value != null ? `${Math.round(c.value)} °C` : "–";
    default:
      return c.value != null ? `${Math.round(c.value)} %` : "–";
  }
}

const LOG_VERB: Record<string, string> = {
  "board.posted": "Posted",
  "board.updated": "Post changed",
  "board.done": "Done",
  "board.reopened": "Open again",
  "board.deleted": "Post deleted",
  "mission.created": "New mission",
  "mission.status": "Mission",
  "mission.updated": "Mission changed",
  "mission.deleted": "Mission deleted",
  "note.created": "New note",
  "note.updated": "Note changed",
  "note.deleted": "Note deleted",
  "supply.added": "Supply added",
  "supply.updated": "Supply changed",
  "supply.used": "Used",
  "supply.restocked": "Restocked",
  "supply.deleted": "Supply deleted",
  "place.added": "New place",
  "place.updated": "Place changed",
  "place.deleted": "Place deleted",
  "sync.received": "Received from",
  power: "Power",
};

/** "Supply added: Drinking water (24 L)"; the activity log's entries: "auth.login-failed: admin". */
function logText(e: DashboardLogEntry): string {
  const count = e.count > 1 ? ` (×${e.count})` : "";
  if (e.kind === "activity") return `${e.detail ?? "activity"}: ${e.title}${count}`;
  const detail = e.detail && e.kind !== "mission.status" ? ` (${e.detail})` : e.detail ? ` → ${e.detail}` : "";
  return `${LOG_VERB[e.kind] ?? e.kind}: ${e.title}${detail}${count}`;
}

/** Home: what needs a look, the system's checks and vitals, and what happened lately. */
export function HomeScreen() {
  const { rows, columns } = useFrame();
  const dash = useDashboardGet({ query: { refetchInterval: 30_000 } });
  const vitals = useSystemVitals({ query: { refetchInterval: 5_000 } });
  useRefetchOn("/board", "changed", ["/api/dashboard"]);
  useRefetchOn("/supplies", "changed", ["/api/dashboard"]);
  useRefetchOn("/missions", "changed", ["/api/dashboard"]);

  if (dash.error) return <Text color="red">Can't read the dashboard: {errorText(dash.error)}</Text>;
  const d = dash.data;
  if (!d) return <Text dimColor>Loading…</Text>;
  const v = vitals.data;
  const sys = d.system;

  const logRows = Math.max(3, rows - 6 - Math.max(1, d.attention.length) - (sys ? 2 : 0));
  return (
    <Box flexDirection="column">
      <Text bold>{d.name}</Text>

      <Box marginTop={1} flexDirection="column">
        <Text bold>Needs a look</Text>
        {d.attention.length ? (
          d.attention.map((a) => (
            <Text key={a.id} color={TONE[a.tone]}>
              {a.tone === "crit" ? "■ " : a.tone === "cau" ? "▲ " : "• "}
              {attentionText(a)}
            </Text>
          ))
        ) : (
          <Text color="green">All clear: nothing needs a look right now.</Text>
        )}
      </Box>

      {sys && (
        <Box marginTop={1} flexDirection="column">
          <Text>
            <Text bold>System </Text>
            <Text color={TONE[sys.level]}>{sys.level === "ok" ? "OK" : sys.level === "cau" ? "CHECK" : "PROBLEM"}</Text>
            {sys.uptimeSec != null && <Text dimColor> · up {duration(sys.uptimeSec)}</Text>}
            {v?.disk && <Text dimColor> · disk {bytes(v.disk.used)} of {bytes(v.disk.total)}</Text>}
            {v?.cpuUsage != null && <Text dimColor> · CPU {Math.round(v.cpuUsage)} %</Text>}
          </Text>
          <Text>
            {sys.checks.map((c, i) => (
              <Text key={c.id}>
                {i ? "  " : ""}
                <Text dimColor>{c.id} </Text>
                <Text color={TONE[c.tone]}>{checkText(c)}</Text>
              </Text>
            ))}
          </Text>
        </Box>
      )}

      <Box marginTop={1} flexDirection="column">
        <Text bold>Log</Text>
        {d.log.length ? (
          d.log.slice(0, logRows).map((e) => (
            <Text key={e.id} wrap="truncate-end">
              <Text dimColor>{fit(ago(e.at), 12)}</Text>
              <Text color={e.tone === "crit" ? "red" : e.tone === "cau" ? "yellow" : undefined}>
                {fit(logText(e), Math.max(20, columns - 36))}
              </Text>
              <Text dimColor> {e.by ?? ""}</Text>
            </Text>
          ))
        ) : (
          <Text dimColor>Nothing yet.</Text>
        )}
      </Box>
    </Box>
  );
}
