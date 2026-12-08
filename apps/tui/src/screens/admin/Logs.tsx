import { type LogBatch, type LogEntry, logsEntries, useLogsSources } from "@outpost/api-client";
import { Box, Text, useInput } from "ink";
import { useEffect, useState } from "react";
import { useEmitWhileShown, useSocketEvent } from "../../live";
import { errorText, fit } from "../../ui/format";
import { useFrame } from "../../ui/frame";
import { List, step } from "../../ui/List";

const KEEP = 2000;
const LEVELS = ["all", "warn", "error"] as const;
const RANK: Record<string, number> = { fatal: 3, error: 3, warn: 2, log: 1, verbose: 0, debug: 0 };
const COLOR: Record<string, string | undefined> = { fatal: "red", error: "red", warn: "yellow", debug: "gray", verbose: "gray" };

/** Logs: pick a source (core, a module), then its newest lines, followed live. */
export function LogsSection({ onBack }: { onBack: () => void }) {
  const { rows } = useFrame();
  const { data, error } = useLogsSources();
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const sources = data?.sources ?? [];

  useInput(
    (input, key) => {
      if (key.escape) return onBack();
      const next = step(key, input, at, sources.length);
      if (next !== null) return setAt(next);
      if (key.return && sources[at]) setOpen(sources[at]!.id);
    },
    { isActive: !open },
  );

  if (error) return <Text color="red">{errorText(error)} (Esc back)</Text>;
  if (!data) return <Text dimColor>Loading…</Text>;
  if (open) return <Follow source={open} onBack={() => setOpen(null)} />;
  return (
    <Box flexDirection="column">
      <Text bold>Logs</Text>
      {data.containerError && <Text color="yellow">{data.containerError}</Text>}
      <List
        items={sources}
        selected={at}
        height={rows - 4}
        render={(s) => (
          <Text>
            {fit(s.label, 24)}
            <Text dimColor>{s.state}</Text>
          </Text>
        )}
      />
      <Text dimColor>↑↓ select · Enter follow · Esc back</Text>
    </Box>
  );
}

function Follow({ source, onBack }: { source: string; onBack: () => void }) {
  const { rows, columns } = useFrame();
  const [lines, setLines] = useState<LogEntry[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [level, setLevel] = useState<(typeof LEVELS)[number]>("all");
  // lines up from the newest; 0 follows the end
  const [back, setBack] = useState(0);

  useEffect(() => {
    logsEntries(source, { tail: 300 })
      .then((p) => (p.available ? setLines(p.entries) : setFailed(p.error ?? "This log can't be read.")))
      .catch((err) => setFailed(errorText(err)));
  }, [source]);
  useEmitWhileShown("/logs", "follow", source, { event: "unfollow", data: source });
  useSocketEvent("/logs", "entries", (b: LogBatch) => {
    if (b.source === source) setLines((l) => [...l, ...b.entries].slice(-KEEP));
  });
  useSocketEvent("/logs", "followError", (e: { source: string; message: string }) => {
    if (e.source === source) setFailed(e.message);
  });

  const min = level === "all" ? 0 : level === "warn" ? 2 : 3;
  const shown = lines.filter((e) => (RANK[e.level] ?? 1) >= min);
  const height = Math.max(3, rows - 3);
  const end = Math.max(0, shown.length - back);
  const view = shown.slice(Math.max(0, end - height), end);

  useInput((input, key) => {
    if (key.escape) return onBack();
    if (input === "f") setLevel((l) => LEVELS[(LEVELS.indexOf(l) + 1) % LEVELS.length]!);
    const page = height - 1;
    if (key.upArrow || input === "k") setBack((b) => Math.min(Math.max(0, shown.length - height), b + 1));
    if (key.downArrow || input === "j") setBack((b) => Math.max(0, b - 1));
    if (key.pageUp) setBack((b) => Math.min(Math.max(0, shown.length - height), b + page));
    if (key.pageDown) setBack((b) => Math.max(0, b - page));
    if (input === "G") setBack(0);
  });

  return (
    <Box flexDirection="column">
      <Text>
        <Text bold>{source}</Text>
        <Text dimColor>
          {" "}
          · {back ? `${back} lines up (G: follow)` : "following"} · level: {level}
        </Text>
      </Text>
      <Box flexDirection="column" height={height}>
        {failed && <Text color="red">{failed}</Text>}
        {view.map((e, i) => (
          <Text key={i} wrap="truncate-end" color={COLOR[e.level]}>
            <Text dimColor>{e.ts ? new Date(e.ts).toTimeString().slice(0, 8) : "        "} </Text>
            {e.context ? <Text dimColor>[{e.context}] </Text> : null}
            {e.message.replace(/\s+/g, " ").slice(0, columns * 2)}
          </Text>
        ))}
      </Box>
      <Text dimColor>↑↓ PgUp PgDn scroll · G follow · f level · Esc back</Text>
    </Box>
  );
}
