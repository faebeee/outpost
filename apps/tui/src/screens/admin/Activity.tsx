import { type ActivityEntryView, usersActivityLog } from "@outpost/api-client";
import { Box, Text, useInput } from "ink";
import { useCallback, useEffect, useState } from "react";
import { clock, errorText, fit } from "../../ui/format";
import { useFrame } from "../../ui/frame";
import { List, step } from "../../ui/List";

/** The activity log: who logged in, changed an account, deleted shared data, ... newest first. */
export function ActivitySection({ onBack }: { onBack: () => void }) {
  const { rows, columns } = useFrame();
  const [entries, setEntries] = useState<ActivityEntryView[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0);

  const load = useCallback(async (before?: number) => {
    setLoading(true);
    try {
      const page = await usersActivityLog({ limit: 100, ...(before ? { before } : {}) });
      setEntries((e) => (before ? [...e, ...page.entries] : page.entries));
      setMore(page.more);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  useInput((input, key) => {
    if (key.escape) return onBack();
    const next = step(key, input, at, entries.length);
    if (next !== null) {
      setAt(next);
      // near the end: the next page
      if (more && !loading && next >= entries.length - 3) void load(entries.at(-1)?.seq);
      return;
    }
    if (input === "r") {
      setAt(0);
      void load();
    }
  });

  return (
    <Box flexDirection="column">
      <Text bold>Activity</Text>
      {error && <Text color="red">{error}</Text>}
      <List
        items={entries}
        selected={at}
        height={rows - 4}
        empty={loading ? "Loading…" : "Nothing logged yet."}
        render={(e) => (
          <Text wrap="truncate-end">
            <Text dimColor>{fit(clock(e.at / 1000), 17)} </Text>
            {fit(e.actor?.name ?? "—", 14)}{" "}
            <Text color={/failed|delete|remove|block/.test(e.action) ? "yellow" : undefined}>{fit(e.action, 22)}</Text>
            {fit(`${e.target}${e.count > 1 ? ` (×${e.count})` : ""}`, Math.max(10, columns - 74))}
            <Text dimColor> {e.ip ?? ""}</Text>
          </Text>
        )}
      />
      <Text dimColor>↑↓ scroll (older pages load by themselves) · r newest · Esc back</Text>
    </Box>
  );
}
