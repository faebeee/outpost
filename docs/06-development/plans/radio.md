# Plan: Radio module, RTL-SDR receiver

> **Status (2026-12-13):** not started. Rewritten for the one-app layout:
> Radio is a module served by core (`apps/radio/module.json`, domain
> `radio`), not an app with its own container and port.

## What it is

A radio receiver on the Pi: anyone on Outpost can listen to broadcast and
local radio traffic in the browser. In an outage, what's worth receiving
(Switzerland as the example):

- **Official broadcasts:** DAB+ and the remaining FM stations, including
  the federal emergency radio (IBBS) that authorities use in a crisis.
  Frequencies are regional: admins enter them as presets. Never hard-code
  them in the repo.
- **PMR446:** licence-free walkie-talkies, what neighbours and helpers will
  actually use. 16 channels, 446.00625 to 446.19375 MHz, 12.5 kHz steps.
- **Amateur radio** 2 m / 70 cm repeaters, if there's local activity.
- Later: weather satellite images (Meteor-M LRPT). The NOAA APT
  satellites were retired in 2025, so older tutorials are out of date.

Receive only. Nothing here transmits.

One dongle tunes one band (about 2.4 MHz wide) at a time, so every
listener shares one tuning. The screen must make that obvious, and
changing it is an admin's (or a setting that lets every account tune).

## Hardware

- **RTL-SDR Blog V4** (or V3). The V4 needs the `rtl-sdr-blog` driver
  fork; Debian's `librtlsdr` doesn't support it.
- Antenna: the telescopic dipole from the kit is enough for FM, DAB+ and
  PMR nearby; a vertical for 446 MHz improves PMR range.
- A powered USB hub (the dongle draws about 300 mA and gets warm).

## Architecture

**Preferred: core runs the receiver as a child process**, like the
Library's `kiwix-serve` ("Adding a module" in `AGENTS.md`):

- `rtl_fm` (FM, NFM, AM) or `welle-cli` (DAB+) spawned by domain `radio`
  with an argument list (`spawn`, never a shell), supervised and attached
  with `ModulesService.attach()`. Its audio goes through `ffmpeg` to a
  compressed stream that core fans out to every listener at
  `/svc/radio/stream` (read only, behind the login like every `/svc/`
  path).
- The tools in the `tools` stage of `apps/core/Dockerfile` (pinned and
  checksummed per architecture, the V4 driver fork built there) and in
  `tools.lock` for process mode, with `MODULE_BINS` entries.
- The dongle: `devices:` on core's service from `RADIO_DEVICE` (or the USB
  bus), like `VCIO_DEVICE`; `RADIO_DEVICE` in `requires`, set by
  `radio_configure` when a dongle is found.

**Fallback: OpenWebRX+** (pinned image) as a module with a container of
its own ("With a container of its own" in `AGENTS.md`), passed through at
`/svc/radio/`. It has a waterfall, many modes and satellite decoding, but
it is heavy for a Pi and brings its own login and UI. Choose it only if
the spike (R0) shows the own receiver can't do a must-have.

Either way:

- **Host setup** by a root helper, `host/radio/` with its installer and
  uninstaller (queued with `root_task` by `radio_configure`, installed by
  `host_helpers` on the OS image): `/etc/modprobe.d/outpost-radio.conf`
  blacklisting `dvb_usb_rtl28xxu` (else the kernel's DVB-T driver takes
  the dongle) and a udev rule giving the Outpost account access to the
  dongle's USB IDs.
- **Presets** in `RADIO_DATA_DIR/presets.json` (a `JsonFile` with a
  count limit), seeded with PMR446 channels 1 to 16; local FM, DAB+ and
  IBBS stations added by admins on Setup > Radio (the data of a module
  is an admin's, see "The data of the modules").
- **Recordings** (R3) in `RADIO_RECORDINGS_DIR`, `largeData`, with a size
  cap (`RADIO_RECORDINGS_MAX_GB`): the one folder that grows.

## `.env` variables

| Var | Default | Notes |
|---|---|---|
| `RADIO_DATA_DIR` | `./data/radio` | Presets, settings |
| `RADIO_RECORDINGS_DIR` | `./data/radio-recordings` | Grows; on the drive with the other large data |
| `RADIO_RECORDINGS_MAX_GB` | `5` | Oldest deleted first, recordings only |
| `RADIO_DEVICE` | | Set by `radio_configure` when a dongle is found |
| `RADIO_PORT` | | Only with the OpenWebRX+ fallback |

## Sessions

### R0: Host prep and spike

**Goal:** the dongle works on the Pi, from core's container and in
process mode, and the architecture is confirmed.

- [ ] Blacklist `dvb_usb_rtl28xxu`, the udev rule; `rtl_test` with a
  V4-capable driver, in a container and on the host.
- [ ] `rtl_fm | ffmpeg` and `welle-cli` on the Pi: CPU and temperature
  (System screen) with 1 and 5 listeners on FM, NFM and DAB+; unplugging
  the dongle while it plays.
- [ ] Write the measurements and the decision into this file, and adjust
  R1 to R4 if it is the fallback.

**Done when:** a local FM or DAB+ station and a PMR446 walkie-talkie are
heard in the browser on a phone.

### R1: The module

- [ ] `apps/radio/module.json` and README, `lib/modules/radio.sh`
  (`radio_configure`: find the dongle, queue `host/radio`), the domain
  with the supervised receiver, `/svc/radio/stream`, its folders and tools
  (steps 1 to 5 and 8 of "Adding a module").
- [ ] `host/radio/install-radio.sh` and `uninstall-radio.sh`, in
  `host_helpers` of the OS image.
- [ ] The screen: what's playing, the presets, play and stop, the shared
  tuning ("everyone hears this station"), translated in the four
  languages.

**Done when:** `./install.sh` on a fresh Pi with the dongle plugged in
ends with a working Radio screen, and the uninstaller removes the
blacklist and the udev rule.

### R2: Presets for an emergency

- [ ] Seed the PMR446 channels and the amateur 2 m/70 cm calling
  frequencies.
- [ ] Setup > Radio: admins add, edit and remove local FM, DAB+ and IBBS
  stations; a card on the Setup overview.
- [ ] A one-tap "official broadcast" preset at the top of the screen.
- [ ] `docs/03-modules/`: what you can hear, that it's receive only, the
  PMR446 channel table; rows in the module tables.

**Done when:** a non-technical person finds and plays the emergency
broadcast in under a minute.

### R3: Recording (optional)

- [ ] Record a preset for N minutes, and an optional schedule (e.g. the
  hourly news), kept by core, not a timer on the host.
- [ ] The size cap enforced; recordings listed and played on the screen;
  deleting them is an admin's.

**Done when:** a scheduled recording appears and old ones are pruned at
the cap without touching other files.

### R4: Satellites (optional)

- [ ] Meteor-M LRPT images via SatDump: needs a V-dipole or QFH antenna
  outdoors and a pass schedule; images shown on the Radio screen or added
  to Files.

**Done when:** a received image shows up without anyone at the Pi.
