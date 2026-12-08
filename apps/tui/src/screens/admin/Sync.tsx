import {
  type NearbyOutpost,
  type PeerView,
  type RunState,
  syncAddPeer,
  syncCancel,
  syncCancelCode,
  syncNewCode,
  syncRemovePeer,
  syncRename,
  syncRun,
  syncSetAuto,
  useSyncNearby,
  useSyncStatus,
} from "@outpost/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { refresh, useRefetchOn } from "../../live";
import { useAction } from "../../ui/action";
import { ago, bytes, errorText, fit } from "../../ui/format";
import { Confirm, Form } from "../../ui/Form";
import { useFrame } from "../../ui/frame";
import { List, step } from "../../ui/List";

type Row = { kind: "peer"; peer: PeerView } | { kind: "nearby"; outpost: NearbyOutpost };
type Mode = { at: "list" } | { at: "rename" } | { at: "pair"; url: string } | { at: "unpair"; peer: PeerView };

/**
 * Sync with other outposts: this outpost's name, pairing (a code here, or
 * the other outpost's address and code), sync now, automatic sync, unpair.
 * What each peer gets is set in the web app (Sync, a peer's profile).
 */
export function SyncSection({ onBack }: { onBack: () => void }) {
  const { rows, columns, flash } = useFrame();
  const qc = useQueryClient();
  const status = useSyncStatus({ query: { refetchInterval: (q) => (q.state.data?.run?.state === "running" ? 2_000 : 10_000) } });
  const nearby = useSyncNearby({ query: { refetchInterval: 15_000 } });
  useRefetchOn("/sync", "run", ["/api/sync"]);
  const { busy, run } = useAction("/api/sync");
  const [at, setAt] = useState(0);
  const [mode, setMode] = useState<Mode>({ at: "list" });
  const [formError, setFormError] = useState<string | null>(null);
  const back = () => {
    setFormError(null);
    setMode({ at: "list" });
  };

  const s = status.data;
  const rowsList: Row[] = [
    ...(s?.peers ?? []).map((peer) => ({ kind: "peer" as const, peer })),
    ...(nearby.data?.outposts ?? []).filter((o) => !o.paired).map((outpost) => ({ kind: "nearby" as const, outpost })),
  ];
  const sel = rowsList[Math.min(at, rowsList.length - 1)];
  const running = s?.run?.state === "running";

  useInput(
    (input, key) => {
      if (key.escape) return onBack();
      const next = step(key, input, at, rowsList.length);
      if (next !== null) return setAt(next);
      if (busy) return;
      if (input === "R") return setMode({ at: "rename" });
      if (input === "c") return void run(() => syncNewCode(), "New pairing code: type it on the other outpost.");
      if (input === "C" && s?.pairCode) return void run(() => syncCancelCode(), "Pairing code withdrawn.");
      if (input === "a") return setMode({ at: "pair", url: "" });
      if (input === "x" && running) return void run(() => syncCancel(), "Sync cancelled.");
      if (!sel) return;
      if (sel.kind === "nearby" && (key.return || input === "p")) return setMode({ at: "pair", url: sel.outpost.url });
      if (sel.kind !== "peer") return;
      const p = sel.peer;
      if (input === "s" && !running) void run(() => syncRun(p.id, {}), `Syncing with ${p.name}…`);
      if (input === "t") void run(() => syncSetAuto(p.id, { auto: !p.auto }), p.auto ? "Automatic sync off." : "Automatic sync on.");
      if (input === "D") setMode({ at: "unpair", peer: p });
    },
    { isActive: mode.at === "list" },
  );

  if (status.error) return <Text color="red">Can't read sync: {errorText(status.error)} (Esc back)</Text>;
  if (!s) return <Text dimColor>Loading…</Text>;

  if (mode.at === "rename") {
    return (
      <Form
        title="This outpost's name (as other outposts see it)"
        busy={busy}
        fields={[{ name: "name", label: "Name", initial: s.instance.name, required: true, max: 60 }]}
        onCancel={back}
        onSubmit={async (v) => {
          if (await run(() => syncRename({ name: v.name!.trim() }), "Name saved.")) back();
        }}
      />
    );
  }
  if (mode.at === "pair") {
    return (
      <Form
        title="Pair with another outpost"
        intro={["On the other outpost: Sync, NEW CODE (or c in its TUI). Type its address and that code here.", "Core fetches its certificate with the code as proof, then talks HTTPS only."]}
        busy={busy}
        error={formError}
        submitLabel="pair"
        fields={[
          {
            name: "url",
            label: "Address",
            initial: mode.url.replace(/^https?:\/\//, ""),
            required: true,
            max: 200,
            placeholder: "IP or name, with the port: e.g. 10.42.0.1:8080",
          },
          { name: "code", label: "Code", required: true, max: 20, placeholder: "8 characters, e.g. K7Q2-9MXD" },
        ]}
        onCancel={back}
        onSubmit={async (v) => {
          // like the web app: the address without a scheme (core pairs over its own route and pins the
          // certificate it proved), the code without its dash
          const url = v.url!.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
          const code = v.code!.replace(/[\s-]/g, "").toUpperCase();
          if (code.length !== 8) return setFormError("The code has 8 characters.");
          setFormError(null);
          try {
            // not through run(): a failure belongs next to the form
            const peer = await syncAddPeer({ url, code });
            refresh(qc, "/api/sync");
            back();
            flash(`Paired with ${peer.name}. Choose what to share in the web app (Sync).`);
          } catch (err) {
            setFormError(errorText(err));
          }
        }}
      />
    );
  }

  return (
    <Box flexDirection="column">
      <Text>
        <Text bold>{s.instance.name}</Text>
        <Text dimColor> · this outpost · R rename</Text>
      </Text>
      {s.pairCode ? (
        <Text>
          Pairing code <Text bold color="cyan">{s.pairCode.code}</Text>
          <Text dimColor> · valid until {new Date(s.pairCode.expiresAt * 1000).toLocaleTimeString()} · C withdraw</Text>
        </Text>
      ) : (
        <Text dimColor>No pairing code open · c new code (for the other outpost to pair with this one)</Text>
      )}
      {s.run && <RunLine run={s.run} />}

      <Box marginTop={1} flexDirection="column">
        <Text bold>Outposts</Text>
        <List
          items={rowsList}
          selected={at}
          height={rows - 10}
          empty={nearby.data?.discovery === "off" ? "None paired; discovery is off. Press a to pair by address." : "None paired or nearby. Press a to pair by address."}
          render={(r) =>
            r.kind === "peer" ? (
              <Text wrap="truncate-end">
                <Text color={r.peer.nearby ? "green" : "gray"}>{r.peer.nearby ? "● " : "○ "}</Text>
                {fit(r.peer.name, 22)}
                <Text color={r.peer.lastSync && !r.peer.lastSync.ok ? "red" : undefined} dimColor={!r.peer.lastSync || r.peer.lastSync.ok}>
                  {fit(r.peer.lastSync ? `${ago(r.peer.lastSync.at)}: ${r.peer.lastSync.error ?? r.peer.lastSync.summary}` : "never synced", Math.max(20, columns - 46))}
                </Text>
                <Text dimColor> {r.peer.auto ? "auto" : "manual"}</Text>
              </Text>
            ) : (
              <Text wrap="truncate-end" color="cyan">
                {"+ "}
                {fit(r.outpost.name, 22)}
                <Text dimColor>
                  nearby, not paired · {r.outpost.url}
                  {r.outpost.sameVersion ? "" : ` · version ${r.outpost.version ?? "?"}`}
                </Text>
              </Text>
            )
          }
        />
      </Box>
      {mode.at === "unpair" ? (
        <Confirm
          question={`Unpair ${mode.peer.name}? What was synced stays; nothing more is exchanged.`}
          onNo={back}
          onYes={() => {
            const p = mode.peer;
            back();
            void run(() => syncRemovePeer(p.id), `Unpaired ${p.name}.`);
          }}
        />
      ) : (
        <Text dimColor wrap="truncate-end">
          ↑↓ select
          {sel?.kind === "peer" ? ` · s sync now · t ${sel.peer.auto ? "manual" : "automatic"} · D unpair` : sel?.kind === "nearby" ? " · Enter pair" : ""} · a pair by address
          {running ? " · x cancel the sync" : ""} · Esc back
        </Text>
      )}
    </Box>
  );
}

function RunLine({ run }: { run: RunState }) {
  const who = run.peer?.name ?? run.kind;
  if (run.state === "running") {
    const progress = run.total ? ` ${bytes(run.bytes ?? 0)} of ${bytes(run.total)}` : "";
    return (
      <Text color="cyan" wrap="truncate-end">
        Syncing with {who}: {run.stage}
        {run.dataset ? ` · ${run.dataset}` : ""}
        {run.item ? ` · ${run.item}` : ""}
        {progress}
      </Text>
    );
  }
  const color = run.state === "done" ? "green" : run.state === "failed" ? "red" : "yellow";
  return (
    <Text color={color} wrap="truncate-end">
      Last sync with {who} {run.state}
      {run.finishedAt ? ` ${ago(run.finishedAt)}` : ""}
      {run.error ? `: ${run.error}` : run.results.length ? `: ${run.results.map((r) => `${r.dataset} ${r.summary}`).join(", ")}` : ""}
    </Text>
  );
}
