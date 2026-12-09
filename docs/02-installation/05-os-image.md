# Outpost OS image

The quickest way to a running Outpost on a Raspberry Pi: write the
**Outpost OS image** to a microSD card and start the Pi. The image is
Raspberry Pi OS Lite (64-bit) with Outpost and everything it needs already
on it. The first start installs Outpost **without internet**: nothing is
downloaded, ever, until you choose to update.

Use it for a Pi that will never see the internet, to set up many Pis the
same way, or just to skip the install steps.

## What you need

- A Raspberry Pi that runs 64-bit Raspberry Pi OS, see
  [Hardware](../01-overview/02-hardware.md).
- A microSD card of 8 GB or more (16 GB or more if maps and books stay
  on the card).
- A computer with [Raspberry Pi Imager](https://www.raspberrypi.com/software/)
  to write the card. This is the only step that needs internet, and it can
  happen anywhere.

## Get the image

Every release has the image attached on its GitHub page, as
`outpost-os-<version>-<commit>-arm64.img.xz`, with its SHA-256 checksum
and a signature:

```sh
sha256sum -c outpost-os-*.img.xz.sha256
# optional: the signature (cosign), made by this project's release workflow
cosign verify-blob --bundle outpost-os-*.img.xz.sigstore.json \
  --certificate-identity-regexp '^https://github.com/faebeee/offline-pi/\.github/workflows/os-image\.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  outpost-os-*.img.xz
```

## Write the card

1. In Raspberry Pi Imager choose your Pi, then **Use custom** under
   Operating System and pick the `.img.xz` file, then the card. Not a
   `.zip`: a test build from GitHub Actions comes zipped, so unzip it
   first. Imager would write the compressed file inside a zip to the card
   as it is, and then reports "Operating system did not mount FAT32
   partition".
2. Imager asks whether to apply OS customisation. Use it to set your own
   login (user name and password, or an SSH key), the Wi-Fi country, the
   time zone and, if you have one, your home Wi-Fi (the first start still
   opens the hotspot; the Wi-Fi settings in the app then offer your Wi-Fi
   with its saved password). All of this is optional: Outpost runs without a
   login of yours. You need one to manage the Pi from a keyboard or over
   SSH. The first start turns SSH on (`SSH=off` in `outpost.conf` leaves
   it as Imager set it), so you reach a Pi without a screen with
   `ssh <user>@<hostname>.local`; an admin can turn it on or off later on
   the Config screen (see [SSH](01-install.md#ssh)).
3. Write the card.

### Settings for the first start (optional)

After writing, the card shows up on your computer as a drive called
**bootfs**. It holds `outpost.conf`, the settings for the first start.
Remove the `#` in front of a line to use it. Everything has a default, so
you can skip this.

| Setting | Default | What it does |
|---|---|---|
| `MODULES` | `maps,knowledge,network` | The modules to install. |
| `DATA_DIR` | the card | Where the data goes (e.g. a USB SSD mounted at boot). |
| `PORT` | `8080` | The web app's port. |
| `WIFI_COUNTRY` | Imager's | The Wi-Fi country (two letters, e.g. `CH`): which channels the Wi-Fi may use. Without one the Pi uses only the channels allowed everywhere until you choose it in the setup ([Choose the Wi-Fi](#choose-the-wi-fi)). |
| `HOTSPOT` | `on` | The first start opens the Pi's own Wi-Fi, for the setup. `off`: no hotspot at all (a Pi on a cable). |
| `HOTSPOT_SSID` / `HOTSPOT_PASSWORD` | `Outpost` / none | The hotspot's name and password. Without a password the hotspot starts **open** until you choose one, the first of Home's first steps ([Choose the Wi-Fi](#choose-the-wi-fi)); without the Network module a random one is made instead. |
| `HOTSPOT_NAME` | `outpost` | Devices on the hotspot open `http://<name>.local`. |
| `PORTAL` | `popup` | Phones joining the hotspot show Outpost by themselves (`popup`), stay quiet (`quiet`) or nothing (`off`). |
| `POWER_SAVE` | `on` | Power saving: Bluetooth and services Outpost doesn't use off, the screen dark after 10 minutes without input, a USB hard disk spinning down after 20 idle minutes. `off`: none of it. See [Power](../04-operations/06-power.md). |
| `LEDS` | `on` | `off`: the activity and power LEDs stay dark. |
| `SSH` | `on` | SSH on from the first start, for the account set in Imager (also when the install fails). `off`: as Imager set it. Give that account a strong password or an SSH key: anyone on the hotspot can try to log in. |
| `WIFI_SSID` / `WIFI_PASSWORD` | none | Your Wi-Fi, offered with its password in the [Wi-Fi settings](#choose-the-wi-fi). Not joined before. |
| `WIFI_IFACE` | `wlan0` | The interface the first start opens the hotspot on. |

The passwords are removed from `outpost.conf` once the first start has
used them.

## The first start

Put the card in the Pi and switch it on. The first start takes a few
minutes. A screen connected to the Pi shows the progress. Outpost then:

1. looks for the Wi-Fi networks nearby, then **opens the hotspot** right
   away (unless `HOTSPOT=off`), with its name and captive portal, even
   when the Pi knows a Wi-Fi (from Imager or `WIFI_SSID`): this way you
   always find it the same way, also while the install runs or when it
   failed, and the Wi-Fi settings in the app decide what the Wi-Fi does
   from then on ([Choose the Wi-Fi](#choose-the-wi-fi)),
2. installs itself (the same steps as `./install.sh`, without questions:
   [Install](01-install.md)), and the Network module's helper,
3. starts, and from then on starts by itself at every boot. Until the
   Wi-Fi is chosen, every start opens the hotspot again.

Then it writes **how to open Outpost** to `outpost-setup.txt` on the boot
partition, and shows the same before the login prompt on a screen:

- the hotspot's name, and whether it is open (or its password, when it
  made a random one),
- the addresses, e.g. `http://outpost.local` on the hotspot.

On the screen it also shows a **QR code for the hotspot** while the
hotspot runs: scan it with a phone's camera to join the hotspot without
typing anything.

**No screen is needed.** The hotspot (`Outpost`) starts without a
password, so any phone or laptop joins it; it shows Outpost by itself, or
open `http://outpost.local`. Create the admin account there, as described
in [Install](01-install.md#first-start): no code is asked for, so whoever
opens Outpost first becomes its admin. Do it as soon as the Pi is up
(about ten minutes after switching it on). Home then lists the **first
steps**; the first one is the hotspot's password
([Choose the Wi-Fi](#choose-the-wi-fi)): until you set it, anyone nearby
can join the hotspot. To skip the open hotspot, set
`HOTSPOT_PASSWORD` in `outpost.conf` before the first start.

## Choose the Wi-Fi

After the admin account, Home shows the **first steps** for admins, the
Wi-Fi first: **Set up the Wi-Fi and the hotspot password** opens the
**Wi-Fi** card on the Network screen (with the Network module, the
default). Nothing blocks the app meanwhile, but do it first: the hotspot
stays open until then. While it is open, the card asks for the **hotspot
password** (8 to 63 characters, shown as you type it) and can't be
applied without one. The hotspot then restarts with it, so join it again
with the new password and reload the page. The same field changes it
later (empty keeps it). The step is ticked once the settings applied and
the hotspot has a password. The card also asks for the **Wi-Fi country**,
where the Pi is used: it decides which channels and how much power the
Wi-Fi may use, and the law requires it. It shows the one set in
`outpost.conf` or Imager, else the country of your browser's language
settings. Then the mode:

- **Hotspot**: the Pi runs its own Wi-Fi (the one you are on), at every
  start. With two Wi-Fi interfaces, choose which one runs it, and switch
  on **Also join a Wi-Fi** to let the other one join your Wi-Fi too.
- **Wi-Fi network**: the Pi joins your Wi-Fi, with its name and password.
  The list shows the networks seen nearby (**Look again** searches
  again); an empty password takes the one the Pi saved for that Wi-Fi
  (from Imager or `WIFI_SSID`), else it is an open network.

The Pi has one Wi-Fi interface (`wlan0`); a USB Wi-Fi stick adds a second
one, so the Pi can keep the hotspot and join your Wi-Fi at the same time.

| Your choice | What happens |
|---|---|
| Hotspot on `wlan0` | Nothing changes; the hotspot opens at every start. |
| Hotspot on `wlan0`, also join with `wlan1` | The hotspot stays; `wlan1` joins your Wi-Fi. Outpost is also at `http://<hostname>.local:8080` there. |
| Wi-Fi network with `wlan0` | The hotspot closes and the Pi joins your Wi-Fi: join it with your device too and open `http://<hostname>.local:8080`. When your Wi-Fi is out of range at a start, the Pi opens the hotspot again. |

The screen says beforehand what happens to your device's connection. If
the Pi can't join your Wi-Fi (wrong password, out of range), it puts the
previous settings back within about a minute: join the hotspot again and
the card shows what went wrong.

Change the Wi-Fi any time later on the same card
(admins): hotspot or Wi-Fi network
([Network](../03-modules/10-network.md#wi-fi-hotspot-or-wi-fi-network)).

If the first start fails, `outpost-setup.txt` says so, with the end of the
log (`/var/log/outpost-firstboot.log` on the Pi). It is tried again at the
next start.

## On the Pi

A screen connected to the Pi shows the Outpost banner before the login
prompt, with the addresses to open Outpost and the hotspot. It is written again at every start, so the addresses stay
current. After a login (on the screen or over SSH) the banner comes with a
short status: whether Outpost runs, its addresses, the hotspot, and what
setup is still due. While the hotspot runs, both show its QR code.

Anyone who can see the screen can read the note before the login. Where
others can see it, switch it off on the **System** screen (**The Pi's
screen**, admins): the screen then shows the login prompt alone, within
seconds. The status after a login stays (it needs the Pi's login).
`outpost-setup.txt` on the boot partition is still written.

To show your own banner, put a text file named `outpost-banner.txt` on the
card's boot partition (**bootfs**), e.g. the outpost's name and who to
call. It replaces the Outpost logo from the next start on (at most 30
lines of 120 characters; a `\` shows as `/` before the login prompt).

Outpost runs as its own account, `outpost`, without a login. It is in
`/home/outpost/outpost` and its data in `/home/outpost/outpost/data`
(or `DATA_DIR`). It runs [without containers](01-install.md#without-containers).

Log in with the account you set in Imager and use the `outpost` command
(it asks for `sudo`). It runs Outpost's scripts as the `outpost` account:

```sh
outpost status                  # ./manage.sh status
outpost logs
outpost users reset-password NAME
outpost install                 # ./install.sh: add or remove modules, move the data
outpost update                  # ./update.sh: the newest release (needs internet)
outpost start | stop            # all of Outpost
outpost setup                   # how to open Outpost (outpost-setup.txt)
outpost help
```

Everything else from [Everyday commands](../04-operations/01-everyday-commands.md)
works the same way: `outpost <command>` instead of `./manage.sh <command>`.

## What is on the image

- Raspberry Pi OS Lite (64-bit), with the packages the install and the
  host helpers would otherwise download (git, iw, nftables, avahi, ...).
- Outpost at the release's commit, as a Git clone (so `outpost update`
  works later), already built, with its own Node.js and the modules' tools
  (pmtiles, kiwix-serve).
- The map fonts and sprites, so maps show their labels without internet.

Not on the image: map regions and books (download them on a Pi with
internet, or copy them from another outpost with
[Sync](../03-modules/15-sync.md)), and anything that is per device. Every
device creates its own accounts, certificate authority and identity at
its first start, so two Pis written from the same image are two different
outposts.

Building the image yourself: `image/README.md` in the project
(`image/build-local.sh` builds it from your checkout, on Linux or on a Mac
with Podman).
