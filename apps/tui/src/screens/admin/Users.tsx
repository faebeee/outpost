import {
  type Account,
  type CreateUserRequestRole,
  usersCreate,
  usersEndLogin,
  usersEndLogins,
  useUsersList,
  useUsersLogins,
  usersRemove,
  usersUpdate,
} from "@outpost/api-client";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { useAction } from "../../ui/action";
import { ago, errorText, fit } from "../../ui/format";
import { Confirm, Form } from "../../ui/Form";
import { useFrame } from "../../ui/frame";
import { List, step } from "../../ui/List";

type Mode =
  | { at: "list" }
  | { at: "new" }
  | { at: "password"; user: Account }
  | { at: "role"; user: Account }
  | { at: "delete"; user: Account }
  | { at: "logins"; user: Account };

const ROLES = [
  { value: "user", label: "User" },
  { value: "admin", label: "Admin" },
];

/** The accounts: new, role, password, logins, delete (core keeps at least one admin). */
export function UsersSection({ onBack }: { onBack: () => void }) {
  const { rows, username } = useFrame();
  const { data, error } = useUsersList();
  const { busy, run } = useAction("/api/users");
  const [at, setAt] = useState(0);
  const [mode, setMode] = useState<Mode>({ at: "list" });
  const [formError, setFormError] = useState<string | null>(null);
  const users = [...(data ?? [])].sort((a, b) => a.username.localeCompare(b.username));
  const sel = users[Math.min(at, users.length - 1)];
  const back = () => {
    setFormError(null);
    setMode({ at: "list" });
  };

  useInput(
    (input, key) => {
      if (key.escape) return onBack();
      const next = step(key, input, at, users.length);
      if (next !== null) return setAt(next);
      if (input === "n") return setMode({ at: "new" });
      if (!sel || busy) return;
      if (input === "p") setMode({ at: "password", user: sel });
      if (input === "r") setMode({ at: "role", user: sel });
      if (input === "l" || key.return) setMode({ at: "logins", user: sel });
      if (input === "D") setMode({ at: "delete", user: sel });
    },
    { isActive: mode.at === "list" },
  );

  if (error) return <Text color="red">Can't read the accounts: {errorText(error)}</Text>;
  if (!data) return <Text dimColor>Loading…</Text>;

  if (mode.at === "new" || mode.at === "password") {
    const isNew = mode.at === "new";
    return (
      <Form
        title={isNew ? "New account" : `New password for ${mode.user.username}`}
        busy={busy}
        error={formError}
        submitLabel={isNew ? "create" : "set"}
        fields={[
          ...(isNew ? [{ name: "username", label: "Name", required: true, max: 32, placeholder: "letters, digits, . _ -" }] : []),
          { name: "password", label: "Password", required: true, max: 200, mask: true, placeholder: "at least 8 characters" },
          { name: "again", label: "Again", required: true, max: 200, mask: true },
          ...(isNew ? [{ name: "role", label: "Role", kind: "choice" as const, options: ROLES }] : []),
        ]}
        onCancel={back}
        onSubmit={async (v) => {
          if (v.password !== v.again) return setFormError("The two passwords differ.");
          if (v.password!.length < 8) return setFormError("The password needs at least 8 characters.");
          setFormError(null);
          const ok = await run(
            () =>
              isNew
                ? usersCreate({ username: v.username!.trim(), password: v.password!, role: v.role as CreateUserRequestRole })
                : usersUpdate(mode.user.id, { password: v.password! }),
            isNew ? `Account ${v.username!.trim()} created.` : `New password set; ${mode.user.username} is logged out everywhere.`,
          );
          if (ok) back();
        }}
      />
    );
  }
  if (mode.at === "logins") return <Logins user={mode.user} onBack={back} />;

  return (
    <Box flexDirection="column">
      <Text bold>Accounts</Text>
      <List
        items={users}
        selected={at}
        height={rows - 5}
        render={(u) => (
          <Text wrap="truncate-end">
            {fit(u.username, 24)}
            <Text color={u.role === "admin" ? "yellow" : undefined}>{fit(u.role, 7)}</Text>
            <Text dimColor>
              {u.createdAt ? `since ${new Date(u.createdAt * 1000).toISOString().slice(0, 10)}` : ""}
              {u.username === username ? " · you" : ""}
            </Text>
          </Text>
        )}
      />
      {mode.at === "role" ? (
        <Confirm
          question={`Make ${mode.user.username} ${mode.user.role === "admin" ? "a user (no admin rights)" : "an admin"}?`}
          onNo={back}
          onYes={() => {
            const u = mode.user;
            back();
            void run(() => usersUpdate(u.id, { role: u.role === "admin" ? "user" : "admin" }), `${u.username} is now ${u.role === "admin" ? "a user" : "an admin"}.`);
          }}
        />
      ) : mode.at === "delete" ? (
        <Confirm
          question={`Delete the account ${mode.user.username}? What it wrote stays.`}
          onNo={back}
          onYes={() => {
            const u = mode.user;
            back();
            void run(() => usersRemove(u.id), `Account ${u.username} deleted.`);
          }}
        />
      ) : (
        <Text dimColor>↑↓ select · n new · p password · r role · Enter logins · D delete · Esc back{busy ? " · working…" : ""}</Text>
      )}
    </Box>
  );
}

function Logins({ user, onBack }: { user: Account; onBack: () => void }) {
  const { rows } = useFrame();
  const { data, error } = useUsersLogins(user.id);
  const { busy, run } = useAction("/api/users");
  const [at, setAt] = useState(0);
  const [confirmAll, setConfirmAll] = useState(false);
  const list = data ?? [];
  const sel = list[Math.min(at, list.length - 1)];

  useInput(
    (input, key) => {
      if (key.escape) return onBack();
      const next = step(key, input, at, list.length);
      if (next !== null) return setAt(next);
      if (busy) return;
      if (input === "x" && sel) void run(() => usersEndLogin(user.id, sel.ref), `Logged out ${sel.device}.`);
      if (input === "X" && list.length) setConfirmAll(true);
    },
    { isActive: !confirmAll },
  );

  return (
    <Box flexDirection="column">
      <Text bold>Logins of {user.username}</Text>
      {error ? (
        <Text color="red">{errorText(error)}</Text>
      ) : (
        <List
          items={list}
          selected={at}
          height={rows - 5}
          empty="Not logged in anywhere."
          render={(s) => (
            <Text wrap="truncate-end">
              {fit(s.device || "unknown device", 30)}
              <Text dimColor>{fit(s.ip ?? "", 18)}</Text>
              <Text dimColor>{s.lastSeen ? `last used ${ago(s.lastSeen)}` : ""}</Text>
              {s.current ? <Text color="cyan"> · this session</Text> : null}
            </Text>
          )}
        />
      )}
      {confirmAll ? (
        <Confirm
          question={`Log ${user.username} out on every device${list.some((s) => s.current) ? " (this TUI too)" : ""}?`}
          onNo={() => setConfirmAll(false)}
          onYes={() => {
            setConfirmAll(false);
            void run(() => usersEndLogins(user.id), `${user.username} is logged out everywhere.`);
          }}
        />
      ) : (
        <Text dimColor>↑↓ select · x log this one out · X log out everywhere · Esc back</Text>
      )}
    </Box>
  );
}
