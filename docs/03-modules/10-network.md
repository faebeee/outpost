# Network

Network shows every network interface of the Pi and sets what each Wi-Fi
interface does: **join a Wi-Fi network** or **run a hotspot**. Open it with
Network in the admin bar (`/network`). The whole module is for admins only:
other accounts don't see it, and core refuses its API to them (see
[Users and login](14-users.md#admins-and-users)).

## The interfaces

The screen lists every interface the Pi has, Wi-Fi first, then cables.
Each row shows the interface's name (`wlan0`, `eth0`), what it does now,
its address and whether it is connected:

- `Joins Home`: the Pi is on the Wi-Fi network `Home` with it.
- `Hotspot Outpost`: it runs the Pi's own Wi-Fi `Outpost`; phones and
  laptops join it.
- `Rescue hotspot Outpost`: the rescue hotspot runs on it (see below).
- `Not used by Outpost`: Outpost leaves it alone. A Wi-Fi set up some
  other way (Raspberry Pi Imager, `nmcli`) keeps working and its profile
  is shown in brackets.
- `Cable`: an Ethernet port. Cables are shown only; there is nothing to
  set.

Tap a Wi-Fi interface to open its page.

## An interface's page

The page shows what the interface does now (address, state, the
NetworkManager profile it runs) and lets you give it its **job**:

- **Join a Wi-Fi**: the network's name and password (empty for an open
  network). The networks seen nearby are offered; **Look again** searches
  again (an interface that runs a hotspot can't search).
- **Run a hotspot**: the hotspot's name and password (WPA2, 8 to 63
  characters). The password is shown as typed, since a typo would lock
  every device out. An empty password makes an open hotspot anyone nearby
  can join; the page warns about that.
- **Not used**: Outpost removes its own profile for the interface and
  leaves it alone.

Many USB Wi-Fi sticks can't run a hotspot (no access-point mode): their
page says so and offers only joining a Wi-Fi.

**Apply** hands the job to the Pi's Wi-Fi helper, which applies it within
a few seconds. The job is **kept across restarts**: NetworkManager brings
it up at every start. If it fails (wrong password, network out of range,
a hotspot that won't start), or if it would leave the Pi without any
connection at all, the helper puts the interface back as it was and the
page shows why. If your browser reaches the Pi through the interface you
change, the page asks first: you may lose the Pi for a moment, or for
good if it moves to another network.

Every change is listed in the activity log.

## Hotspot and Wi-Fi at the same time

Each interface does one job, so this needs two Wi-Fi interfaces: the Pi's
own (`wlan0`) and a USB Wi-Fi stick (`wlan1`). Give one the hotspot and the
other your Wi-Fi: both run at the same time, also after every restart, and
devices on the hotspot reach the internet through the Pi as well. When the
stick can't run a hotspot, the hotspot goes on `wlan0` and the stick joins
your Wi-Fi.

## The Wi-Fi country

Which channels and power the Wi-Fi may use; required by law. Choose it on
the Network screen and press **Save**. Until one is set, the Wi-Fi uses
only the channels allowed everywhere (Raspberry Pi OS may keep the Wi-Fi
off).

## The rescue hotspot

When the Pi has **no connection at all** a minute after a start (no
cable, no Wi-Fi joined, no hotspot of its own), it opens the rescue
hotspot on the first Wi-Fi interface that can run one, so you can always
reach it. Its name and password are set when the helper is installed (the
Outpost OS image: your `HOTSPOT_SSID` and `HOTSPOT_PASSWORD`, else
`Outpost` and a made-up password, written to `outpost-setup.txt`); on the
Pi they are in `/etc/outpost-wifi.env`. It runs until you give that
interface a job, or until the next start. Change it with:

```bash
./manage.sh network install-helper --rescue-ssid Outpost --rescue-password 'a long password'
```

## The Wi-Fi helper

Outpost itself runs without root rights, so a small helper on the Pi
changes the Wi-Fi (`host/wifi`, see
[Network and hotspot](../02-installation/03-network-and-hotspot.md#wi-fi-and-hotspot)).
`./install.sh` offers to install it; the Outpost OS image has it. Without
it the screen says `The Wi-Fi helper is not installed` and nothing can be
changed. Install or update it on the Pi:

```bash
./manage.sh network install-helper
```

If a change fails, `journalctl -u outpost-wifi.service` on the Pi says
why.

## Commands

```bash
./manage.sh network status                    # every interface and its job
./manage.sh network install-helper            # (re)install the Wi-Fi helper (sudo)
./manage.sh network cleanup [--purge]         # remove what the old Network module left (sudo)
./manage.sh network hotspot-name              # open Outpost at outpost.local on a hotspot (sudo)
./manage.sh network portal [popup|quiet|off]  # the captive portal on a hotspot (sudo)
```

`status` asks Outpost itself, so it has to run (`./start.sh`).

`hotspot-name` sets up the name devices on a hotspot open Outpost by;
see [A name for the hotspot](../02-installation/03-network-and-hotspot.md#a-name-for-the-hotspot).
`portal` switches what phones see when they join; see
[The captive portal](../02-installation/03-network-and-hotspot.md#the-captive-portal).

The settings are listed in [Settings](../05-reference/01-settings.md).
