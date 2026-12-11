# network

The Pi's Wi-Fi and who is on its hotspot, for admins only (`"admin":
true` in `module.json`). Open `http://<pi>:8080/network` to:

- switch the Pi between its own hotspot and your Wi-Fi network (the
  Wi-Fi card: interfaces, the Wi-Fi to join, the country), applied by the
  host helper, which puts the previous settings back when the Wi-Fi can't
  be joined,
- see every device connected right now, with its MAC address, vendor
  (from the IEEE registry, offline), IP address, hostname, signal, how
  long it has been connected, traffic and link speed,
- see devices that were on the hotspot in the last 30 days,
- block a device (with an optional note) and unblock it again,
- forget a device that is gone.

The Wi-Fi card (`WifiCard` in `apps/web/src/features/network/WifiSetup.tsx`;
Home's `network.hotspotOpen` alert leads there while the hotspot has no
password) sends the settings to
`POST /api/network/wifi-setup`; core writes `wifi-setup.request` and root's
`outpost-network-hotspot.sh` checks every value again, writes
`/etc/hotspot-fallback.env` and runs `hotspot-fallback.sh --apply`. The
Hotspot card above it (`HotspotCard` in `HotspotCard.tsx`) starts and stops
the hotspot on a chosen interface through `POST /api/network/hotspot`, the
same switch as `./manage.sh network hotspot on|off`; with the hotspot
fallback installed the choice is kept at every boot.

The device you are using is marked YOU; blocking it asks first.

Phones and laptops usually join a Wi-Fi network with a private,
randomized MAC address. Those belong to no manufacturer, so the screen says
"Private address (randomized)" instead of a vendor. Such an address stays
the same for one network, so blocking it works until the user resets it
(or turns the private address off and back on).

## How it works

```
browser ──> core /api/network/* (domain network, no container of its own)
            ├─ iw dev / iw dev <if> station dump   (execFile, 5 s timeout)
            ├─ leases/*.leases (NetworkManager's dnsmasq, read-only mount)
            ├─ /proc/net/arp
            └─ DATA_DIR: blocked.json, blocked.macs, seen.json,
                         hotspot.request (read: enforcer.json, hotspot.json,
                         hotspot-wifi.json)
manage.sh ──> core (local token) /api/network/hotspot, /api/network/cli/*
host (root):  outpost-network-guard.path ── watches DATA_DIR/blocked.macs
              outpost-network-guard.service ── nft set inet outpost_network/blocked,
                                               iw station del, DATA_DIR/enforcer.json
              outpost-network-hotspot.path ── watches DATA_DIR/hotspot.request
              outpost-network-hotspot.service ── hotspot-fallback.sh --hotspot (on)
                                                 or nmcli connection down (off),
                                                 DATA_DIR/hotspot.json
```

The module is served by core (`"service": "core"` in `module.json`, still
chosen in `./install.sh`): `apps/core/src/domains/network/` reads the
sources (`infrastructure/sources.ts`), looks up vendors
(`infrastructure/vendors.ts`, Debian's `ieee-data` in core's image) and
keeps the files in the data folder (`infrastructure/network.store.ts`,
the same names, formats and modes the former Python container used, so an
existing data folder and the host helpers keep working). While Network is
not installed, `/api/network/*` answers 404.

Device names ("Anna's phone") are kept by MAC address in
`CORE_DATA_DIR/device-names.json` (`DeviceNamesStore`,
`PUT /api/network/clients/:mac/name`, admins) and added to every device
core returns.

- Core uses host networking and the host's PID namespace. Reading the
  station list needs no privileges.
- Changing the firewall needs root, which rootless core doesn't
  have. So core only writes the block list to
  `blocked.macs`, and the **host helper** ([`host/network-guard`](../../host/network-guard))
  applies it: a systemd path unit runs `outpost-network-guard.sh` whenever
  the file changes (and once at boot). The script checks every line
  against a strict MAC pattern, puts the MACs into an nftables set whose
  `prerouting` rule drops every packet from them (no DHCP, DNS, web app or
  internet through the Pi), disconnects them from the access point and
  writes `enforcer.json`. The screen reads that file to show whether a
  block is applied (BLOCKED) or not yet (BLOCK PENDING).
- A blocked device may rejoin the Wi-Fi by itself, but it gets no traffic.
- **Hotspot switch** (not in the web app): switching NetworkManager
  connections needs root too.
  Core writes `on`, `on IFACE` or `off` to `hotspot.request`; a second path
  unit runs `outpost-network-hotspot.sh`, which accepts nothing else and
  takes only a Wi-Fi device NetworkManager knows for `IFACE`. With
  [`host/hotspot-pi`](../../host/hotspot-pi) installed the switch is the
  boot setting too (`switch_with_fallback`): on sets `HOTSPOT_MODE=always`
  and `WIFI_IFACE` (the joining interface kept on another radio, swapped
  when the hotspot takes it), off sets `HOTSPOT_MODE=off`; both are applied
  with `hotspot-fallback.sh --apply`, and the previous settings come back
  when that fails. Off is refused while the hotspot is the Pi's only
  connection (no cable, no Wi-Fi joined, no preferred Wi-Fi to join), and
  when the installed `hotspot-fallback.sh` doesn't list `off` in
  `--modes` (an older copy would refuse to start at boot;
  `install-network-guard.sh` updates it). At boot `off` still opens the
  hotspot when the Pi has no other connection. Without `host/hotspot-pi`
  on brings up an existing profile and off takes it down, until the next
  boot. The result goes to `hotspot.json`. The Network screen's Hotspot
  card (`HotspotCard.tsx`), `install.sh` (which writes `hotspot.request`
  itself, at the very end) and `./manage.sh network hotspot` ask for a
  switch, through core's `POST /api/network/hotspot` (admins, CSRF header;
  logged as `network.hotspotOn`/`network.hotspotOff`). Another profile name: `HOTSPOT_CONNECTION=<name>` in
  `/etc/outpost-network-guard.env`. A request is never applied at boot;
  `hotspot-fallback.service` decides there.
- With every report the helper also writes `hotspot-wifi.json` (mode 600,
  owned like the data folder): the hotspot profile's network name and
  password from NetworkManager, for the Connect screen's QR code. Core's domain connect reads it
  (nothing without a report) and decides who sees it.
- Without the helper the list still works, but blocks have no effect; the
  screen says so.

The hotspot itself comes from [`host/hotspot-pi`](../../host/hotspot-pi)
(NetworkManager, `ipv4.method shared`). Other setups work too: name the
interface in `NETWORK_IFACE` and point `NETWORK_LEASES_PATH` at the folder
with the dnsmasq lease files.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `NETWORK_DATA_DIR` | `./data/network` | Block list and the devices seen in the last 30 days (a few KB). |
| `NETWORK_IFACE` | empty | Hotspot interface. Empty: the first Wi-Fi interface in access-point mode. |
| `NETWORK_LEASES_PATH` | `/var/lib/NetworkManager` | Folder with the DHCP lease files, mounted read-only. |

`./install.sh` sets up the host helpers (blocking and the hotspot switch,
the hotspot name) in its one confirmation for what needs root (sudo).
Moving the data folder re-points them. It asks about the hotspot itself
only with `--advanced`; otherwise admins choose in the web app.

## Commands

```bash
./manage.sh network status            # interface, counts, blocking helper
./manage.sh network clients           # every device: MAC, state, IP, signal, name, vendor
./manage.sh network block MAC [NOTE]  # block a device
./manage.sh network unblock MAC
./manage.sh network hotspot on [IFACE]|off  # switch the hotspot (through the helper; kept at every boot)
./manage.sh network install-guard     # (re)install the host helper (sudo)
./manage.sh network hotspot-name [N]  # http://N.local on the hotspot (host/hotspot-name, sudo)
./manage.sh network portal [MODE]     # captive portal: popup, quiet or off (host/hotspot-name, sudo)
```

Host helper by hand:

```bash
sudo host/network-guard/install-network-guard.sh [--data-dir DIR]
sudo host/network-guard/uninstall-network-guard.sh
systemctl status outpost-network-guard.path
journalctl -u outpost-network-guard.service
journalctl -u outpost-network-hotspot.service
sudo nft list table inet outpost_network
```

The uninstaller removes the units, the scripts and the nftables table
(every device can connect again) and leaves the hotspot as it is; the
block list stays in the data folder.

`./manage.sh network status|clients|block|unblock|hotspot` call core's API
as the local admin (`core_api`, `lib/modules.sh`), so core has to run;
`status` and `clients` come back as text from `/api/network/cli/*` (local
token only).

## Development

```bash
cd apps/core && npm test   # domains/network/**/*.spec.ts
```

The parsers take text, so the tests run anywhere (fixtures in
`infrastructure/fixtures.spec.ts`). To run core on a Mac with Network
installed, put a fake `iw` script somewhere and set `IW_BIN`,
`NETWORK_DATA_DIR`, `NETWORK_LEASES` and `OUI_DIR`
(`apps/core/src/platform/storage/module-dirs.ts`).
