# Network and hotspot

Outpost is reached on one port of the Pi. Who can reach it depends on
two settings and on the network the Pi is connected to.

## Settings

Without asking, `install.sh` uses the defaults below; `./install.sh
--advanced` asks for both, with the current values as defaults.

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8080` | The one port Outpost uses on the Pi: web app, API and every module. |
| `BIND_ADDRESS` | `0.0.0.0` | `0.0.0.0`: every device on the network (LAN, Wi-Fi hotspot). `127.0.0.1`: only the Pi itself. |

You can also edit them in `.env` and run `./start.sh`.

`MODULES_BIND_ADDRESS` (default `127.0.0.1`) is the address the modules
listen on. Keep it: the modules are meant to be reached only through core.

## The address to open

At the end of every `./start.sh` you see:

```
  Local:   http://localhost:8080
  LAN:     http://192.168.1.20:8080
```

The LAN line shows the Pi's first IP address and is left out when
`BIND_ADDRESS` is `127.0.0.1`. Open it on any device on the same network.
The address can change when the Pi joins another network; `hostname -I` on
the Pi shows the current one.

## Access and accounts

Everyone who can reach the port sees the login screen, but only people with
an account get further. On the first visit you create the admin account;
create it right after installing, because whoever opens Outpost first can
claim it. Admins add the other accounts and are the only ones who can start
and stop modules, change the Wi-Fi and delete shared data. See
[Users and login](../03-modules/14-users.md).

`BIND_ADDRESS=127.0.0.1` goes further: nobody but the Pi itself can open
Outpost.

## Wi-Fi and hotspot

With the [Network](../03-modules/10-network.md) module, admins set what
each Wi-Fi interface of the Pi does, on the Network screen: **join a Wi-Fi
network** or **run a hotspot** (the Pi's own Wi-Fi, which phones and
laptops join). Each interface does one job; with two (the Pi's own and a
USB Wi-Fi stick) one runs the hotspot while the other joins your Wi-Fi.
Cables are only shown.

Phones and laptops on the hotspot open Outpost at the Pi's address on it:
the hotspot uses NetworkManager's "shared" mode, which gives clients an
address by DHCP; the Pi itself is usually `10.42.0.1` there, so the web
app is at `https://10.42.0.1:8080` (or by name, see below).

It needs Raspberry Pi OS Bookworm or newer (NetworkManager and `nmcli`).

### The Wi-Fi helper

Outpost runs without root rights, so a small helper in `host/wifi` does
the changes as root. `./install.sh` offers it with the Network module (it
is in the list of steps that need sudo); install or update it any time:

```sh
./manage.sh network install-helper
# the same, by hand:
sudo host/wifi/install-wifi.sh --data-dir "$PWD/data/network"
```

It installs `/usr/local/bin/outpost-wifi.sh` and:

- `outpost-wifi.path` and `outpost-wifi.service`: when core writes a
  change (`wifi.request` in the Network folder), the helper checks every
  value again and applies it. A change that fails, or that would leave
  the Pi without any connection, is undone.
- `outpost-wifi-boot.service`: the rescue hotspot (below) at every start.
- a NetworkManager hook (`/etc/NetworkManager/dispatcher.d/90-outpost-wifi`)
  that keeps the Network screen's view current.
- `/etc/outpost-wifi.env` (root only): the Network folder and the rescue
  hotspot's name and password.

Each job is one NetworkManager profile, `outpost-wifi-<interface>` (joins a
Wi-Fi) or `outpost-hotspot-<interface>` (runs a hotspot), which
NetworkManager brings up by itself at every start. A Wi-Fi set up some
other way (Raspberry Pi Imager, `nmcli`) is left alone while its interface
is "not used" by Outpost.

The first install takes over the settings of the helpers of older
versions (`host/hotspot-pi`'s `/etc/hotspot-fallback.env`: the hotspot and
the preferred Wi-Fi become profiles of this helper, the hotspot's name and
password the rescue hotspot's) and removes them, with the firewall table
of the old device blocking (`host/network-guard`). The old module's data
(the device list, the block list, the device names) stays until you clean
it up:

```sh
./manage.sh network cleanup            # asks before deleting the old data
./manage.sh network cleanup --purge    # without asking
```

It also removes the old helpers on a Pi where the new one is not
installed, but keeps an old profile the Pi is connected through right now
unless you confirm.

### The rescue hotspot

When the Pi has no connection at all a minute after a start (no cable, no
Wi-Fi joined, no hotspot of its own), the helper opens the rescue hotspot
on the first Wi-Fi interface that can run one, so the Pi can always be
reached. Its name and password: `Outpost` and a random password the
installer prints, unless you choose them:

```sh
./manage.sh network install-helper --rescue-ssid Camp --rescue-password 'a long password'
```

It runs until that interface gets a job on the Network screen, or until
the next start.

If you connect to the Pi over SSH through Wi-Fi, keep in mind that the
connection drops when you change the interface it uses.

### Uninstall

```sh
sudo host/wifi/uninstall-wifi.sh           # the Wi-Fi keeps its profiles
sudo host/wifi/uninstall-wifi.sh --purge   # also removes them and /etc/outpost-wifi.env
```

Without the helper the Network screen can't change anything and no
rescue hotspot opens.

## A name for the hotspot

Instead of typing `http://10.42.0.1:8080`, devices on the hotspot can open
Outpost at:

```
http://outpost.local:8080
```

`./install.sh` sets this up with the Network module (in its one
confirmation for what needs root); `./start.sh` then also prints a `Hotspot:` line with the
address. To set it up yourself, or to pick another name:

```sh
sudo host/hotspot-name/install-hotspot-name.sh                 # outpost.local
sudo host/hotspot-name/install-hotspot-name.sh --name camp-2   # camp-2.local
./manage.sh network hotspot-name camp-2                        # the same
```

While the hotspot runs, the Pi announces the name in the two ways devices
look up `.local` names: over mDNS (Avahi; iPhone, iPad, Mac, Windows 10
and newer, Android 12 and newer, Linux) and through the hotspot's own DNS
server (for devices that ask their DNS server instead). It follows the
hotspots of Outpost's (a hotspot set on the Network screen, or the rescue
hotspot); with two at once, the one that started last. Keep the port (`:8080`, or your `PORT`) in the address, unless the
captive portal is on (below).

Good to know:

- Set up while the hotspot runs, the name works over mDNS at once and
  through DNS from the hotspot's next start.
- If the Pi's host name already is `outpost`, nothing has to be announced
  over mDNS; only the DNS entry is added.
- If a device can't find the name, the address still works:
  `http://10.42.0.1:8080`.
- While the hotspot runs and the Pi is also on a LAN (Ethernet), devices on
  the LAN should keep using the `LAN:` address.

With the captive portal (next section, on by default), the port can go:
`http://outpost.local`.

## The captive portal

When a phone joins the hotspot, it checks whether it is online, as it
does on any Wi-Fi. With the captive portal it gets Outpost's **welcome
page** as the answer and shows it by itself, like the sign-in page of a
hotel Wi-Fi. The page says where the phone is and gives the address to
type in the browser (`http://outpost.local`). **Continue** tells the phone
it may stay on this Wi-Fi, and the window offers to close.

It comes with the hotspot name above (the same helper, `install.sh` sets
it up as `popup`). Three modes:

| Mode | What phones do |
|---|---|
| `popup` (default) | Show the welcome page as soon as they join, while the Pi has no internet. With internet they are told they are online, like on any Wi-Fi. |
| `quiet` | Are always told they are online: no page, and they stay connected. People type the address. |
| `off` | Nothing changes: phones see "no internet" and people type the address with the port. |

```sh
./manage.sh network portal                 # show the mode
./manage.sh network portal quiet           # switch (sudo)
sudo host/hotspot-name/install-hotspot-name.sh --portal off   # the same
```

While the hotspot runs, its DNS server answers the names phones use for
this check (Android, iPhone, Windows, Firefox, Linux) with the Pi's
address, and ports 80 and 443 of that address go to Outpost's port. So
`http://outpost.local`, `http://10.42.0.1` and (with HTTPS)
`https://outpost.local` work without `:8080`. Nothing else is redirected:
with internet on the Pi, phones on the hotspot browse as before.

Good to know:

- The window a phone opens for the welcome page is a small browser of its
  own: logging in there is lost when it closes. That is why the page sends
  people to their real browser.
- Websites typed by hand (`google.com`) don't lead to Outpost: only the
  phones' own check does. HTTPS sites can't be redirected without a
  certificate warning, so Outpost doesn't try.
- Android phones may still say "no internet" or "limited connection"
  after **Continue**: their second check goes to Google over HTTPS, which
  can't be answered offline. They stay on the Wi-Fi; if one asks, choose
  to stay connected.
- On an iPhone, closing the page with **Cancel** instead of **Continue**
  asks what to do: choose **Use Without Internet**, not **Use Other
  Network**.

Remove the name and the portal with
`sudo host/hotspot-name/uninstall-hotspot-name.sh`
(`./uninstall.sh` reminds you). Details: `host/hotspot-name/README.md` in
the repository.

## See also

- [Hardware](../01-overview/02-hardware.md#wi-fi-and-hotspot)
- [Troubleshooting](../04-operations/05-troubleshooting.md)
- [Settings](../05-reference/01-settings.md)
