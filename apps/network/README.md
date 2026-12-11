# network

The Pi's network interfaces, for admins only (`"admin": true` in
`module.json`). Open `http://<pi>:8080/network` to:

- see every interface: Wi-Fi first, then cables (cables are shown only),
  with its state, address and what it does,
- open a Wi-Fi interface's page (`/network/<interface>`) and give it one
  job: **join a Wi-Fi network** (name, password) or **run a hotspot**
  (name, WPA2 password or open), or leave it **not used**. With two Wi-Fi
  interfaces one runs the hotspot while the other joins a Wi-Fi,
- set the Wi-Fi country,
- see the rescue hotspot, which opens at boot when the Pi has no
  connection at all.

User guide: [`docs/03-modules/10-network.md`](../../docs/03-modules/10-network.md).

## How it works

```
browser ── /api/network/* ──> core (domain network, rootless)
                                 writes NETWORK_DATA_DIR/wifi.request (600)
                                 reads  NETWORK_DATA_DIR/wifi.json, wifi-secrets.json
host (root):  outpost-wifi.path ── watches DATA_DIR/wifi.request
              outpost-wifi.service ── outpost-wifi.sh --request: checks every
                                      value, applies it with nmcli, undoes it
                                      when it fails or leaves no connection
              outpost-wifi-boot.service ── at boot: the rescue hotspot when
                                      the Pi has no connection after a minute
              90-outpost-wifi (NetworkManager dispatcher) ── --report on
                                      every connection up/down
```

- **Core** (`apps/core/src/domains/network/`): `NetworkController`
  (`/api/network`, `@AdminOnly()`), `NetworkService`, `wifi.ts` (the
  report as the API's state; the checks on a change), `WifiStore` (the
  request file and whether the helper answered it). Core never runs
  `nmcli` itself: it can't, rootless, and it never needs to.
- **The helper** ([`host/wifi`](../../host/wifi)): each job is one
  NetworkManager profile (`outpost-wifi-<iface>`, `outpost-hotspot-<iface>`)
  with autoconnect, so NetworkManager brings it up at every boot. The
  rescue hotspot is `outpost-rescue` (no autoconnect; its name and password
  in `/etc/outpost-wifi.env`).
- **Connect** uses the hotspot that runs (`NetworkService.hotspotWifi()`,
  from `wifi-secrets.json`) for its join QR code and the hotspot's address.
- **The hotspot name and captive portal** ([`host/hotspot-name`](../../host/hotspot-name))
  follow every hotspot of Outpost's.

## API

| Method | Path | What |
|---|---|---|
| GET | `/api/network/interfaces` | every interface, the networks nearby, the country, the rescue hotspot, a change being applied and the last error |
| GET | `/api/network/interfaces/:name` | one Wi-Fi interface, with its hotspot's password |
| PUT | `/api/network/interfaces/:name` | its job: `{ job: "join" \| "hotspot" \| "off", ssid, password }` |
| POST | `/api/network/scan` | look for networks nearby again |
| PUT | `/api/network/country` | `{ country: "CH" }` |
| GET | `/api/network/cli/status` | `./manage.sh network status` (the scripts' local token only; not in the OpenAPI document) |

Changes are admin actions (CSRF header, `assertControl`) and go to the
activity log (`network.join`, `network.hotspot`, `network.off`,
`network.country`). A change is refused (409) while the helper has not
reported or another change is being applied.

## Settings

| Variable | Default | Description |
|---|---|---|
| `NETWORK_DATA_DIR` | `./data/network` | The requests and the helper's reports (a few KB). |

## Commands

```bash
./manage.sh network status            # every interface and its job
./manage.sh network install-helper    # (re)install the Wi-Fi helper (sudo)
./manage.sh network cleanup [--purge] # remove the old module's helpers and data (sudo)
./manage.sh network hotspot-name [NAME]
./manage.sh network portal [popup|quiet|off]
```

## Development

On a machine without NetworkManager (or a Mac) the helper is never
installed: the screen says so and changes are refused. To try the screen,
write a `wifi.json` into `NETWORK_DATA_DIR` by hand (the format is in
`host/wifi/outpost-wifi.sh`, `report()`); tests:
`apps/core/src/domains/network/application/wifi.spec.ts`.
