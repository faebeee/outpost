import { boardCreate, boardRemove, boardUpdate, type BoardPost, type CreatePostRequestKind, useBoardPosts } from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { refresh, useRefetchOn } from "../live";
import { ago, errorText, fit } from "../ui/format";
import { Confirm, Form } from "../ui/Form";
import { useFrame } from "../ui/frame";
import { List, step } from "../ui/List";

const KINDS = [
  { value: "notice", label: "Notice", color: "cyan" },
  { value: "need", label: "Need", color: "yellow" },
  { value: "offer", label: "Offer", color: "green" },
  { value: "checkin", label: "Check-in", color: "magenta" },
] as const;
const kindOf = (k: string) => KINDS.find((x) => x.value === k) ?? KINDS[0];

type Mode = { at: "list" } | { at: "new" } | { at: "delete"; post: BoardPost };

/** The notice board: read posts, write one, mark a need or offer done, pin (admins), delete your own. */
export function BoardScreen() {
  const { rows, columns, isAdmin, flash } = useFrame();
  const qc = useQueryClient();
  const { data, error } = useBoardPosts({ includeDone: true });
  useRefetchOn("/board", "changed", ["/api/board"]);
  const [at, setAt] = useState(0);
  const [mode, setMode] = useState<Mode>({ at: "list" });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const posts = [...(data ?? [])].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || Number(a.done) - Number(b.done) || b.createdAt - a.createdAt,
  );
  const sel = posts[Math.min(at, posts.length - 1)];

  const run = async (what: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await what();
      flash(ok);
    } catch (err) {
      flash(errorText(err), "crit");
    } finally {
      setBusy(false);
      refresh(qc, "/api/board");
    }
  };

  useInput(
    (input, key) => {
      const next = step(key, input, at, posts.length);
      if (next !== null) return setAt(next);
      if (input === "n") {
        setFormError(null);
        return setMode({ at: "new" });
      }
      if (!sel || busy) return;
      if (input === "d" && sel.canEdit)
        void run(() => boardUpdate(sel.id, { done: !sel.done }), sel.done ? "Open again." : "Marked done.");
      if (input === "p" && isAdmin) void run(() => boardUpdate(sel.id, { pinned: !sel.pinned }), sel.pinned ? "Unpinned." : "Pinned.");
      if (input === "D" && sel.canEdit) setMode({ at: "delete", post: sel });
    },
    { isActive: mode.at === "list" },
  );

  if (error) return <Text color="red">Can't read the board: {errorText(error)}</Text>;
  if (!data) return <Text dimColor>Loading…</Text>;

  if (mode.at === "new") {
    return (
      <Form
        title="New post"
        busy={busy}
        error={formError}
        submitLabel="post"
        fields={[
          { name: "kind", label: "Kind", kind: "choice", options: KINDS.map(({ value, label }) => ({ value, label })) },
          { name: "title", label: "Title", required: true, max: 120 },
          { name: "body", label: "Text", max: 4000, placeholder: "optional" },
        ]}
        onCancel={() => setMode({ at: "list" })}
        onSubmit={async (v) => {
          setBusy(true);
          setFormError(null);
          try {
            await boardCreate({ kind: v.kind as CreatePostRequestKind, title: v.title!.trim(), body: v.body!.trim() || undefined });
            refresh(qc, "/api/board");
            setAt(0);
            setMode({ at: "list" });
            flash("Posted.");
          } catch (err) {
            setFormError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      />
    );
  }

  const bodyLines = sel?.body ? sel.body.split("\n") : [];
  const listHeight = Math.max(3, Math.floor((rows - 4) / 2));
  const bodyHeight = Math.max(2, rows - listHeight - 6);
  return (
    <Box flexDirection="column">
      <List
        items={posts}
        selected={at}
        height={listHeight}
        empty="No posts yet. Press n to write one."
        render={(p) => {
          const k = kindOf(p.kind);
          return (
            <Text wrap="truncate-end" dimColor={p.done}>
              <Text color={p.done ? undefined : k.color}>{fit(k.label.toUpperCase(), 9)}</Text>
              {p.pinned ? "★ " : p.done ? "✓ " : "  "}
              {fit(p.title, Math.max(10, columns - 40))}
              <Text dimColor>
                {" "}
                {fit(`${p.author ?? p.createdBy ?? ""} · ${ago(p.createdAt)}`, 26)}
              </Text>
            </Text>
          );
        }}
      />
      {sel && (
        <Box flexDirection="column" marginTop={1} borderStyle="single" borderColor="gray" paddingX={1}>
          <Text bold>
            {sel.title}
            {sel.origin ? <Text dimColor> · from another outpost</Text> : null}
          </Text>
          {bodyLines.length ? (
            bodyLines.slice(0, bodyHeight).map((l, i) => <Text key={i}>{l || " "}</Text>)
          ) : (
            <Text dimColor>No text.</Text>
          )}
          {bodyLines.length > bodyHeight && <Text dimColor>… {bodyLines.length - bodyHeight} more lines (read it in the web app)</Text>}
        </Box>
      )}
      {mode.at === "delete" ? (
        <Confirm
          question={`Delete "${mode.post.title}"?`}
          onNo={() => setMode({ at: "list" })}
          onYes={() => {
            const p = mode.post;
            setMode({ at: "list" });
            void run(() => boardRemove(p.id), "Deleted.");
          }}
        />
      ) : (
        <Text dimColor>
          ↑↓ select · n new
          {sel?.canEdit ? ` · d ${sel.done ? "open again" : "done"} · D delete` : ""}
          {isAdmin ? ` · p ${sel?.pinned ? "unpin" : "pin"}` : ""}
        </Text>
      )}
    </Box>
  );
}
