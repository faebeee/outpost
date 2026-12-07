# Power saving (host-level)

Saves power on a headless Raspberry Pi running Outpost, for setups on a
battery or solar panel. Nothing of Outpost depends on it. Runtime
settings only: nothing in `config.txt`, no reboot. Applied at once and at
every boot by `outpost-power-save.service`. Every change is noted in
`/var/lib/outpost-power-save/`, so the uninstaller puts back exactly what
it changed.

| Setting | Default | What it does |
|---|---|---|
| `BLUETOOTH` | `off` | Blocks the Bluetooth radio (`rfkill`) and stops `bluetooth.service` and `hciuart.service`. Outpost doesn't use Bluetooth. |
| `SERVICES` | `off` | Stops `ModemManager` (a mobile modem's manager) and `triggerhappy` (a keyboard's hotkeys). |
| `LEDS` | `on` | `off`: the activity and power LEDs stay dark (you no longer see at a glance that the Pi runs). |
| `SCREEN_BLANK` | `10` | The console screen goes dark after this many minutes without input (`setterm`); `0`: never. |
| `DISK_SPINDOWN` | `20` | A spinning USB hard disk stops after this many idle minutes (`hdparm -S`, also for a disk plugged in later, through a udev rule); `0`: never. Some USB adapters don't pass it on; then the disk keeps its own timer. SSDs don't spin. |

Only units that were enabled or running are stopped, and only those come
back on uninstall. The Wi-Fi's power saving is left alone: the hotspot
needs the radio awake.

## Install

```bash
sudo host/power-save/install-power-save.sh                    # the defaults
sudo host/power-save/install-power-save.sh --leds off          # also the LEDs
sudo host/power-save/install-power-save.sh --disk-spindown 0   # disks keep spinning
```

Options: `--bluetooth on|off`, `--services on|off`, `--leds on|off`,
`--screen-blank MINUTES`, `--disk-spindown MINUTES`. Re-run it to change
one; the others keep their current values. `hdparm` is installed if
missing (it is on the Outpost OS image). The Outpost OS image installs it
at the first start unless `POWER_SAVE=off` in `outpost.conf`.

A spinning disk only rests if nothing reads or writes it: keep
`CORE_DATA_DIR` (accounts, logs, history: written every few minutes) on
the SD card and put only maps, books and files on the disk.

## Remove

```bash
sudo host/power-save/uninstall-power-save.sh
```

Starts again what it stopped, unblocks the Bluetooth radio if it blocked
it, puts the LEDs back, stops screen blanking, and removes the script,
the service, the udev rule and `/etc/outpost-power-save.env`. A disk keeps
its spin-down time until it is next powered off. `hdparm` stays.

## Files

| Installed | From |
|---|---|
| `/usr/local/bin/outpost-power-save.sh` | `outpost-power-save.sh` (`apply`, `restore`, `disk DEVICE`) |
| `/etc/systemd/system/outpost-power-save.service` | `outpost-power-save.service` |
| `/etc/udev/rules.d/90-outpost-power-save.rules` | `90-outpost-power-save.rules` |
| `/etc/outpost-power-save.env` | written by the installer |
| `/var/lib/outpost-power-save/` | what `apply` changed |
