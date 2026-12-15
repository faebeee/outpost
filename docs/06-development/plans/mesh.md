# Plan: Mesh module, Meshtastic and MeshCore radios over USB

> **Status (2026-12-13):** M1 to M6 built and tested against fake radios (unit
> tests, and core end to end on a pseudo-terminal). Open: the M0 hardware spike
> with real radios, its fixtures, and the security review.

## What it is

A LoRa radio plugged into the Pi by USB, running **Meshtastic** or
**MeshCore** firmware, and a screen where every account reads and writes
its messages: the channels and direct messages to other nodes. Kilometres
of range without any network in between, so neighbouring outposts,
handhelds and the people carrying them stay in touch when nothing else
works.

One module (`mesh`), two firmwares from the start. The two speak
different protocols over the same kind of serial port and offer the same
basics (channels, direct messages, delivery confirmation, a list of
nodes heard), so only the driver differs; the store, the API and the
screen are shared.

## Decisions

| Question | Decision |
|---|---|
| Firmwares | **Both from the start**, behind one `MeshDriver` interface. Detected at connect (`MESH_FIRMWARE=auto`), or forced (`meshtastic`, `meshcore`). |
| Who sends | **Every account** may send. Changing the radio's settings (region, channels and their keys, node name) is an admin's. |
| Account names | **Not in the message**: the radio sends under its own node name. Core keeps, locally, which account sent what (`sentBy`), shown to admins only, so misuse can be traced on this device. Never transmitted, never synced. |
| License | **Outpost becomes GPL-3.0** (session M0), so the official `@meshtastic/protobufs` (GPL-3.0) may be used. |
| Meshtastic protocol | `@meshtastic/protobufs` (pure JavaScript, on `@bufbuild/protobuf`, Apache-2.0); framing and handshake our own. **Not** `@meshtastic/core` or its Node transport: the transport pulls in `serialport`. |
| MeshCore protocol | **Our own driver** for the companion protocol, with `meshcore.js` (MIT, by Liam Cottle; a pinned commit) as the reference. Not imported: it depends on `serialport`. |
| Serial port | **No native module.** `scripts/runtime-bundle.sh` refuses `.node` files, so no `serialport`: core sets the port up with `stty` (`execFile`: raw mode, 115200 baud) and reads and writes the device file as a stream. |
| Device path | `MESH_DEVICE`, found by `mesh_configure` under `/dev/serial/by-id/` (a stable name), passed to core's container through `devices:`. |
| macOS | Not available (no USB devices in the Podman machine); in process mode on a Mac a spike may show `/dev/cu.*` works, otherwise "not available on this system". |
| Sync with other outposts | No. Mesh messages are the radio's; outposts in range already share them over the air. |

## How it fits

```
browser ──> core /api/mesh/*, Socket.IO /mesh, screen /mesh
core: domain mesh
  ├─ MeshService      connect, reconnect, the driver, the send queue and its rate limit
  ├─ SerialPort       stty + the device file as a stream (infrastructure/serial.ts)
  ├─ MeshtasticDriver framing 0x94 0xC3 + length, ToRadio/FromRadio protobufs
  ├─ MeshCoreDriver   companion frames ('<'/'>' + length), commands and pushes
  └─ MeshStore        messages, nodes, channels (JsonFile in MESH_DATA_DIR, bounded)
core ──/hostfs + MESH_DEVICE (container) or MESH_DEVICE (process mode)──> the USB radio
```

The radio is the only thing that transmits. Everything that comes from it
is **untrusted input** (a node anywhere in range can send anything): every
length, count and string is bounded and checked before it reaches the
store or the screen.

## `.env` variables

| Var | Default | Notes |
|---|---|---|
| `MESH_DATA_DIR` | `./data/mesh` | Messages, nodes, settings. Small: not `largeData` |
| `MESH_DEVICE` | `/dev/null` | The radio's serial device, set by `mesh_configure` (`/dev/serial/by-id/...`) |
| `MESH_FIRMWARE` | `auto` | `auto`, `meshtastic` or `meshcore` |
| `MESH_SEND_PER_MINUTE` | `6` | Messages per minute for the whole device (duty cycle, see Risks) |

## Sessions

### M0: License and spike

**Goal:** Outpost is GPL-3.0, and both firmwares are proven to work over
the serial port without a native module, in a container and in process
mode.

- [x] `LICENSE` with the GPL-3.0 text (from gnu.org), `"license":
  "GPL-3.0-only"` in the root `package.json`, a License section in the
  root `README.md`, the landing site's footer. No line in the changelog
  needed beyond "Outpost is now licensed under GPL-3.0".
- [ ] A Meshtastic and a MeshCore radio (the same board, flashed with
  each): `stty -F <dev> raw -echo 115200` and a Node script that reads and
  writes the device file. Meshtastic: the wake bytes, `want_config_id`,
  the config stream until `config_complete_id`, a text sent and received.
  MeshCore: app start, device query, contacts, a channel and a direct
  message sent and received.
- [ ] Debug log lines Meshtastic may mix into the serial stream: the
  framing skips them.
- [ ] Container: `devices:` with the `by-id` path, the `dialout` group
  through `keep-groups`. Unplug and plug in again: does the container
  still reach it (Podman resolves the link at creation)? If not, decide:
  a udev rule that restarts core, or a clear "plug the radio back in and
  restart" on the screen.
- [ ] A radio with a GPS: does Meshtastic pass its own position reports
  to the USB client as it moves (the driver expects it), and does
  MeshCore's SelfInfo follow the GPS? If Meshtastic doesn't, ask for the
  configuration again every few minutes.
- [ ] Record the frames of both sessions as test fixtures
  (`domains/mesh/infrastructure/fixtures/`, no real keys or positions).
- [ ] Write the outcome into this plan.

**Done when:** a message typed in a script on the Pi arrives on a phone
running the official app, and back, for both firmwares, from core's
container.

### M1: The module and the serial port

**Goal:** the module installs, finds the radio and shows its state.

- [x] `apps/mesh/module.json` (`"service": "core"`, `"optional": true`,
  `"path": "/mesh/"`, `"dirs": ["MESH_DATA_DIR"]`, `"nav": "apps"`) and
  README.
- [x] Compose: the volume, `MESH_PATH` (no `devices:` entry: core opens
  the radio through `/hostfs/dev`, so it can be plugged in later); `MODULE_DIRS`,
  `core_mounted_dirs`; `.env.example`.
- [x] `lib/modules/mesh.sh`: `mesh_configure` lists `/dev/serial/by-id/*`
  (one radio: taken; several: `ui_select`; none: a note to plug it in and
  run `./install.sh` again) and checks the account is in `dialout`
  (otherwise a `root_task` adds it; a new login is needed in process
  mode).
- [x] `infrastructure/serial.ts`: `stty` through `execFile` with a
  timeout, the device opened as a stream, reconnect with backoff when it
  disappears (`ENOENT`, `EIO`), at most one open port. *Built as `serial-port.ts`; the back-off and reconnect live in `MeshService`.*
- [x] `MeshService` attached with `ModulesService.attach()` (start/stop on
  the module's gate). `GET /api/mesh/status`: no radio, connecting,
  connected (firmware, node name and id, firmware version), error.
- [ ] Tests: the serial wrapper against a pipe pair, reconnect. *Reconnect is tested in
  `mesh.service.spec.ts`; the serial wrapper only by hand, on a pseudo-terminal.*

**Done when:** the Mesh screen's gate shows "connected" with the radio's
name after `./install.sh`, and "no radio" after unplugging.

### M2: Meshtastic driver

**Goal:** messages and nodes from a Meshtastic radio.

- [x] `@meshtastic/protobufs`, pinned.
- [x] Framing: `0x94 0xC3`, a 16-bit length (at most 512), the
  `FromRadio`; anything else skipped byte by byte; a frame too long
  dropped.
- [x] Handshake: `want_config_id`, collecting `my_info`, `node_info`,
  `channel`, `config` until `config_complete_id`; a heartbeat so the
  serial session doesn't time out.
- [x] Received `TEXT_MESSAGE_APP` packets (broadcast on a channel, or to
  our node), `ROUTING_APP` acks and errors matched to sent messages by
  packet id, node updates (name, last heard, SNR, hops, battery,
  position).
- [x] Send: a `MeshPacket` with the text (UTF-8, at most the firmware's
  payload size in bytes), to a channel index or a node, `want_ack`.
- [ ] Tests on the M0 fixtures: handshake, a message each way, an ack, a
  broken frame, debug text in the stream.

**Done when:** core's log shows messages from the mesh and a message sent
through a test call arrives with an ack.

### M3: MeshCore driver

**Goal:** the same for a MeshCore radio.

- [x] Frames: `<` + 16-bit length to the radio, `>` + length from it, with
  the same bounds and resync as M2.
- [x] App start and device query (name, public key, firmware), the
  contacts (other nodes, by public key prefix), the channels.
- [x] Messages: the radio announces waiting messages; core fetches them
  one by one until none is left (contact and channel messages). Sent
  messages: the radio's confirmation, matched to the message.
- [x] Send to a contact (end-to-end encrypted by the radio) or to a
  channel, within MeshCore's text limit.
- [x] Autodetect (`MESH_FIRMWARE=auto`): the Meshtastic handshake first,
  MeshCore's app start after a short silence; the result kept until the
  radio changes.
- [ ] Tests on the M0 fixtures, as in M2.

**Done when:** M2's "done when", with a MeshCore radio, and `auto`
detects both.

### M4: Store, API and live updates

**Goal:** everything the screen needs, the same for both firmwares.

- [x] `MeshStore` (`JsonFile`, `MESH_DATA_DIR/mesh.json`): messages
  (`MAX_MESSAGES`, a `ByteBudget`, oldest dropped first), nodes
  (`MAX_NODES`, the least recently heard dropped), conversations (a
  channel or a node). Text and names bounded and stored as given, shown
  as text only (never HTML). *No `ByteBudget`: every string is cut, so the counts alone bound the file (about 7 MB at worst).*
- [x] DTOs and `MeshController`: `status`, `conversations`,
  `messages?conversation=&before=` (pages), `nodes`, `send` (every
  account; CSRF header), `markRead`. `sentBy` only in admins' views.
- [x] The send queue: one message on air at a time, `MESH_SEND_PER_MINUTE`
  for the whole device, per account a smaller share; a full queue answers
  429 with when to try again. Size checked in **bytes** against the
  firmware's limit (the API says the limit, the screen counts down).
- [x] `mesh.events.ts` (`/mesh`): `message`, `ack`, `node`, `status`;
  registered in `events.ts`. *No `ack` event: a message's new state comes as `message`.*
- [x] `npm run api:gen`.
- [x] Tests: the limits, the queue, a page of messages, a user can't see
  `sentBy`.

**Done when:** sending through the API from two accounts works, the
rate limit holds, and a message from the mesh arrives as a socket event.

### M5: The screen

**Goal:** reading and writing messages on a phone, without explanation.

- [x] `routes/mesh.tsx`, `features/mesh/`: `<Screen module="mesh">` in
  `<ModuleGate id="mesh">`. Conversations on the left (channels first,
  then nodes, unread counts), the conversation on the right (one column
  on a phone).
- [x] Compose: bytes left, Enter sends, the state of each sent message
  (queued, sent, delivered, failed with the reason), the rate limit's
  "try again in N s".
- [x] Nodes: name, short id, last heard, hops, SNR, battery; a message
  to a node starts from here.
- [x] A banner when no radio is connected or the firmware isn't known.
- [x] `messages.ts` in English, German, French and Italian.
- [x] Missing components in `packages/ui` with tokens only, noted in the
  `DESIGN.md` changelog.

**Done when:** a non-technical person on the hotspot reads the channel
and answers a message within a minute.

### M6: Commands, docs, release

- [x] `./manage.sh mesh status|nodes|send <channel|node> <text>` through
  `core_api`.
- [x] `docs/03-modules/`: the page (supported radios and firmwares,
  plugging it in, what everyone can do, the limits, that settings are
  changed in the official app until M7); rows in the module tables (root
  `README.md`, `docs/01-overview/README.md`); `apps/mesh/README.md`.
- [x] `uninstall.sh`: `MESH_DATA_DIR`. The `dialout` membership stays
  (removing a group could break other tools).
- [x] Changelog under `## Unreleased`.
- [ ] Run `/security-review` on the module.

**Done when:** a fresh install with a radio plugged in needs only
`./install.sh` and the docs page.

### M7: Later

- Radio settings for admins in Setup > Mesh: region, node name, channels
  and their keys.
- Board alerts sent to a chosen channel; Home's log notes incoming
  messages; "Who's OK?" check-ins over the mesh.
- A second radio (one per firmware) at the same time.

## Risks

- **Duty cycle and the law:** LoRa on 868 MHz in Europe may transmit only
  a small share of the time, and every account can send. The queue and
  `MESH_SEND_PER_MINUTE` keep a busy Outpost from flooding the mesh; the
  radio's region must be set right (the docs say so, M7 lets admins see
  it).
- **Untrusted radio input:** anyone in range can send long names, odd
  bytes and many nodes. Bounds in the framing, the store and the
  screen; tests with broken frames.
- **Firmware changes:** both protocols move. Meshtastic follows the
  pinned `@meshtastic/protobufs` (Dependabot); MeshCore's driver is ours,
  checked against new firmware when Dependabot or the docs page's tested
  versions change. The screen shows the firmware version core was tested
  with.
- **Replugging in container mode** (see M0).
- **Power:** a radio draws little, but a board with a GPS and a screen
  adds up on the Pi's USB; the docs mention the powered hub if the SSD
  drops out.
- **GPL-3.0:** from M0 on, every contribution and every fork is GPL-3.0.
