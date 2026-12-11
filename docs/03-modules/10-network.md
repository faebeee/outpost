# Network

Network sets how the Pi uses its Wi-Fi (its own hotspot or your Wi-Fi
network), shows who is on the hotspot and lets you block a device. Open it
with Network in the module nav (`/network`). The whole module is for
admins only: other accounts don't see it, and core refuses its API to them
(see [Users and login](14-users.md#admins-and-users)).

The hotspot is the Wi-Fi network the Pi opens when its preferred Wi-Fi is
not in range (see
[Network and hotspot](../02-installation/03-network-and-hotspot.md#wi-fi-hotspot-fallback)). Everyone who joins it can
use Outpost, so this screen tells you who that is.

## The screen

The context line shows the hotspot's name and channel, how many devices
are connected and how many are blocked, for example
`OUTPOST · CH 6 · 3 CONNECTED · 1 BLOCKED`.

The devices are listed in three groups:

- **Connected**: on the hotspot right now, strongest signal first.
- **Blocked**: blocked devices that are not connected.
- **Seen before**: devices that were on the hotspot in the last 30 days.

Each row shows the device's name (the name an admin gave it, else the
hostname it sent, else its vendor, else its MAC address), the MAC address, the IP address and the signal or
when it was last seen. The device you are using is marked YOU.

Tap a row to inspect the device:

| Field | Meaning |
|---|---|
| Name | The name an admin gave it (see below). |
| MAC address | The hardware address the device uses on this network. |
| Vendor | The manufacturer, looked up offline in the IEEE registry. |
| IP address | The address the Pi gave it. |
| Hostname | The name the device sent, e.g. `Annas-iPhone`. |
| Signal | In dBm: about -55 or more is strong, -70 good, below -80 very weak. |
| Connected for, Last activity | Since when it is on the hotspot, when it last sent something. |
| Traffic, Link speed | Data sent and received since it joined, its Wi-Fi speed. |
| First seen, Last seen | When it joined the hotspot the first and the last time. |

### Private (randomized) addresses

Most phones and many laptops join each Wi-Fi network with a private,
randomized MAC address. Such an address belongs to no manufacturer, so the
vendor shows as **Private address (randomized)**. The address stays the
same for this hotspot, so you can still recognise and block the device,
unless its owner resets the private address.

## Naming a device

`Annas-iPhone` is easy, `Private address (randomized)` is not: an admin can
give any device a name, such as `Anna's phone` or `Kitchen tablet`. Open
the device, type the name (up to 40 characters) and press SAVE NAME. The
list shows it instead of the hostname or vendor, for everyone; an empty
name and SAVE (REMOVE NAME) takes it away again. FORGET removes the name
too.

Names are kept by core by MAC address (`CORE_DATA_DIR/device-names.json`),
also while the device is away. A phone that resets its private address
gets a new MAC and appears without its name.

## Blocking a device

Open the device, optionally write a note (why it is blocked) and press
BLOCK. Blocking, unblocking and forgetting devices are for admins only
(see [Users and login](14-users.md#admins-and-users)).
Blocking your own device (marked YOU) asks first, because it cuts you off.

A blocked device is disconnected and gets no traffic through the Pi: no
IP address, no outpost and no internet. It may still rejoin the Wi-Fi by
itself, but nothing gets through. UNBLOCK lets it back in. FORGET removes a
device that is gone from the list.

The badge shows whether a block is in force:

- **BLOCKED**: the Pi's firewall drops the device's traffic.
- **BLOCK PENDING**: the block is on the list, but the firewall has not
  applied it. That happens when the blocking helper is not installed.

Blocking needs a small helper on the Pi that changes the firewall (the
module itself runs without root rights). `./install.sh` offers to install
it. If the screen says `Blocking is not enforced`, install it on the Pi:

```bash
./manage.sh network install-guard
```

## Hotspot: start and stop

The **Hotspot** card on top of the screen says whether the Pi's hotspot
runs (`On` or `Off`) and on which interface, and what it does at the
next start. Choose the **Interface** and:

- **Start on wlan0** starts the hotspot there. With the hotspot running,
  the same button reads **Move to wlan1** (another interface was chosen)
  or **Keep on at every boot** (it runs, but only because the Pi has no
  other connection, or as the fallback for your Wi-Fi). Interfaces that
  can't run a hotspot (many USB Wi-Fi sticks) are listed but can't be
  chosen.
- **Stop** closes it, after a confirmation: devices on the hotspot lose
  the Pi, your own too if it is on it.

The choice is **kept across restarts**: a started hotspot opens on its
interface at every boot, a stopped one stays off. A stopped hotspot still
opens at boot when the Pi has no other connection (no cable, no Wi-Fi
joined), so you can always reach the Pi again. For the same reason
**Stop** is refused while the hotspot is the Pi's only connection:
connect a cable or join a Wi-Fi first (the Wi-Fi card below).

If the interface you choose is the one that joins your Wi-Fi, the card
says so: one interface can't do both, so the Pi stops joining it. With
two interfaces in **Hotspot** mode (the hotspot on one, your Wi-Fi on the
other), moving the hotspot onto the joining one swaps them instead.

The Pi's network helper switches the hotspot within a minute; the card
waits for it and shows what went wrong if it failed. Starting and
stopping are listed in the activity log. The card needs the network
helper (`./manage.sh network install-guard`); keeping the choice across
restarts needs the hotspot fallback (`host/hotspot-pi`) too, and the card
says when it is missing. The Outpost OS image has both, with or without
containers.

## Wi-Fi: hotspot or Wi-Fi network

The **Wi-Fi** card below it shows what each Wi-Fi interface of
the Pi does now (`wlan0: hotspot Outpost`, `wlan1: connected to Home`) and
switches between two modes:

- **Hotspot**: the Pi runs its own Wi-Fi at every start; phones and
  laptops join it. With two Wi-Fi interfaces (a USB Wi-Fi stick adds one)
  choose which one runs it, and switch on **Also join a Wi-Fi** to let the
  other one join your Wi-Fi at the same time, e.g. for internet.
- **Wi-Fi network**: the Pi joins your Wi-Fi (its name and password; the
  networks seen nearby are offered, **Look again** searches again, an
  empty password takes the one the Pi saved for it). When your Wi-Fi is
  out of range at a start, the Pi opens the hotspot instead, so you can
  always reach it.

**Hotspot and Wi-Fi at the same time** needs two Wi-Fi interfaces: the
Pi's own (`wlan0`) and a USB Wi-Fi stick (`wlan1`). Choose **Hotspot**,
the interface for it, and switch on **Also join a Wi-Fi**: one interface
runs the hotspot, the other joins your Wi-Fi, both at every start. Devices
on the hotspot then reach the internet through the Pi as well. Many USB
Wi-Fi sticks can't run a hotspot (no access-point mode): the card marks
them `can't run a hotspot` and offers them only for joining a Wi-Fi, so
the hotspot stays on `wlan0` and the stick joins your Wi-Fi. The device
list follows the hotspot to whichever interface runs it.

In **Hotspot** mode, **New hotspot password** changes the hotspot's
password (8 to 63 characters; empty keeps it). The hotspot restarts with
it, so devices on it join again with the new one. While the hotspot is
open (the Outpost OS image starts it without a password), the card warns
`The hotspot is open`, the field is required in either mode, and the
settings can't be applied without it. Home warns admins too until then.
Setting up the Wi-Fi is not part of the first setup: do it here once
Outpost runs. If your device is on the hotspot, it loses the connection
when the hotspot restarts with its new password: join it again with that
password and reload the page to see the result.

The card also sets the **Wi-Fi country** (which channels the Wi-Fi may
use; required by law). Before you apply, it says what happens to your
device's connection: switching to **Wi-Fi network** closes the hotspot,
so join your Wi-Fi with your device too and open
`http://<hostname>.local:8080`.

**Apply** hands the settings to the Pi's network helper, which applies
them within a minute. If the Pi can't join your Wi-Fi (wrong password, out
of range), it puts the previous settings back, the hotspot returns, and
the card shows what went wrong. The settings last across restarts
(`/etc/hotspot-fallback.env`, see
[Network and hotspot](../02-installation/03-network-and-hotspot.md#wi-fi-hotspot-fallback)).
Changes are listed in the activity log.

The card needs the network helper (`./manage.sh network install-guard`)
and the hotspot fallback (`host/hotspot-pi`); without them it says which
one is missing. The Outpost OS image has both.

On the Pi, without the browser:

- `./install.sh --advanced` asks `Network: Wi-Fi hotspot` (a plain
  `./install.sh` leaves the hotspot as it is): **Leave it as it is** (the
  default, also with `--yes` and during `./update.sh`), **On** or **Off**,
  and for **On** the hotspot's Wi-Fi interface. The choice is applied at
  the very end of the install, since switching drops every device on the
  hotspot, maybe also the SSH session you are installing over.
- `./manage.sh network hotspot on` or `off`, any time, the same as the
  Hotspot card's buttons; `on wlan1` starts it on that Wi-Fi interface
  (one that can run a hotspot). It is kept across restarts like the card's
  choice; without the hotspot fallback it lasts until the next start.

If applying fails, see `journalctl -u outpost-network-hotspot.service` on
the Pi.

## Banners

- `No hotspot found`: the Pi has no Wi-Fi interface in access-point mode
  (or none named `NETWORK_IFACE`). On a Mac there is never a hotspot.
- `Hotspot is off`: the Pi is connected to another Wi-Fi as a client, so
  nobody can join it. Devices seen before are still listed. Start it on
  the Hotspot card, or switch to **Hotspot** in the Wi-Fi card.
- `Blocking is not enforced`: the blocking helper is not installed.
- `Blocking helper failed`: its last run failed; the message and
  `journalctl -u outpost-network-guard.service` say why.

## Commands

```bash
./manage.sh network status
./manage.sh network clients
./manage.sh network block aa:bb:cc:dd:ee:ff "unknown laptop"
./manage.sh network unblock aa:bb:cc:dd:ee:ff
./manage.sh network hotspot off
./manage.sh network hotspot on wlan1     # on that Wi-Fi interface
./manage.sh network hotspot-name          # open Outpost at outpost.local on the hotspot (sudo)
./manage.sh network portal [popup|quiet|off]  # the captive portal on the hotspot (sudo)
```

Every command but `install-guard`, `hotspot-name` and `portal` asks
Outpost itself, so it has to run (`./start.sh`).

`hotspot-name` sets up the name devices on the hotspot open Outpost by;
see [A name for the hotspot](../02-installation/03-network-and-hotspot.md#a-name-for-the-hotspot).
`portal` switches what phones see when they join; see
[The captive portal](../02-installation/03-network-and-hotspot.md#the-captive-portal).

The settings are listed in [Settings](../05-reference/01-settings.md).
