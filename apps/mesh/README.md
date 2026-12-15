# Mesh

Text messages over a LoRa radio plugged into the Pi by USB, running
Meshtastic or MeshCore (USB companion) firmware: the radio's channels,
direct messages to other nodes, delivery confirmations and the nodes heard.
Every account reads and writes; messages go out under the radio's name.
User guide: [docs/03-modules/25-mesh.md](../../docs/03-modules/25-mesh.md).

A module served by core (`"service": "core"`, `"optional": true`): no
container, no port, no process of its own. This folder holds only the
manifest and this README.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `MESH_DATA_DIR` | `./data/mesh` | `mesh.json`: messages (at most 5000), nodes (2000), the radio and its channels, what each account read. Mode 600. |
| `MESH_DEVICE` | `/dev/null` | The radio's serial device (`/dev/serial/by-id/...`), set by `mesh_configure`. Core opens it as `/hostfs/dev/...` in the container (plugged in later: found without a restart), directly in process mode. |
| `MESH_FIRMWARE` | `auto` | `meshtastic`, `meshcore` or `auto` (the last one detected first). |
| `MESH_SEND_PER_MINUTE` | `6` | Messages per minute for the device (1 to 60); one account `ceil(n/2)`. |

## Commands

`./manage.sh mesh status|nodes|send CONV TEXT` (`lib/modules/mesh.sh`,
through `core_api`). `CONV` is `ch:<0-7>` or `node:<id>`.

## Architecture

```
apps/core/src/domains/mesh/
  api/mesh.controller.ts              # /api/mesh: status, check, conversations, messages, nodes, send, read
  application/mesh.service.ts         # connect loop (detect, back off, reconnect), checks, the send chain
  application/send-limit.ts           # the sliding one-minute window, per device and per account
  infrastructure/serial-port.ts       # stty through execFile, tty streams on two fds (no native module)
  infrastructure/framing.ts           # both firmwares' frames, bounded buffers
  infrastructure/meshtastic.driver.ts # wake bytes, want_config_id, MeshPackets (@meshtastic/protobufs)
  infrastructure/meshcore.driver.ts   # the companion protocol: app start, device query, channels, contacts, sync
  infrastructure/mesh.store.ts        # JsonFile: messages, nodes, read marks; the per-account view
  domain/mesh.dto.ts                  # the API contract
  mesh.events.ts                      # /mesh: message, node, status
apps/web/src/features/mesh/           # the screen (Chat's layout, chat.css)
apps/web/src/features/maps/meshLayer.ts # the nodes with a position, as a layer on Maps
```

- **Serial port without a native module.** `stty` puts the device in raw
  mode (`-F` on Linux, `-f` on macOS), then Node reads and writes it with
  `tty.ReadStream`/`WriteStream` on descriptors opened `O_NOCTTY |
  O_NONBLOCK`. Node's own raw mode keeps `ONLCR` (0x0A would become
  0x0D 0x0A), so it isn't used. The runtime bundle refuses `.node` files.
- **Drivers** turn bytes into events (`radio`, `channels`, `node`, `text`,
  `ack`, `log`) and texts into frames; everything above them is shared.
  The radio is untrusted: every length, count and string is bounded, and
  control characters are stripped.
- **Accounts on the air.** The account's name is never sent. `sentBy` is
  stored for admins (`view()` drops it for users).
- **States.** `queued` when stored, `sent` once the radio took it,
  `delivered` on an ack, `failed` on an error ack for a direct message.
  A channel message without a confirmation stays `sent`. Messages still
  queued when core stops become `failed` at the next start.
- **The radio's position** (`MeshRadio.position`): Meshtastic's own node
  entry during the handshake, then its own `POSITION_APP` packets (from its
  node number, or 0); MeshCore's SelfInfo (advert latitude and longitude),
  asked again every 5 minutes (`SELF_REFRESH_MS`). 0, 0 means no fix and
  keeps the last one; the store keeps it across reconnects and restarts.
  `MeshService` registers it as the `mesh` source of domain `location`
  (`GET /api/location`) while the module is installed. Not yet seen on real
  hardware: whether Meshtastic passes its own position packets to the USB
  client (else: request the configuration again now and then).
- **Statistics** (`GET /api/mesh/stats`): Meshtastic's own
  `TELEMETRY_APP` packets (device metrics and local stats, every telemetry
  interval, 30 minutes by default), its NodeInfo's device metrics and its
  `queueStatus`, each value range-checked (`stat()`) and rounded; merged in
  `MeshService` and kept in memory with the last 96 load samples (one per
  report). The link's bytes and frames are counted by the service and the
  drivers (`frames`). `radio-health.ts` judges them for the Diagnostics
  check `mesh:radio`; the web app's dialog uses the same thresholds.
- **Container mode, hot-plug.** The radio is no compose `devices:` entry:
  podman fixes those when it creates the container and refuses to create
  it with a missing one, so an unplugged radio would stop Outpost from
  starting. Core opens `MESH_DEVICE` through `HOST_ROOT` instead
  (`/hostfs/dev/...`, `hostDevicePath`): the read-only host mount is not
  recursive, so its `/dev` is the host's live, writable devtmpfs, where a
  radio plugged in later appears. The `/dev/serial/by-id` links are
  relative and resolve inside `/hostfs`. The `dialout` group reaches the
  container through `group_add: keep-groups`. `MESH_DEVICE` must be a path
  under `/dev` (`meshDevice`); `/dev/null` means no radio. Core retries
  every 10 s while there is no device; `POST /api/mesh/check` (the
  banner's Check again) looks at once.

## Development

Tests: `npm test` in `apps/core` (the `mesh` specs drive both drivers
against fake radios in `fake-radios.spec.ts`). Without a radio, a
pseudo-terminal that answers like one works for the whole stack:
`MESH_DEVICE=/dev/pts/N`.
