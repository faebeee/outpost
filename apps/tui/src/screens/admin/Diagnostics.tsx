import { type DiagCheck, useDiagnosticsRun } from "@outpost/api-client";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { errorText, fit } from "../../ui/format";
import { useFrame } from "../../ui/frame";
import { List, step } from "../../ui/List";

const MARK: Record<DiagCheck["status"], { sign: string; color: string }> = {
  fail: { sign: "✗", color: "red" },
  warn: { sign: "!", color: "yellow" },
  info: { sign: "i", color: "cyan" },
  ok: { sign: "✓", color: "green" },
};
const ORDER: DiagCheck["status"][] = ["fail", "warn", "info", "ok"];

/** What works and what doesn't: every check, the worst first; Enter shows its details and the fix. */
export function DiagnosticsSection({ onBack }: { onBack: () => void }) {
  const { rows, columns } = useFrame();
  const { data, error, refetch, isFetching } = useDiagnosticsRun({ query: { staleTime: 0 } });
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const checks = [...(data?.checks ?? [])].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  const sel = checks[Math.min(at, checks.length - 1)];

  useInput((input, key) => {
    if (key.escape) return open ? setOpen(false) : onBack();
    const next = step(key, input, at, checks.length);
    if (next !== null) return setAt(next);
    if (key.return) setOpen((o) => !o);
    if (input === "r") void refetch();
  });

  if (error) return <Text color="red">{errorText(error)} (Esc back)</Text>;
  if (!data) return <Text dimColor>Running the checks…</Text>;
  const c = data.counts;
  const detailRows = open && sel ? Math.min(10, sel.details.length + (sel.fix ? 2 : 1)) : 0;
  return (
    <Box flexDirection="column">
      <Text>
        <Text bold>Diagnostics </Text>
        <Text color="red">{c.fail} failed</Text> · <Text color="yellow">{c.warn} warnings</Text> · <Text color="green">{c.ok} ok</Text>
        <Text dimColor>
          {" "}
          · {data.hostname ?? ""} {data.version ?? ""} · {isFetching ? "checking…" : `${data.durationMs} ms`}
        </Text>
      </Text>
      <List
        items={checks}
        selected={at}
        height={rows - 5 - detailRows}
        render={(d) => (
          <Text wrap="truncate-end">
            <Text color={MARK[d.status].color}>{MARK[d.status].sign} </Text>
            {fit(d.title, 30)}
            <Text dimColor>{fit(d.summary, Math.max(10, columns - 38))}</Text>
          </Text>
        )}
      />
      {open && sel && (
        <Box flexDirection="column" borderStyle="single" borderColor="gray" paddingX={1}>
          {sel.details.slice(0, 8).map((l, i) => (
            <Text key={i} wrap="truncate-end">
              {l}
            </Text>
          ))}
          {sel.fix && <Text color="cyan">Fix: {sel.fix}</Text>}
        </Box>
      )}
      <Text dimColor>↑↓ select · Enter details · r check again · Esc back</Text>
    </Box>
  );
}
