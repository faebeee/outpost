# Power

An outpost often runs on a power bank, a battery or a solar panel. Two
things keep its power use low: what Outpost itself does while nobody uses
it, and power saving on the Pi.

## What Outpost does by itself

Nothing to set up; the settings are in `.env` (see
[Settings](../05-reference/01-settings.md)).

- **Measurements:** the Pi is sampled every 15 seconds
  (`SAMPLE_IDLE_INTERVAL_MS`), every 2 seconds only while the System
  screen is open somewhere and visible (`SAMPLE_INTERVAL_MS`). The list of
  containers and connections is read every minute, every 5 seconds only
  while the System screen is open.
- **Internet check:** every minute while the Pi is online. Offline the
  checks spread out (1, 2, 4, 8, then every 15 minutes), and a new network
  connection (a cable, a joined Wi-Fi) is checked at once.
- **Nearby outposts** ([Sync](../03-modules/15-sync.md)): this outpost
  asks the network for others every minute while the Sync screen is open
  or a device with automatic sync is paired, otherwise every 15 minutes.
  Each question reaches every phone on the hotspot.
- **Browsers:** the screens get changes pushed instead of asking every few
  seconds (the module list, the board, notes, supplies), and a hidden tab
  asks nothing. The status strip asks every 15 seconds.
- **The memory card:** the 24-hour history is saved every 15 minutes (and
  when Outpost stops).

## Power saving on the Pi

`host/power-save` switches off what a Pi without a screen doesn't need.
The Outpost OS image installs it at the first start (`POWER_SAVE=off` in
`outpost.conf` leaves it out); on another installation:

```bash
sudo host/power-save/install-power-save.sh
```

| What | Default | Option |
|---|---|---|
| Bluetooth (radio and services) | off | `--bluetooth on` |
| ModemManager and triggerhappy | off | `--services on` |
| Activity and power LEDs | on | `--leds off` |
| Screen dark after | 10 minutes without input | `--screen-blank MINUTES` (`0`: never) |
| A USB hard disk stops after | 20 idle minutes | `--disk-spindown MINUTES` (`0`: never) |

Run it again with an option to change one setting; the others stay. It
changes nothing permanent: `sudo host/power-save/uninstall-power-save.sh`
puts everything back. The Wi-Fi stays fully awake: the hotspot needs it.

A hard disk only rests if nothing uses it: keep `CORE_DATA_DIR` on the
memory card and put maps, books and files on the disk (see
[Storage](../02-installation/02-storage.md)).

## What else helps

- **A Pi 4 or 5 without a fan** at a steady low load uses less than one
  with a fan running; a case that cools passively is worth it.
- **The Assistant** (Ollama) uses a lot of power while it answers, and its
  model stays in memory for `ASSISTANT_KEEP_ALIVE` (10 minutes) after.
  Set it to `0` on a battery: each question then loads the model again.
- **Stop modules you don't need** with `./manage.sh stop <module>`, and
  turn off features nobody uses on [Config](../03-modules/21-config.md).
