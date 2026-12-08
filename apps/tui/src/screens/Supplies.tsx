import {
  suppliesAdjust,
  suppliesCreate,
  suppliesRemove,
  type CreateItemRequestCategory,
  type SupplyItem,
  useSuppliesItems,
  useSuppliesStatus,
} from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { refresh, useRefetchOn } from "../live";
import { errorText, fit } from "../ui/format";
import { Confirm, Form } from "../ui/Form";
import { useFrame } from "../ui/frame";
import { List, step } from "../ui/List";

const CATEGORIES = ["water", "food", "medicine", "hygiene", "power", "tools", "other"] as const;
const label = (c: string) => c[0]!.toUpperCase() + c.slice(1);

type Mode = { at: "list" } | { at: "new" } | { at: "delete"; item: SupplyItem };

function expiry(i: SupplyItem): { text: string; color?: string } {
  if (!i.expires) return { text: "" };
  if (i.expired) return { text: `${i.expires} expired`, color: "red" };
  if (i.expiring) return { text: `${i.expires} (${i.daysLeft} d)`, color: "yellow" };
  return { text: i.expires };
}

/** The emergency stock: what there is, + / - as it is used or restocked, new items; admins delete. */
export function SuppliesScreen() {
  const { rows, columns, isAdmin, flash } = useFrame();
  const qc = useQueryClient();
  const items = useSuppliesItems();
  const status = useSuppliesStatus();
  useRefetchOn("/supplies", "changed", ["/api/supplies"]);
  const [at, setAt] = useState(0);
  const [mode, setMode] = useState<Mode>({ at: "list" });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const list = [...(items.data ?? [])].sort(
    (a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.name.localeCompare(b.name),
  );
  const sel = list[Math.min(at, list.length - 1)];
  const reload = () => refresh(qc, "/api/supplies");

  const adjust = async (item: SupplyItem, delta: number) => {
    setBusy(true);
    try {
      await suppliesAdjust(item.id, { delta });
    } catch (err) {
      flash(errorText(err), "crit");
    } finally {
      setBusy(false);
      reload();
    }
  };

  useInput(
    (input, key) => {
      const next = step(key, input, at, list.length);
      if (next !== null) return setAt(next);
      if (input === "a" || input === "n") {
        setFormError(null);
        return setMode({ at: "new" });
      }
      if (!sel || busy) return;
      if (input === "+" || input === "=") void adjust(sel, 1);
      if (input === "-") void adjust(sel, -1);
      if (input === "D" && isAdmin) setMode({ at: "delete", item: sel });
    },
    { isActive: mode.at === "list" },
  );

  if (items.error) return <Text color="red">Can't read the supplies: {errorText(items.error)}</Text>;
  if (!items.data) return <Text dimColor>Loading…</Text>;

  if (mode.at === "new") {
    return (
      <Form
        title="New item"
        busy={busy}
        error={formError}
        submitLabel="add"
        fields={[
          { name: "name", label: "Name", required: true, max: 100 },
          { name: "category", label: "Category", kind: "choice", options: CATEGORIES.map((c) => ({ value: c, label: label(c) })) },
          { name: "quantity", label: "Quantity", placeholder: "1", max: 12 },
          { name: "unit", label: "Unit", placeholder: "e.g. L, kg, pcs", max: 20 },
          { name: "expires", label: "Expires", placeholder: "YYYY-MM-DD, optional", max: 10 },
          { name: "location", label: "Kept at", placeholder: "optional", max: 100 },
        ]}
        onCancel={() => setMode({ at: "list" })}
        onSubmit={async (v) => {
          const quantity = Number(v.quantity!.trim().replace(",", ".") || "1");
          if (!Number.isFinite(quantity) || quantity < 0) return setFormError("Quantity must be a number, 0 or more.");
          if (v.expires && !/^\d{4}-\d{2}-\d{2}$/.test(v.expires.trim())) return setFormError("Expires: a date like 2027-03-31, or empty.");
          setBusy(true);
          setFormError(null);
          try {
            await suppliesCreate({
              name: v.name!.trim(),
              category: v.category as CreateItemRequestCategory,
              quantity,
              unit: v.unit!.trim() || undefined,
              expires: v.expires!.trim() || null,
              location: v.location!.trim() || null,
            });
            reload();
            setMode({ at: "list" });
            flash(`Added ${v.name!.trim()}.`);
          } catch (err) {
            setFormError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      />
    );
  }

  const s = status.data;
  const nameWidth = Math.max(16, columns - 60);
  return (
    <Box flexDirection="column">
      {s && (
        <Text>
          <Text dimColor>{s.items} items</Text>
          {s.expired ? <Text color="red"> · {s.expired} expired</Text> : null}
          {s.expiring ? <Text color="yellow"> · {s.expiring} expiring</Text> : null}
          {s.low ? <Text color="yellow"> · {s.low} low</Text> : null}
          <Text dimColor>
            {" · water "}
            {Math.round(s.waterLitres * 10) / 10} L
            {s.waterDays != null ? ` ≈ ${Math.floor(s.waterDays)} days for ${s.settings.people}` : ""}
          </Text>
        </Text>
      )}
      <Text dimColor>
        {"  "}
        {fit("NAME", nameWidth)} {fit("CATEGORY", 10)} {fit("QUANTITY", 12)} {fit("EXPIRES", 20)} KEPT AT
      </Text>
      <List
        items={list}
        selected={at}
        height={rows - 6}
        empty="No supplies yet. Press a to add the first item."
        render={(i) => {
          const e = expiry(i);
          return (
            <Text wrap="truncate-end">
              {fit(i.name, nameWidth)} <Text dimColor>{fit(label(i.category), 10)}</Text>{" "}
              <Text color={i.low ? "yellow" : undefined}>{fit(`${i.quantity} ${i.unit}`.trim(), 12)}</Text>{" "}
              <Text color={e.color}>{fit(e.text, 20)}</Text> <Text dimColor>{i.location ?? ""}</Text>
            </Text>
          );
        }}
      />
      {mode.at === "delete" ? (
        <Confirm
          question={`Delete ${mode.item.name} from the list?`}
          onNo={() => setMode({ at: "list" })}
          onYes={async () => {
            const item = mode.item;
            setMode({ at: "list" });
            try {
              await suppliesRemove(item.id);
              flash(`Deleted ${item.name}.`);
            } catch (err) {
              flash(errorText(err), "crit");
            }
            reload();
          }}
        />
      ) : (
        <Box marginTop={1}>
          <Text dimColor>
            ↑↓ select · + / - quantity · a add{isAdmin ? " · D delete" : ""}
            {sel?.note ? ` · ${sel.note}` : ""}
          </Text>
        </Box>
      )}
    </Box>
  );
}
