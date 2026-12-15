# host/wifi

The Wi-Fi of the Network module ([`apps/network`](../../apps/network)),
host-level (root, systemd), no container. Core runs rootless and can't
drive NetworkManager, so it writes a request and this helper applies it.

Each Wi-Fi interface does one job, set per interface on the Network screen
and kept as one NetworkManager profile that NetworkManager brings up at
every boot:

| Job | Profile | What |
|---|---|---|
| join | `outpost-wifi-<iface>` | joins a Wi-Fi network |
| hotspot | `outpost-hotspot-<iface>` | runs a hotspot (shared mode: DHCP and NAT for its clients) |
| off | none | the interface is left alone |

So one interface can run the hotspot while another joins a Wi-Fi. A
change that fails, or that would leave the Pi with no connection at all,
is undone (the interface's previous profile comes back).

**The rescue hotspot** (`outpost-rescue`): at boot, when the Pi has no
connection after a minute (no cable, no Wi-Fi joined, no hotspot), it
opens on the first interface that can run one, with the name and password
of `/etc/outpost-wifi.env`.

## Install

```sh
./manage.sh network install-helper           # what ./install.sh offers
sudo host/wifi/install-wifi.sh --data-dir /home/pi/outpost/data/network \
  [--rescue-ssid NAME] [--rescue-password PASSWORD]
```

Re-run it to update it or to move the data folder; it keeps its settings
(a random rescue password the first time, printed). The first run takes
over `host/hotspot-pi`'s settings (`/etc/hotspot-fallback.env`: the
hotspot and the preferred Wi-Fi become this helper's profiles, the
hotspot's name and password the rescue hotspot's; the file is kept as
`/var/lib/outpost-wifi/hotspot-fallback.env.retired`) and removes the
helpers this one replaces: `host/hotspot-pi` and `host/network-guard`
(their units, scripts, profiles `pi-hotspot` and `preferred-wifi`, and the
firewall table `inet outpost_network`).

## Files

| File | What |
|---|---|
| `/usr/local/bin/outpost-wifi.sh` | the logic (`--request`, `--boot`, `--report`) |
| `/etc/outpost-wifi.env` | `DATA_DIR`, `RESCUE_SSID`, `RESCUE_PASSWORD` (600; read, never sourced) |
| `/etc/systemd/system/outpost-wifi.path` | watches `<DATA_DIR>/wifi.request` |
| `/etc/systemd/system/outpost-wifi.service` | applies it |
| `/etc/systemd/system/outpost-wifi-boot.service` | the rescue check at boot |
| `/etc/NetworkManager/dispatcher.d/90-outpost-wifi` | a fresh report on every connection up/down |
| `<DATA_DIR>/wifi.request` | written by core (KEY=VALUE, 600), removed once read |
| `<DATA_DIR>/wifi.json` | the report: interfaces, networks nearby, country, last error (644, no passwords) |
| `<DATA_DIR>/wifi-secrets.json` | the hotspots' names and passwords (600, owned like the folder) |

The request is read once, at most 4 KB, only the keys `ACTION`, `IFACE`,
`MODE`, `SSID`, `PASSWORD`, `COUNTRY`; every value is checked again
(interface names, 1 to 32 byte SSIDs, 8 to 63 character passwords). Files
in the data folder are never followed through a symlink.

```sh
journalctl -u outpost-wifi.service -u outpost-wifi-boot.service
```

## Uninstall

```sh
sudo host/wifi/uninstall-wifi.sh           # profiles and settings stay: the Wi-Fi keeps working
sudo host/wifi/uninstall-wifi.sh --purge   # also the profiles and /etc/outpost-wifi.env (asks)
```

## Cleaning up the old Network module

`uninstall-old-network.sh` removes what the Network module of older
versions left on the Pi (`./manage.sh network cleanup`, on the Outpost OS
image `sudo outpost network cleanup`):

- `host/hotspot-pi` and `host/network-guard`: their units, scripts and
  settings, `/var/lib/outpost-network`, the firewall table
  `inet outpost_network` (the device blocks), the profiles `pi-hotspot`
  and `preferred-wifi`, and their files in the Network folder;
- after a question (or with `--purge`) the old module's data, which
  nothing reads any more: `seen.json` and `blocked.json` (Network folder),
  `device-names.json` (core's folder) and
  `/var/lib/outpost-wifi/hotspot-fallback.env.retired` (old Wi-Fi
  passwords).

An old profile that is the Pi's connection right now and that no profile
of this helper replaces is kept unless you confirm (never with `--yes`):
removing it could cut the Pi off. `install-wifi.sh` runs the script
itself for the helpers (`--from-installer`: no questions, the data kept);
run it by hand afterwards for the rest. Re-running it is harmless.

```sh
sudo host/wifi/uninstall-old-network.sh            # asks before the data
sudo host/wifi/uninstall-old-network.sh --purge    # the data too
```
