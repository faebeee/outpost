import {
  missionsCreate,
  missionsGet,
  missionsUpdate,
  type MissionStatus,
  type MissionSummary,
  useMissionsGet,
  useMissionsList,
} from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { refresh, useRefetchOn } from "../live";
import { ago, errorText, fit } from "../ui/format";
import { Form } from "../ui/Form";
import { useFrame } from "../ui/frame";
import { List, step } from "../ui/List";

const STATUS: Record<MissionStatus, string> = { planning: "cyan", ready: "blue", active: "green", done: "gray", cancelled: "gray" };
/** s moves a mission on along this path */
const NEXT: Partial<Record<MissionStatus, MissionStatus>> = { planning: "ready", ready: "active", active: "done" };

/** Missions: the list, a new one, and a mission's checklist and status. */
export function MissionsScreen() {
  const { rows, columns, flash } = useFrame();
  const qc = useQueryClient();
  const { data, error } = useMissionsList();
  useRefetchOn("/missions", "changed", ["/api/missions"]);
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const order: MissionStatus[] = ["active", "ready", "planning", "done", "cancelled"];
  const list = [...(data ?? [])].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.updatedAt - a.updatedAt);

  useInput(
    (input, key) => {
      const next = step(key, input, at, list.length);
      if (next !== null) return setAt(next);
      if (input === "n") {
        setFormError(null);
        return setCreating(true);
      }
      if (key.return && list[at]) setOpen(list[at]!.id);
    },
    { isActive: !open && !creating },
  );

  if (error) return <Text color="red">Can't read the missions: {errorText(error)}</Text>;
  if (!data) return <Text dimColor>Loading…</Text>;
  if (open) return <MissionView id={open} rows={rows} onClose={() => setOpen(null)} />;
  if (creating) {
    return (
      <Form
        title="New mission"
        busy={busy}
        error={formError}
        submitLabel="create"
        fields={[{ name: "title", label: "Title", required: true, max: 120 }]}
        onCancel={() => setCreating(false)}
        onSubmit={async (v) => {
          setBusy(true);
          try {
            const m = await missionsCreate({ title: v.title!.trim() });
            refresh(qc, "/api/missions");
            setCreating(false);
            setOpen(m.id);
            flash("Mission created. Plan the rest in the web app, or add checklist items here.");
          } catch (err) {
            setFormError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      />
    );
  }

  return (
    <Box flexDirection="column">
      <List
        items={list}
        selected={at}
        height={rows - 3}
        empty="No missions yet. Press n to start one."
        render={(m: MissionSummary) => (
          <Text wrap="truncate-end" dimColor={m.status === "done" || m.status === "cancelled"}>
            <Text color={STATUS[m.status]}>{fit(m.status.toUpperCase(), 11)}</Text>
            {fit(m.title, Math.max(10, columns - 52))}
            <Text dimColor>
              {" "}
              {fit(m.start ? m.start.replace("T", " ").slice(0, 16) : "", 17)}
              {fit(m.checks ? `${m.checked}/${m.checks} ✓` : "", 9)}
              {ago(m.updatedAt)}
            </Text>
          </Text>
        )}
      />
      <Box marginTop={1}>
        <Text dimColor>↑↓ select · Enter open · n new</Text>
      </Box>
    </Box>
  );
}

function MissionView({ id, rows, onClose }: { id: string; rows: number; onClose: () => void }) {
  const { flash } = useFrame();
  const qc = useQueryClient();
  const { data: m, error } = useMissionsGet(id);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const items = m?.checklist ?? [];
  const reload = () => refresh(qc, "/api/missions");

  // read the mission fresh before writing the checklist back, so a change made meanwhile isn't lost
  const editChecklist = async (change: (list: typeof items) => typeof items, ok?: string) => {
    setBusy(true);
    try {
      const fresh = await missionsGet(id);
      await missionsUpdate(id, { checklist: change(fresh.checklist) });
      if (ok) flash(ok);
    } catch (err) {
      flash(errorText(err), "crit");
    } finally {
      setBusy(false);
      reload();
    }
  };

  useInput(
    (input, key) => {
      if (key.escape || key.leftArrow) return onClose();
      const next = step(key, input, at, items.length);
      if (next !== null) return setAt(next);
      if (!m || busy) return;
      if ((input === " " || key.return) && items[at]) {
        const target = items[at]!.id;
        void editChecklist((list) => list.map((c) => (c.id === target ? { ...c, done: !c.done } : c)));
      }
      if (input === "a") {
        setFormError(null);
        setAdding(true);
      }
      if (input === "s" && NEXT[m.status]) {
        const to = NEXT[m.status]!;
        setBusy(true);
        missionsUpdate(id, { status: to })
          .then(() => flash(`Status: ${to}.`))
          .catch((err) => flash(errorText(err), "crit"))
          .finally(() => {
            setBusy(false);
            reload();
          });
      }
    },
    { isActive: !adding },
  );

  if (error) return <Text color="red">Can't read the mission: {errorText(error)} (Esc back)</Text>;
  if (!m) return <Text dimColor>Loading…</Text>;

  if (adding) {
    return (
      <Form
        title={`Checklist item for ${m.title}`}
        busy={busy}
        error={formError}
        submitLabel="add"
        fields={[
          { name: "text", label: "Item", required: true, max: 200 },
          {
            name: "group",
            label: "Kind",
            kind: "choice",
            options: [
              { value: "task", label: "Task" },
              { value: "gear", label: "Gear" },
              { value: "other", label: "Other" },
            ],
          },
          { name: "quantity", label: "Quantity", placeholder: "optional, e.g. 2 or 10 L", max: 40 },
        ]}
        onCancel={() => setAdding(false)}
        onSubmit={async (v) => {
          setAdding(false);
          await editChecklist(
            (list) => [
              ...list,
              { id: crypto.randomUUID(), text: v.text!.trim(), group: v.group as (typeof list)[number]["group"], quantity: v.quantity!.trim(), done: false },
            ],
            "Added.",
          );
        }}
      />
    );
  }

  const meta = [m.start && `from ${m.start.replace("T", " ")}`, m.end && `to ${m.end.replace("T", " ")}`, m.area && `area: ${m.area}`]
    .filter(Boolean)
    .join(" · ");
  return (
    <Box flexDirection="column">
      <Text>
        <Text bold>{m.title} </Text>
        <Text color={STATUS[m.status]}>{m.status.toUpperCase()}</Text>
        {m.origin ? <Text dimColor> · from another outpost</Text> : null}
      </Text>
      {meta && <Text dimColor>{meta}</Text>}
      {m.objective ? <Text>{m.objective}</Text> : <Text dimColor>No objective yet.</Text>}
      <Box marginTop={1} flexDirection="column">
        <Text bold>
          Checklist <Text dimColor>{items.length ? `${items.filter((c) => c.done).length}/${items.length}` : ""}</Text>
        </Text>
        <List
          items={items}
          selected={at}
          height={Math.max(3, rows - 9)}
          empty="Nothing on the checklist. Press a to add an item."
          render={(c) => (
            <Text wrap="truncate-end" dimColor={c.done}>
              {c.done ? "[x] " : "[ ] "}
              {c.text}
              {c.quantity ? <Text dimColor> · {c.quantity}</Text> : null}
              <Text dimColor> ({c.group})</Text>
            </Text>
          )}
        />
      </Box>
      <Box marginTop={1}>
        <Text dimColor>
          ↑↓ select · Space tick · a add item{NEXT[m.status] ? ` · s mark ${NEXT[m.status]}` : ""} · Esc back
          {busy ? " · saving…" : ""}
        </Text>
      </Box>
    </Box>
  );
}
