import { ApiError, authLogin, authState, type Account, type ModuleStatus, useAuthState, useModulesList, useSystemVitals } from "@outpost/api-client";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Box, Text, useApp, useInput } from "ink";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { closeSockets, useRefetchOn } from "./live";
import { AdminScreen } from "./screens/Admin";
import { BoardScreen } from "./screens/Board";
import { ChatScreen } from "./screens/Chat";
import { HomeScreen } from "./screens/Home";
import { MissionsScreen } from "./screens/Missions";
import { ModulesScreen } from "./screens/Modules";
import { SuppliesScreen } from "./screens/Supplies";
import { session } from "./session";
import { errorText } from "./ui/format";
import { FrameContext, type Frame } from "./ui/frame";
import { TextInput } from "./ui/TextInput";

/** The screens; one with a `feature` is shown only while that feature is on. */
const TABS = [
  { id: "home", label: "Home", feature: null, Screen: HomeScreen },
  { id: "board", label: "Board", feature: "board", Screen: BoardScreen },
  { id: "chat", label: "Chat", feature: "chat", Screen: ChatScreen },
  { id: "supplies", label: "Supplies", feature: "supplies", Screen: SuppliesScreen },
  { id: "missions", label: "Missions", feature: "missions", Screen: MissionsScreen },
  { id: "modules", label: "Modules", feature: null, Screen: ModulesScreen },
  { id: "admin", label: "Admin", feature: null, admin: true, Screen: AdminScreen },
] as const;

/** Installed, and not a feature an admin turned off (the web app's isAvailable). */
function available(m: ModuleStatus | undefined): boolean {
  return !!m && m.installed && !(m.switchable && !m.enabled);
}

function useTerminalSize(): { columns: number; rows: number } {
  const stdout = process.stdout;
  const read = () => ({ columns: stdout.columns || 80, rows: stdout.rows || 24 });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const on = () => setSize(read());
    stdout.on("resize", on);
    return () => void stdout.off("resize", on);
  }, [stdout]);
  return size;
}

export function App({ coreUrl, caFile }: { coreUrl: string; caFile: string }) {
  const [user, setUser] = useState<Account | null>(null);
  const expired = useRef<() => void>(() => undefined);
  const client = useMemo(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, staleTime: 2000 } },
        // the session ended on core (logged out elsewhere, password changed): back to the login
        queryCache: new QueryCache({ onError: (err) => err instanceof ApiError && err.status === 401 && expired.current() }),
      }),
    [],
  );
  expired.current = () => {
    closeSockets();
    client.clear();
    setUser(null);
  };
  const { exit } = useApp();
  const quit = useCallback(async () => {
    closeSockets();
    await session.end();
    exit();
  }, [exit]);

  // Ctrl+C quits from anywhere, typing or not (and logs out)
  useInput((input, key) => {
    if (key.ctrl && input === "c") void quit();
  });

  return (
    <QueryClientProvider client={client}>
      {user ? <Main user={user} quit={quit} coreUrl={coreUrl} /> : <Login coreUrl={coreUrl} caFile={caFile} onLogin={setUser} />}
    </QueryClientProvider>
  );
}

/** fetch's "fetch failed" hides the reason (refused, certificate): show it. */
function connectError(err: unknown, caFile: string): string {
  const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
  const code = cause?.code ?? "";
  if (code === "ECONNREFUSED") return "nothing listens there. Is Outpost running? (./start.sh)";
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/.test(code))
    return `its certificate is not signed by the authority in ${caFile} (${code}). Is that the CA of the core on this port? (Each core has its own: CORE_DATA_DIR/tls/ca.crt; pass the right one with --ca.)`;
  if (code === "EPROTO" || /wrong version number|packet length/i.test(cause?.message ?? ""))
    return "it does not answer HTTPS. Is HTTPS switched off (TLS=false in .env)?";
  return cause?.message ?? errorText(err);
}

function Login({ coreUrl, caFile, onLogin }: { coreUrl: string; caFile: string; onLogin: (u: Account) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [field, setField] = useState<0 | 1>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState(false);
  const [name, setName] = useState("");

  // core answers? and is there an account yet?
  useEffect(() => {
    authState()
      .then((s) => {
        setSetup(s.setup);
        setName(s.name);
      })
      .catch((err) => setError(`Core does not answer at ${coreUrl}: ${connectError(err, caFile)}`));
  }, [coreUrl, caFile]);

  const submit = async () => {
    if (field === 0) return setField(1);
    if (!username.trim() || !password) return setError("Type your account name and password.");
    setBusy(true);
    setError(null);
    try {
      await authLogin({ username: username.trim(), password });
      const state = await authState();
      if (!state.user) throw new Error("Logged in, but core did not keep the session.");
      onLogin(state.user);
    } catch (err) {
      setPassword("");
      setError(err instanceof ApiError ? (err.status === 401 ? "Wrong name or password." : err.message) : connectError(err, caFile));
    } finally {
      setBusy(false);
    }
  };

  useInput((_input, key) => {
    if (key.tab || key.upArrow || key.downArrow) setField((f) => (f ? 0 : 1));
  });

  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={2} paddingY={1} width={60}>
      <Text bold color="cyan">
        OUTPOST{name ? <Text color="white"> · {name}</Text> : null}
      </Text>
      <Text dimColor>{coreUrl}</Text>
      <Text> </Text>
      {setup ? (
        <Text color="yellow">
          No account exists yet. Create the admin account in the web app first: its first visit does.
        </Text>
      ) : (
        <>
          <Box>
            <Box width={10}>
              <Text color={field === 0 ? "cyan" : undefined}>Account</Text>
            </Box>
            <TextInput focus={field === 0 && !busy} value={username} onChange={setUsername} onSubmit={() => void submit()} max={32} />
          </Box>
          <Box>
            <Box width={10}>
              <Text color={field === 1 ? "cyan" : undefined}>Password</Text>
            </Box>
            <TextInput focus={field === 1 && !busy} value={password} onChange={setPassword} onSubmit={() => void submit()} mask max={200} />
          </Box>
          <Text> </Text>
          {error ? <Text color="red">{error}</Text> : <Text dimColor>{busy ? "Logging in…" : "Enter to log in · Tab next field · Ctrl+C quit"}</Text>}
        </>
      )}
      {setup && error && <Text color="red">{error}</Text>}
    </Box>
  );
}

function Main({ user, quit, coreUrl }: { user: Account; quit: () => Promise<void>; coreUrl: string }) {
  const { columns, rows } = useTerminalSize();
  const modules = useModulesList({ query: { refetchInterval: 60_000 } });
  useRefetchOn("/modules", "changed", ["/api/modules"]);
  const vitals = useSystemVitals({ query: { refetchInterval: 10_000 } });
  const [tab, setTab] = useState<string>("home");
  const [holds, setHolds] = useState(0);
  const typing = holds > 0;
  const setTyping = useCallback((on: boolean) => setHolds((h) => Math.max(0, h + (on ? 1 : -1))), []);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "crit" } | null>(null);
  const timer = useRef<NodeJS.Timeout | null>(null);

  const isAdmin = user.role === "admin";
  const tabs = TABS.filter(
    (t) => (!("admin" in t) || isAdmin) && (!t.feature || available(modules.data?.modules.find((m) => m.id === t.feature))),
  );
  const current = tabs.find((t) => t.id === tab) ?? tabs[0]!;

  const flash = useCallback((text: string, tone: "ok" | "crit" = "ok") => {
    setMessage({ text, tone });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), 5000);
  }, []);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  useInput(
    (input, key) => {
      const i = tabs.indexOf(current);
      if (input === "q") return void quit();
      if (key.tab) return setTab(tabs[(i + (key.shift ? tabs.length - 1 : 1)) % tabs.length]!.id);
      const n = Number(input);
      if (n >= 1 && n <= tabs.length) setTab(tabs[n - 1]!.id);
    },
    { isActive: !typing },
  );

  // header (1) + tabs (1) + rule (1) + status line (1) + margins
  const screenRows = Math.max(6, rows - 5);
  const frame: Frame = useMemo(
    () => ({ setTyping, flash, isAdmin, username: user.username, rows: screenRows, columns }),
    [setTyping, flash, isAdmin, user.username, screenRows, columns],
  );
  const v = vitals.data;
  const Screen = current.Screen;
  // this outpost's name (Config in the web app; Admin > Sync here)
  const outpostName = useAuthState({ query: { staleTime: 60_000 } }).data?.name;

  return (
    <FrameContext.Provider value={frame}>
      <Box flexDirection="column" width={columns} height={rows - 1}>
        <Box justifyContent="space-between">
          <Text>
            <Text bold color="cyan">
              OUTPOST
            </Text>
            {outpostName ? <Text bold> {outpostName}</Text> : null}
            <Text dimColor> {coreUrl.replace(/^https?:\/\//, "")}</Text>
          </Text>
          <Text>
            {v && (
              <Text dimColor>
                NET <Text color={v.internet === "online" ? "green" : v.internet === "offline" ? "red" : "gray"}>{v.internet.toUpperCase()}</Text>
                {v.cpuTemp != null ? ` · ${Math.round(v.cpuTemp)}°C` : ""}
                {v.underVoltage ? <Text color="red"> · UNDER-VOLTAGE</Text> : ""}
                {" · "}
              </Text>
            )}
            {user.username} <Text dimColor>({user.role})</Text>
          </Text>
        </Box>
        <Box>
          {tabs.map((t, i) => (
            <Text key={t.id} inverse={t.id === current.id} color={t.id === current.id ? "cyan" : undefined}>
              {` ${i + 1} ${t.label} `}
            </Text>
          ))}
        </Box>
        <Text dimColor>{"─".repeat(Math.max(0, columns))}</Text>
        <Box flexDirection="column" flexGrow={1} overflow="hidden">
          <Screen key={current.id} />
        </Box>
        <Text color={message?.tone === "crit" ? "red" : message ? "green" : "gray"} wrap="truncate-end">
          {message?.text ??
            (typing
              ? current.id === "admin"
                ? "Esc goes back · Ctrl+C quit"
                : "Typing · Esc leaves the field · Ctrl+C quit"
              : `1-${tabs.length} or Tab switch screens · q quit`)}
        </Text>
      </Box>
    </FrameContext.Provider>
  );
}
