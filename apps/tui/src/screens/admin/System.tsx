import { backupStart, sshSet, systemCheckUpdate, useBackupStatus, useSshState, useSystemUpdate } from "@outpost/api-client";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { useAction } from "../../ui/action";
import { Confirm } from "../../ui/Form";
import { ago, bytes, errorText } from "../../ui/format";

/**
 * Updates (check; installing is ./update.sh), the backup (make one; copy it
 * with ./manage.sh backup) and SSH on the Pi (root's host helper switches
 * it; core only asks, so it shows "switching" until the helper reports).
 */
export function SystemSection({ onBack }: { onBack: () => void }) {
  const update = useSystemUpdate({ query: { refetchInterval: (q) => (q.state.data?.checking ? 2_000 : 60_000) } });
  const backup = useBackupStatus({ query: { refetchInterval: (q) => (q.state.data?.state === "building" ? 1_000 : 15_000) } });
  const ssh = useSshState({ query: { retry: false, refetchInterval: (q) => (q.state.data?.requested != null ? 1_000 : 30_000) } });
  const { busy, run } = useAction("/api/system");
  const [askSsh, setAskSsh] = useState(false);
  const building = backup.data?.state === "building";
  const sh = ssh.data;
  const sshSwitchable = !!sh?.available && sh.server && sh.requested == null;

  useInput(
    (input, key) => {
      if (key.escape) return onBack();
      if (busy) return;
      if (input === "u") void run(() => systemCheckUpdate(), "Checked for a new release.");
      if (input === "b" && !building) void run(() => backupStart({ files: false }), "Backup started.");
      if (input === "B" && !building) void run(() => backupStart({ files: true }), "Backup with the shared files started.");
      if (input === "s" && sh && sshSwitchable) {
        if (sh.on) void run(() => sshSet({ on: false }), "SSH is switching off.");
        else setAskSsh(true);
      }
    },
    { isActive: !askSsh },
  );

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
      <Box marginTop={1} flexDirection="column">
        <Text bold>SSH</Text>
        {ssh.error ? (
          <Text color="red">{errorText(ssh.error)}</Text>
        ) : !sh ? (
          <Text dimColor>Loading…</Text>
        ) : !sh.available ? (
          <Text dimColor>Not switchable here: run ./manage.sh ssh setup on the Pi once (it asks for the sudo password).</Text>
        ) : !sh.server ? (
          <Text dimColor>The OpenSSH server is not installed: run ./manage.sh ssh on on the Pi (it needs internet once).</Text>
        ) : (
          <>
            {sh.requested != null ? (
              <Text color="cyan">Switching {sh.requested ? "on" : "off"}…</Text>
            ) : sh.on ? (
              <Text>
                <Text color="green">On</Text>: the Pi's system accounts can log in from another computer ({"ssh <account>@<this Pi>"}).
              </Text>
            ) : (
              <Text>
                <Text dimColor>Off</Text>: nobody can log in over SSH.
              </Text>
            )}
            {sh.stuck && <Text color="yellow">The SSH switch on the Pi does not answer: run ./manage.sh ssh setup on the Pi again.</Text>}
            {sh.error && sh.requested == null && <Text color="red">The last switch failed: {sh.error}</Text>}
          </>
        )}
      </Box>
      {askSsh && (
        <Confirm
          question="Turn SSH on? Anyone on the network who knows the password of one of the Pi's system accounts can then log in."
          onNo={() => setAskSsh(false)}
          onYes={() => {
            setAskSsh(false);
            void run(() => sshSet({ on: true }), "SSH is switching on.");
          }}
        />
      )}
      <Box marginTop={1}>
        <Text dimColor>
          u check for updates · b back up · B back up with the shared files{sshSwitchable ? ` · s SSH ${sh!.on ? "off" : "on"}` : ""} · Esc back
          {busy ? " · working…" : ""}
        </Text>
      </Box>
    </Box>
  );
}
