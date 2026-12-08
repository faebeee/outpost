import { configureApi } from "@outpost/api-client";
import { render } from "ink";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setDefaultCACertificates } from "node:tls";
import { App } from "./App";
import { session } from "./session";

const HELP = `Outpost in the terminal

Usage: outpost-tui [--url URL] [--ca FILE]

  --url URL   core's address, https:// only (default: OUTPOST_URL, else
              https://127.0.0.1:$PORT, PORT defaulting to 8080)
  --ca FILE   the outpost's certificate authority, the only one trusted
              (default: OUTPOST_CA, else $DATA_DIR/tls/ca.crt: core's own)

Run it on the Pi itself, e.g. with ./manage.sh tui. It logs in with an
account of this outpost and logs out when you quit.`;

/** The last --name VALUE (a later one overrides, e.g. after the dev script's defaults). */
function arg(argv: string[], name: string): string | undefined {
  const i = argv.lastIndexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function coreUrl(argv: string[]): string {
  const given = arg(argv, "--url") || process.env.OUTPOST_URL;
  const url = (given || `https://127.0.0.1:${process.env.PORT || "8080"}`).replace(/\/+$/, "");
  // the password and the session cookie never travel in plain text, loopback included
  if (!/^https:\/\//i.test(url)) fail(`outpost-tui talks to core over HTTPS only: ${url} is not an https:// address.`);
  return url;
}

/**
 * Trust this outpost's certificate authority and nothing else (core's
 * server certificate names localhost and 127.0.0.1): fetch and the
 * Socket.IO WebSocket both use Node's default CA list.
 */
function trustOutpostCa(argv: string[]): string {
  const file = arg(argv, "--ca") || process.env.OUTPOST_CA || (process.env.DATA_DIR ? join(process.env.DATA_DIR, "tls", "ca.crt") : "");
  if (!file) fail("outpost-tui needs the outpost's certificate authority: --ca FILE (core's DATA_DIR/tls/ca.crt).");
  let pem: string;
  try {
    pem = readFileSync(file, "utf8");
  } catch (err) {
    fail(`Can't read the outpost's certificate authority ${file}: ${(err as Error).message}. Has core started once with HTTPS on?`);
  }
  if (!pem.includes("-----BEGIN CERTIFICATE-----")) fail(`${file} is not a PEM certificate.`);
  setDefaultCACertificates([pem]);
  return file;
}

const argv = process.argv.slice(2);
if (argv.includes("-h") || argv.includes("--help")) {
  console.log(HELP);
  process.exit(0);
}
if (!process.stdin.isTTY) {
  console.error("outpost-tui needs a terminal (run it with ssh -t, or podman exec -it).");
  process.exit(1);
}

const baseUrl = coreUrl(argv);
const caFile = trustOutpostCa(argv);
configureApi({
  baseUrl,
  headers: () => ({ "User-Agent": "Outpost-TUI", ...(session.cookie() ? { Cookie: session.cookie()! } : {}) }),
  onResponse: (res) => session.take(res),
});

const app = render(<App coreUrl={baseUrl} caFile={caFile} />, { exitOnCtrlC: false });
await app.waitUntilExit();
