import { modulesControl, type ModuleStatus, useModulesList } from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { refresh } from "../live";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { errorText, fit } from "../ui/format";
import { useFrame } from "../ui/frame";
import { List, step } from "../ui/List";

function stateOf(m: ModuleStatus): { text: string; color: string } {
  if (!m.installed) return { text: "not installed", color: "gray" };
  if (m.busy) return { text: m.busy === "start" ? "starting" : "stopping", color: "cyan" };
  if (m.switchable) return m.enabled ? { text: "on", color: "green" } : { text: "turned off", color: "gray" };
  if (m.error) return { text: m.state || "error", color: "red" };
  return { text: m.state || "?", color: m.state === "running" ? "green" : "yellow" };
}

/** Modules (Maps, Library, ...) and features (Board, Chat, ...): their state; admins start and stop them (or switch a feature on and off). */
export function ModulesScreen() {
  const { rows, columns, isAdmin, flash } = useFrame();
  const qc = useQueryClient();
  const { data, error } = useModulesList({ query: { refetchInterval: 5_000 } });
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const list = (data?.modules ?? []).filter((m) => m.installed && (m.optional || m.switchable));
  const sel = list[Math.min(at, list.length - 1)];

  const control = async (m: ModuleStatus, action: "start" | "stop") => {
    setBusy(true);
    try {
      await modulesControl(m.id, action);
      flash(`${m.label}: ${m.switchable ? (action === "start" ? "turned on" : "turned off") : action === "start" ? "starting" : "stopping"}`);
    } catch (err) {
      flash(`${m.label}: ${errorText(err)}`, "crit");
    } finally {
      setBusy(false);
      refresh(qc, "/api/modules");
    }
  };

  useInput((input, key) => {
    const next = step(key, input, at, list.length);
    if (next !== null) return setAt(next);
    if (!sel || busy || !isAdmin || !(sel.controllable || sel.switchable)) return;
    if (input === "s") void control(sel, "start");
    if (input === "x") void control(sel, "stop");
  });

  if (error) return <Text color="red">Can't read the modules: {errorText(error)}</Text>;
  if (!data) return <Text dimColor>Loading…</Text>;
  const nameWidth = Math.min(22, Math.max(...list.map((m) => m.label.length), 6) + 2);
  return (
    <Box flexDirection="column">
      <List
        items={list}
        selected={at}
        height={rows - 5}
        empty="No optional modules or features installed."
        render={(m) => {
          const st = stateOf(m);
          return (
            <Text wrap="truncate-end">
              {fit(m.label, nameWidth)}
              <Text color={st.color}>{fit(st.text, 16)}</Text>
              <Text dimColor>{fit(m.description, Math.max(10, columns - nameWidth - 22))}</Text>
            </Text>
          );
        }}
      />
      {sel?.error && <Text color="red">{sel.error}</Text>}
      {sel && sel.missing.length > 0 && <Text color="yellow">Not configured: {sel.missing.join(", ")}</Text>}
      <Box marginTop={1}>
        <Text dimColor>
          ↑↓ select
          {isAdmin ? (sel?.switchable ? " · s turn on · x turn off" : sel?.controllable ? " · s start · x stop" : "") : " · only an admin starts and stops modules"}
          {busy ? " · working…" : ""}
        </Text>
      </Box>
    </Box>
  );
}
