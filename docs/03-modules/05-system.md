# System

System shows the health of the Pi itself: temperature, power, CPU, memory,
storage, network, the containers of Outpost and the network connections.
It is part of core, so it is always on. Open it with System in the module
nav (`/system`). Only admins can open it (see [Users and login](14-users.md#admins-and-users)).

The header shows the Pi's hostname. The context line shows the model, the
operating system, how Outpost runs (`Podman` or `Docker` in a container,
`Process mode` without containers, `Development` from a checkout) and the
uptime. Values refresh every 2 seconds while this screen is open
(`SAMPLE_INTERVAL_MS`); with no System screen open anywhere the Pi is
sampled every 15 seconds (`SAMPLE_IDLE_INTERVAL_MS`), which is what the
status strip and Home show. Containers and connections refresh every 5
seconds while this screen is open, else every minute. See
[Power](../04-operations/06-power.md).

## Status and banners

The status strip at the top is the same on every screen, not only here: the
link to core (`CORE · LIVE`), the Pi's vitals, updated every 5 seconds, and
the UTC time.

| Item | What it shows | Amber | Red |
|---|---|---|---|
| `TEMP` | CPU temperature | from 70 °C | from 80 °C |
| `VOLT` | Input voltage of the power supply (`VCORE` on a Pi without that reading) | below 4.85 V | below 4.75 V, or under-voltage right now |
| `CPU` | CPU usage, all cores | from 80 % | from 90 % |
| `MEM` | Memory in use | from 80 % | from 90 % |
| `DISK` | Used and total size of the system disk | from 80 % full | from 90 % full |

On a phone they get a second line under the link; on a very narrow screen
the last ones are left out. They disappear while core does not answer,
rather than showing old values.

If this screen loses its live feed, a banner says so and shows the age of
the last reading.

Above the cards, banners sum up the state:

- `All systems normal`: nothing to do.
- `Attention needed` (red, pinned at the top): under-voltage right now,
  CPU throttled, a critical temperature or voltage, or a disk 95% full.
- `Check your Pi` (amber): for example a high temperature, a low voltage,
  a disk 90% full, USB over-current, or an unhealthy or stopped container.
- `Power problems since boot`: the firmware recorded under-voltage,
  throttling or frequency capping earlier, even if it is fine now.

## Key readings

Four large readouts at the top: CPU TEMP, input voltage (INPUT 5 V), CPU
USAGE and MEMORY. The one that needs the most attention gets corner
brackets.

| Reading | Normal | Elevated | High | Critical |
|---|---|---|---|---|
| CPU temperature | below 70 °C | from 70 °C | from 80 °C | from 85 °C |
| Input voltage | above 4.85 V | 4.85 V or less | 4.75 V or less | 4.65 V or less |
| CPU and memory use | below 80% | from 80% | from 90% | from 95% |

A Pi throttles itself when it is too hot or the power supply is too weak.
Low voltage can cause crashes and make USB drives such as an SSD drop out:
use a power supply that is strong enough for the Pi and everything plugged
into it.

## Cards

| Card | What it shows |
|---|---|
| Temperature | Other temperature sensors, the fan speed (or `not detected`), whether the soft temperature limit is active, and a chart of the CPU temperature |
| Power | Input and core voltage, board power in watts, the maximum current the power supply offers (`not 5 A` means a weaker supply), the USB current limit, USB over-current, and a voltage chart. PMIC RAILS opens the voltage and current of each power rail |
| Throttle flags | The firmware's four flags (under-voltage, CPU throttled, frequency capped, soft temperature limit), each `NO` or `ACTIVE` now and `NO` or `SEEN` since boot |
| CPU | Use and frequency per core, load average over 1, 5 and 15 minutes, maximum frequency, and a usage chart |
| Memory | Used, available and total memory, swap, and a usage chart |
| Storage | Every disk (SD card, SSD, boot partition) with a fill bar, free space, device and file system. `NEARLY FULL` from 90%, `FULL` from 95%. Also disk read and write speed |
| Network | Download and upload speed per interface, the Wi-Fi signal (in dBm and percent), the Pi's IP addresses, and a throughput chart |
| Apps and containers | Every container on the Pi: module, state, health, path or ports, uptime, CPU, memory and image |
| Connections | Open ports and active network connections |
| System | Hostname, model, OS, kernel, architecture, how Outpost runs (container and its engine, process mode or development), uptime, processes and the time of the last reading |
| Version | The installed version, the newest release, when the update check last reached GitHub and its last error. CHECK NOW asks at once; WHAT'S NEW shows the release notes; INSTALL installs a newer release, with its progress and output. See [Updating](../04-operations/02-updating.md#the-update-banner) |
| Power events | When under-voltage, throttling, frequency capping or the soft temperature limit started and ended: the latest 5, newest first. ALL opens a window with every recorded event (up to 200) |

Values the Pi cannot measure show `--` or `n/a`. Voltage and throttle
readings need the Pi's firmware tool (`vcgencmd`); on other hardware they
show as unavailable.

### Badge states

The optional modules (Maps, Library, Network) show these badges in the status bar on [Home](01-home.md#status-bar) and on a module's screen when it is not running.

| Badge | Colour | Meaning | What to do |
|---|---|---|---|
| `RUNNING` | Green | The module runs | Nothing |
| `STARTING` | Amber, striped | Core is starting it, or its health check has not passed yet | Wait a few seconds |
| `STOPPING` | Amber, striped | Core is stopping it | Wait |
| `OFF` | Grey | Stopped on purpose | Press START on its screen if you need it |
| `STOPPED` | Red | Started, but not running. Its screen shows the error | Check [Logs](06-logs.md), then press START on its screen |
| `UNHEALTHY` | Red | Running, but its health check fails | Check [Logs](06-logs.md) |
| `NO CONTAINER` | Red | Installed, but its container is missing | Run `./start.sh` on the Pi |
| `NOT CONFIGURED` | Amber | A setting the module needs (its `requires` in the manifest) is still empty | Run `./install.sh` on the Pi |
| `NOT INSTALLED` | Grey | Not chosen during installation | Run `./install.sh` on the Pi and select it |

### Starting and stopping modules

An installed optional module (Maps, Library, Network) runs until it is
stopped. To stop one you don't need, run `./manage.sh stop <module>` on
the Pi. A stopped module's screen says so and offers START; `./manage.sh
start <module>` does the same. See
[Everyday commands](../04-operations/01-everyday-commands.md).

The choice is stored on the Pi: a stopped module stays stopped after a
restart of the Pi or of Outpost until it is started again; every other
module is started again when the Pi boots. Stopping a module never deletes
its data: map regions, library books and saved places stay on disk.

To add or remove a module, run `./install.sh` on the Pi again and change
your choice (see [Install](../02-installation/01-install.md)). Files,
Board, Supplies, Notes, Missions and Chat are turned on and off on
[Config](21-config.md).

Only admins can start modules (see
[Users and login](14-users.md#admins-and-users)); a user sees `Ask an
admin to start it` on the module's screen.

### Apps and containers

The state badge is green for running, amber for paused or stopping and red
for exited or stopped (with the exit code). A second badge shows the health
check: healthy, starting or unhealthy. Rows of Outpost modules link to
their screen.

Optional modules have START and STOP buttons. STOP asks for a second press
(CONFIRM STOP within 4 seconds). Core's own row says `This app`. This works
like `./manage.sh start|stop`, and only admins can use the
buttons.

### Connections

Four counters: ESTABLISHED connections, REMOTE HOSTS, ports OPEN TO LAN and
connections in TIME-WAIT. Below are the LISTENING PORTS (port, address and
service) and the ACTIVE CONNECTIONS (direction, remote address, local port
and service). Connections inside the Pi (loopback) are hidden; tick
SHOW LOOPBACK to see them. Use this card to check that only the ports you
expect are open to the network.

## History: 15 min and 24 h

The 15 MIN and 24 H buttons in the header switch every chart between the
last 15 minutes and the last 24 hours. The 24 hour charts have one point
per minute. The voltage chart keeps the lowest value of each minute, so
short dips stay visible. The 24 hour history and the power events are
stored on the Pi and survive a restart. Your choice of range is kept in
this browser.
