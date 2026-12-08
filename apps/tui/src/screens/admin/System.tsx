import { backupStart, systemCheckUpdate, useBackupStatus, useSystemUpdate } from "@outpost/api-client";
import { Box, Text, useInput } from "ink";
import { useAction } from "../../ui/action";
import { ago, bytes, errorText } from "../../ui/format";

/** Updates (check; installing is ./update.sh) and the backup (make one; copy it with ./manage.sh backup). */
export function SystemSection({ onBack }: { onBack: () => void }) {
  const update = useSystemUpdate({ query: { refetchInterval: (q) => (q.state.data?.checking ? 2_000 : 60_000) } });
  const backup = useBackupStatus({ query: { refetchInterval: (q) => (q.state.data?.state === "building" ? 1_000 : 15_000) } });
  const { busy, run } = useAction("/api/system");
  const building = backup.data?.state === "building";

  useInput((input, key) => {
    if (key.escape) return onBack();
    if (busy) return;
    if (input === "u") void run(() => systemCheckUpdate(), "Checked for a new release.");
    if (input === "b" && !building) void run(() => backupStart({ files: false }), "Backup started.");
    if (input === "B" && !building) void run(() => backupStart({ files: true }), "Backup with the shared files started.");
  });

  const u = update.data;
  const b = backup.data;
  return (
    <Box flexDirection="column">
      <Text bold>Updates</Text>
      {update.error ? (
        <Text color="red">{errorText(update.error)}</Text>
      ) : !u ? (
        <Text dimColor>Loading…</Text>
      ) : (
        <>
          <Text>
            Installed <Text bold>{u.installed ?? "?"}</Text>
            {u.available ? (
              <Text color={u.actionNeeded ? "yellow" : "green"}>
                {" "}
                · {u.latest} is available{u.actionNeeded ? " (it needs a step from you: read its notes)" : ""}
              </Text>
            ) : u.latest ? (
              <Text dimColor> · up to date</Text>
            ) : null}
          </Text>
          <Text dimColor>
            {!u.enabled
              ? "The update check is off (CORE_UPDATE_CHECK)."
              : u.checking
                ? "Checking…"
                : u.checkedAt
                  ? `Checked ${ago(u.checkedAt)}.`
                  : "Not checked yet (it needs internet)."}
            {u.error ? ` Last check failed: ${u.error}` : ""}
          </Text>
          {u.available && <Text>Install it on the Pi with ./update.sh (it asks before it changes anything).</Text>}
          {u.available && u.notes && (
            <Text dimColor wrap="truncate-end">
              {u.notes.split("\n").filter(Boolean).slice(0, 4).join(" · ")}
            </Text>
          )}
        </>
      )}

      <Box marginTop={1} flexDirection="column">
        <Text bold>Backup</Text>
        {backup.error ? (
          <Text color="red">{errorText(backup.error)}</Text>
        ) : !b ? (
          <Text dimColor>Loading…</Text>
        ) : (
          <>
            {b.state === "building" && <Text color="cyan">Making the backup… {b.progress != null ? `${Math.round(b.progress * 100)} %` : ""}</Text>}
            {b.state === "ready" && (
              <Text>
                <Text color="green">Ready: </Text>
                {b.fileName} · {bytes(b.size ?? 0)}
                {b.files ? " · with the shared files" : ""}
                <Text dimColor>{b.createdAt ? ` · ${ago(b.createdAt)}` : ""}</Text>
              </Text>
            )}
            {b.state === "failed" && <Text color="red">The last backup failed: {b.error}</Text>}
            {b.state === "none" && <Text dimColor>No backup made yet.</Text>}
            <Text dimColor>
              Accounts, notes, missions, ... {bytes(b.coreBytes)}; the shared files {bytes(b.filesBytes)}. Copy a backup off the Pi with
              ./manage.sh backup DEST; restore one with ./manage.sh restore FILE.
            </Text>
            {b.restorePending && <Text color="yellow">A restore is waiting for the next start of core.</Text>}
          </>
        )}
      </Box>
      <Box marginTop={1}>
        <Text dimColor>u check for updates · b back up · B back up with the shared files · Esc back{busy ? " · working…" : ""}</Text>
      </Box>
    </Box>
  );
}
