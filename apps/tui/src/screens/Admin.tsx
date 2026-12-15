import { type ModuleStatus, useModulesList } from "@outpost/api-client";
import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { useFrame, useTyping } from "../ui/frame";
import { ActivitySection } from "./admin/Activity";
import { DiagnosticsSection } from "./admin/Diagnostics";
import { LogsSection } from "./admin/Logs";
import { NetworkSection } from "./admin/Network";
import { SyncSection } from "./admin/Sync";
import { SystemSection } from "./admin/System";
import { UsersSection } from "./admin/Users";

/** The admin's sections; `module` ones only while that module is installed. */
const SECTIONS = [
  { id: "users", label: "Users", hint: "accounts, roles, passwords, logins", Section: UsersSection },
  { id: "activity", label: "Activity", hint: "who logged in, changed or deleted what", Section: ActivitySection },
  { id: "network", label: "Network", hint: "interfaces: join a Wi-Fi or run a hotspot", module: "network", Section: NetworkSection },
  { id: "sync", label: "Sync", hint: "pair with other outposts, sync now", Section: SyncSection },
  { id: "system", label: "System", hint: "updates, backup, SSH", Section: SystemSection },
  { id: "diagnostics", label: "Diagnostics", hint: "what works and what doesn't", Section: DiagnosticsSection },
  { id: "logs", label: "Logs", hint: "core's and the modules' logs, live", Section: LogsSection },
] as const;

const installed = (m: ModuleStatus | undefined) => !!m && m.installed;

/**
 * Admin: the admin screens of the web app that work in a terminal. Shown to
 * admins only; core checks every call anyway (403 for anyone else).
 */
export function AdminScreen() {
  const { isAdmin } = useFrame();
  const modules = useModulesList();
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const sections = SECTIONS.filter((s) => !("module" in s) || installed(modules.data?.modules.find((m) => m.id === s.module)));
  const current = sections.find((s) => s.id === open);
  // inside a section the frame's keys (1-7, Tab, q) stay off: letters are the section's
  useTyping(!!current);

  useInput(
    (input, key) => {
      if (key.upArrow || input === "k") setAt((a) => Math.max(0, a - 1));
      if (key.downArrow || input === "j") setAt((a) => Math.min(sections.length - 1, a + 1));
      if (key.return || key.rightArrow) setOpen(sections[at]!.id);
    },
    { isActive: !current && isAdmin },
  );

  if (!isAdmin) return <Text color="yellow">Only an admin can use this screen.</Text>;
  if (current) return <current.Section onBack={() => setOpen(null)} />;
  return (
    <Box flexDirection="column">
      <Text bold>Admin</Text>
      {sections.map((s, i) => (
        <Text key={s.id}>
          <Text color={i === at ? "cyan" : undefined}>{i === at ? "› " : "  "}</Text>
          <Text bold={i === at}>{s.label.padEnd(13)}</Text>
          <Text dimColor>{s.hint}</Text>
        </Text>
      ))}
      <Box marginTop={1}>
        <Text dimColor>↑↓ select · Enter open (Esc comes back here) · Module start/stop and features: the Modules tab</Text>
      </Box>
    </Box>
  );
}
