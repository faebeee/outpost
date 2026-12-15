# Changelog

What changed in each version of Outpost, newest first. The version you run
is shown at the bottom of the Info module's contents and by
`./update.sh --check`. How versions are made is described in
[Releases](06-development/10-releases.md).

Each version lists its changes under **Added**, **Changed**, **Fixed** and
**Removed**. Changes that are done but not released yet are collected
under **Unreleased**.

## Unreleased

Nothing yet.

## 0.25.0 (2026-12-15)

### Added

- Many more books to choose in Setup > Library: more medical books (MDWiki, Medicine LibreTexts, the Borden Institute's textbooks, Gutenberg's medicine books, WikiMed in German, French and Italian), gardening and food storage, repair and off-grid know-how (Appropedia, energypedia, home improvement, car and bicycle repair, iFixit in German, French and Italian), US Army field manuals, and three new topics: Radio / Electronics, Learning / Science (open textbooks, Wikibooks, Vikidia) and Literature (Wikisource, Project Gutenberg). General reference now offers the whole Wikipedia, its best articles, Wiktionary and Wikivoyage in English, German, French and Italian.
- **Mesh**: text messages over a LoRa radio plugged into the Pi by USB, with Meshtastic or MeshCore firmware. Every account reads and writes the radio's channels and direct messages to other nodes, sees whether a message was delivered, and the list of nodes heard (signal, hops, battery, position). Messages go out under the radio's name; admins see which account sent each one. At most 6 messages a minute leave the Pi (`MESH_SEND_PER_MINUTE`). To use it, plug the radio in, run `./install.sh` and tick Mesh. A radio with a GPS (or a fixed position set on it) gives the outpost its position: a mark on Maps and Home's map, and where Maps' locate button goes when the browser can't tell where you are (`GET /api/location`). Nodes that share their position appear on Maps (a layer with its own button; faded when not heard for two hours), with a button to write to them. Radio statistics (Mesh > Radio): how busy the channel is, the radio's own airtime, battery, packet counters and the USB link, with a **Mesh radio** check on the Diagnostics screen that warns about a busy channel, too much airtime, a low battery or many corrupt packets. Commands: `./manage.sh mesh status|nodes|send`. Outpost starts even when the radio isn't plugged in; Mesh then shows it as disconnected and connects within seconds once it is plugged in (or at once with **Check again**), without a restart.

### Changed

- Outpost is now free software under the GNU General Public License, version 3 (`LICENSE`).

## 0.24.0 (2026-12-15)

### Removed

- The Outpost OS image (the ready-made card for a Raspberry Pi) is no longer built or attached to releases. To set up a new Pi, write Raspberry Pi OS Lite (64-bit) with Raspberry Pi Imager (with SSH on), log in and run the one-line install: see Installation > Install > Prepare the Raspberry Pi. A Pi already set up with the image keeps working and updating with `sudo outpost update`. The System screen's setting for the note before the console login, which only did something on the image, is gone; the note stays on there.

## 0.23.0 (2026-12-13)

### Added

- **A name for your outpost**: Config > Name (admins). The name shows on the login screen, as Home's title, in the browser tab, in the terminal app, and on other outposts in Sync, the list of outposts found on the network and on board posts that came from yours. It used to be settable only on the Sync screen; until you set one it stays the Pi's host name.

### Changed

- **Network is rebuilt around the Pi's interfaces.** The screen lists every interface (Wi-Fi and cable; cables are shown only), and each Wi-Fi interface has its own page where an admin gives it one job: **join a Wi-Fi network** or **run a hotspot** (name and password). With two Wi-Fi interfaces (e.g. a USB stick) one runs the hotspot while the other joins your Wi-Fi. Jobs are kept across restarts; a change that fails or would leave the Pi without any connection is undone. When the Pi has no connection at all a minute after a start, it opens a **rescue hotspot**, so it can always be reached. The Wi-Fi country stays on the Network screen. The Admin > Network section of `./manage.sh tui` works the same way.
- A new root helper, `host/wifi`, does this. Its first install takes over the old hotspot settings (`/etc/hotspot-fallback.env`: the hotspot and the Wi-Fi joined become profiles of the new helper, the hotspot's name and password the rescue hotspot's) and removes the helpers it replaces, `host/hotspot-pi` and `host/network-guard`.
- Action needed: with the Network module on an install that is not the Outpost OS image, run `./manage.sh network install-helper` (or `./install.sh`) once after updating: until then the Network screen can't change the Wi-Fi (an update with `--yes` doesn't ask for sudo). The Outpost OS image does it by itself.
- Outpost OS image: the hotspot no longer starts open. It gets `HOTSPOT_PASSWORD` from `outpost.conf`, else a made-up password written to `outpost-setup.txt` and shown with the QR code on the Pi's screen. `HOTSPOT=on` gives `WIFI_IFACE` the hotspot job, `WIFI_SSID` is joined on a second Wi-Fi interface (or on `WIFI_IFACE` with `HOTSPOT=off`).
- The hotspot name (`<name>.local`) and the captive portal follow every hotspot Outpost runs, the rescue hotspot included. `install-hotspot-name.sh` no longer takes `--connection`.

### Removed

- Network's list of devices on the hotspot, their names, and blocking them (with `./manage.sh network clients|block|unblock` and the firewall table `inet outpost_network`). Blocks set before are lifted when the new helper is installed. Their data stays on disk until you run `./manage.sh network cleanup` (it asks first; `--purge` doesn't), which also removes the old helpers where the new one isn't installed. Home's "The hotspot is open" alert is gone with the open hotspot.
- `./manage.sh network hotspot on|off` and `install-guard`: use the Network screen and `./manage.sh network install-helper`. `./install.sh --advanced` no longer asks about the hotspot.
- The settings `NETWORK_IFACE` and `NETWORK_LEASES_PATH`; core's image no longer carries `iw` and `ieee-data`, and process mode no longer asks to install them.

### Fixed

- The documented command to check the Outpost OS image's signature accepts images signed since the project moved to `github.com/faebeee/outpost`; the install commands, links and update check use the new address too (the old one still redirects).

## 0.22.0 (2026-12-11)

### Added
- **Sync shares Translate's languages**: turn on Translate in a paired device's sharing settings (all languages or the ones you choose), or export it in a bundle, and the other outpost gets them without internet. Each file is checked against its checksum like a download from Mozilla; newer models replace older ones, older ones are never taken. The receiving device shows them on its Translate screen as a download while they arrive. Both devices need this version.

## 0.21.1 (2026-12-11)

The release of 0.21.0 stopped before it was published (a failure at the service that logs the images' signatures); 0.21.1 brings the same changes.

### Fixed
- Publishing a release tries the signing of the images, the ready-made build and the OS image again when Sigstore's transparency log fails for a moment, so a short outage there no longer stops a release.

## 0.21.0 (2026-12-11)

### Added
- **Setup** (`/setup`, in the admin bar): the data of the modules in one place, a page for each: map regions (with the one-time setup, unfinished downloads and the map), library books, translation languages, and the Assistant's models (read only). The overview shows what each module has and whether a download runs or needs attention.
- **Translate** (`/translate`): translate text between languages on the Pi, without internet, with Bergamot and the models Firefox uses for its own translations. Admins download languages in Setup > Translate: 57 besides English, among them Arabic, Chinese, French, German, Hindi, Italian, Japanese, Korean, Persian, Russian, Spanish, Turkish and Ukrainian (40 to 140 MB each, both directions to and from English); two other languages are translated through English, and newer models Mozilla publishes show up as an update. A new module: on new installs and the Outpost OS image by default; on an existing install run `./install.sh` and tick Translate.
- A first install asks which features should be on: Files, Board, Supplies, Notes, Missions and Chat, all on by default. These are the same switches as on the Config screen, where admins can change them later; `./install.sh --advanced` asks again.

### Changed
- Map regions, library books and translation languages are downloaded, updated and deleted by admins only, in Setup. Users still read and use them on Maps, Library and Translate, and see a download's progress there; where data is missing, the screen says an admin adds it in Setup. The old address of the book catalog (`/library/catalog`) leads to Setup > Library.

## 0.20.0 (2026-12-09)

### Changed
- The installer asks for your sudo password at most once. What needs root (the Network helpers, the SSH switch, the drive choice in the web app, the start at boot) is listed at the end of the questions and set up after one confirmation; answer no and it prints the command for each to run later.
- Fewer questions on a first install: the drive question only appears when a USB drive is plugged in (and is one question instead of two), the data folder takes its default (re-run `./install.sh` to move it), the drive helper is set up without asking, and the Wi-Fi hotspot is left as it is (switch it in the web app, Network > Wi-Fi, or ask with `./install.sh --advanced`).
- A first install checks before its questions whether it can finish: a 64-bit system, about 2 GB free, and a connection to the server the images come from.
- On a Raspberry Pi, the installer adds your account to the group of the firmware device itself (after the confirmation), so voltage and throttle readings work after the next restart.

## 0.19.0 (2026-12-09)

### Added
- The installer asks first whether maps, books and shared files should go on an external USB drive. Pick one from the list of drives plugged in: it is mounted right away, at every boot and whenever it is plugged in, and those folders go in `outpost` on it. Linux only; nothing changes for installs that are already set up.

### Fixed
- Action needed: on a Pi set up from an Outpost OS image up to 0.18.1, updating stopped with "Could not reach the git remote (no internet?)" although the Pi was online: the image carried its own version's release tag without its signature, and the update refused to replace it. Run `sudo -u outpost git -C /home/outpost/outpost fetch --tags --force` on the Pi once, then `sudo outpost update`. Newer versions take the repository's tags by themselves, say what git answered when a fetch fails, and newer images carry the signed tag.
- The Outpost OS image is built again: 0.18.1's image build stopped when the download server of the Library's tools refused too many requests. The image build keeps its downloads between releases now, and downloads wait longer between attempts.

## 0.18.1 (2026-12-09)

### Changed
- The Storage card (where maps, books and files are kept) moved from the Backup screen to Config, next to the feature switches and SSH. Home's first step links there.

### Fixed
- Moving maps, books and files to a USB drive (Config > Storage) failed with "The new fstab does not verify" whenever the drive wasn't mounted at its folder already: the folder is now made before the check. A Pi set up from the Outpost OS image gets the fix with `sudo outpost update`, any other with `./manage.sh storage setup` after updating.
- The Outpost OS image of 0.18.0 was not built: a check of the image was too strict. 0.18.1 has the image again, with every change of 0.18.0.

## 0.18.0 (2026-12-09)

### Changed
- Outpost OS image: smaller download and less space on the card. The image now carries only the packages Outpost runs with, not the tools that build it (about 300 MB less unpacked).
- Running without containers (the Outpost OS image, `./install.sh --processes`): installs and updates of a release download its ready-made build (about 12 MB, checked against its checksum and, with cosign installed, its signature) instead of downloading the build tools and building on the device for minutes. With local changes, on a fork or with `OUTPOST_BUILD=true` Outpost is built on the device as before.

### Fixed
- With cosign installed, the signature check of the downloaded images failed since the repository was renamed, so the images were built on the device instead (10 to 30 minutes on a Pi). They are checked and downloaded again.

## 0.17.2 (2026-12-09)

### Fixed
- Outpost OS image: the hotspot no longer stays off for good when the Pi loses power while its settings are written (`/etc/hotspot-fallback.env` could come back empty, and the hotspot then refused to start). The settings are now written so a power cut leaves the old or the new ones, and an empty settings file is written again at the next start: the hotspot opens again without a password and Home asks for one, so set the Wi-Fi again on the Network screen. A Pi set up from an older image gets it with `sudo outpost update`.

## 0.17.1 (2026-12-09)

### Fixed
- The project's script checks pass again: a word in the storage helper (`host/storage`) looked like shell syntax to the checker. The helper works as before; nothing to do on your Outpost.

## 0.17.0 (2026-12-09)

### Added

- Storage: right after the first admin account is made, Outpost asks where
  maps, books and shared files should go: the Pi's SD card or a USB drive
  (an SSD is best). Later the same choice is on the Backup screen's new
  Storage card, and Home's first steps remind admins until it is made.
  Outpost mounts the drive (at every boot too), checks the space, moves the
  data and restarts by itself; accounts and settings stay on the Pi. It
  needs a small root helper: the OS image installs it, otherwise
  `./install.sh` offers it on a first install or run `./manage.sh storage
  setup` once. Without a screen: `./install.sh --large-data-dir=DIR`. See
  Storage and SSD under Installation.
- When the storage drive is missing (unplugged, or not mounted at start),
  every screen shows a banner and stays blocked until it is plugged in
  again; Maps, Library and Files stay off meanwhile, so nothing lands on
  the SD card in their place. Outpost restarts by itself once the drive is
  back.

### Changed

- `./install.sh` now stops Outpost while it moves data to another folder,
  and refuses a move that wouldn't fit before copying anything.

### Fixed

- Network: the Wi-Fi settings (hotspot or joining a Wi-Fi) could not be
  saved on a Pi with a UTF-8 locale such as `en_GB.UTF-8` (the Outpost OS
  image): every hotspot password was refused as invalid. Action needed:
  the fix is in a root helper, which an update from the web app can't
  replace. On the OS image update with `sudo outpost update` (or, after
  updating from the web app, run `sudo outpost install --yes`); elsewhere
  re-run `./install.sh` and accept the Network helper.

## 0.16.0 (2026-12-09)

Routes and kinds of places on the map; the Wi-Fi is set up on the Network screen instead of during the first setup.

### Added
- Maps: plan routes. In the new ROUTES tab, draw a route point by point on the map, give it a name, how it is travelled and a note; the panel shows its length, each leg's distance and bearing, and a rough travel time. Every account sees the routes and may change them; whoever drew one (or an admin) deletes it. Export a route as GPX for a phone or GPS device. Routes travel to paired outposts with the maps (both devices need this version).
- Maps: every saved place has a kind: Camp / shelter, Meeting point, Medical, Water, Supplies, Power, Radio / comms, Landing zone, Danger, Blocked route, or a plain Place. Pick it in the place's dialog; the markers, the PLACES list and Home's map show its icon, and the overall search finds places by their kind. Existing places become plain places.

### Changed
- Maps: saved places no longer move when dragged on the map, so panning can't move one by accident. To move a place, open it: its dialog has a small map where you drag the marker or tap the new position, then save.
- The Wi-Fi is no longer part of the first setup: it is neither a full screen after the admin account nor one of Home's **First steps**. Set the hotspot's password and the Wi-Fi to join on the Network screen's **Wi-Fi** card once Outpost runs. While the hotspot is open (the Outpost OS image starts it without a password), Home shows admins `The hotspot is open` under **Needs a look**, which leads there.

## 0.15.1 (2026-12-08)

### Fixed
- Building core's image yourself (`./install.sh --build`, or when no published image fits) retries the downloads of the map and library tools when their server is busy, instead of failing.

## 0.15.0 (2026-12-08)

SSH on from the OS image's first start, so a Pi without a screen can be reached over the network.

### Changed
- The Outpost OS image turns SSH on at its first start, for the account set in Raspberry Pi Imager, so a Pi without a screen can be reached with `ssh <user>@<hostname>.local`, also when the install fails. `SSH=off` in `outpost.conf` leaves SSH as Imager set it. Admins switch it later on the Config screen. Give that account a strong password or an SSH key.

## 0.14.1 (2026-12-08)

### Fixed
- The Wi-Fi step of the setup (and the Network screen's Wi-Fi card) could wait forever after **Apply** and never show what went wrong, when the Pi's clock was off (common without internet, e.g. the Outpost OS image's first start).

## 0.14.0 (2026-12-08)

The Outpost OS image is set up from a phone, without a screen: an open hotspot at first, no setup code, and a hotspot password chosen in the setup.

### Added
- The Wi-Fi settings (the setup's Wi-Fi step and the Network screen, also in the TUI) can set the hotspot's password. The hotspot restarts with it, so devices on it have to join again with the new password.

### Changed
- The Outpost OS image is set up without a screen. Its hotspot starts open, without a password, so any phone can join it and open Outpost. The Wi-Fi step of the setup then requires a password for the hotspot. With `HOTSPOT_PASSWORD` in `outpost.conf` the hotspot starts with that password instead. Without the Network module the hotspot still gets a random password.
- Creating the admin account no longer asks for a setup code: whoever opens Outpost first becomes its admin, so create the account right after installing. `./start.sh` reminds you while no account exists.

### Removed
- `./manage.sh users setup-code` (and `sudo outpost users setup-code` on the OS image): there is no setup code any more.

## 0.13.0 (2026-12-08)

Updates from the browser, the version in the status strip, and SSH on Config. This update itself still goes through `./update.sh` (or `sudo outpost update` on the OS image); the next ones can be installed from the app.

### Added
- Install updates from the browser: admins get **Install now** in the update banner on Home, **Install** on the Version card (System) and `i` in the TUI (Admin > System). The Pi runs `./update.sh` by itself, Outpost restarts and the page follows the progress, shows the update's output and offers a reload. `./install.sh` sets it up (two systemd user units; without containers it also works without systemd, on a Mac for example); `CORE_UPDATE_INSTALL=false` in `.env` turns it off. On the OS image, run `sudo outpost update` once afterwards for the system helpers. See Updating.
- The status strip at the top of every screen shows the installed version of Outpost (`VER`), for every account.

### Changed
- The SSH switch moved from the System screen to Config.
- Config is the first entry of the admin bar.

### Fixed
- The TUI's Admin > System said "just now" for every update check and backup; it shows how long ago again.

## 0.12.0 (2026-12-08)

Outpost in the terminal, SSH switched by admins in the app, and a simpler Library.

### Added
- Outpost in the terminal: `./manage.sh tui` (on the OS image `sudo outpost tui`) opens a text interface over SSH with Home, Board, Chat, Supplies, Missions and Modules. Log in with your account; you can do what it may do in the web app, and the screens update live. It talks to Outpost over HTTPS only, checked against this outpost's own certificate authority. Admins get an Admin screen there: accounts, activity log, network and Wi-Fi settings, sync with other outposts, updates and backups, diagnostics and logs. See Everyday commands.
- The list of logins (Users) names the terminal app's sessions "Outpost TUI (terminal)".
- SSH switch: admins turn SSH on the Pi on and off on the System screen and in the TUI (Admin > System); every switch is in the activity log. It needs a small root helper: on a first install `./install.sh` offers to set it up (and to turn SSH on; `--ssh` without asking), otherwise run `./manage.sh ssh setup` once. `./manage.sh ssh on|off|status` works from the Pi's terminal. The OS image sets it up by itself. See SSH under Installation.

### Changed
- The Library screen is simpler: the search and your books, without the "Works offline" banner and the links to Kiwix's own views. The starter set on Choose books is still there.
- Choose books is easier to use: a filter for the books on this box, the language by name instead of the Kiwix file name, a `WILL DOWNLOAD` badge on what you just ticked, the download's progress in the book's own row, and a count per topic. The apply bar only appears once you change something and shows how much of the free space the downloads take; the starter set hides once the box keeps it, and adding a book by its Kiwix name is behind a button.

### Removed
- The Library's "In an emergency" shortcuts (topics such as CPR or burns that opened an article), which often didn't find the right article. Search the library instead.

## 0.11.0 (2026-12-07)

Chat between the accounts of an outpost, features an admin can turn off, and a tidier admin side: new Config and Backup screens and an admin bar of their own.

### Added
- Chat (`/chat`): the people with an account on this outpost write to each other, in Everyone (a room for every account) or privately from one account to another. Messages arrive live; unread messages are counted on Chat in the module nav, and a short notice shows a new message while you are on another screen. Private conversations are read by their two accounts only, admins included. Admins can delete messages in Everyone. Not shared with other outposts. See the new Chat page under Modules.
- Features can be turned off: admins switch Files, Board, Supplies, Notes, Missions and Chat off and on on the new Config screen (`/config`). A feature turned off is hidden for everyone and left out of Home, search, the Assistant and the other screens; its content is kept and comes back when it is turned on again.

### Changed
- The admin screens (System, Logs, Settings, Config, Backup, Diagnostics, Users, Sync, Network) moved out of the module nav and the phone's menu into an admin bar at the bottom of the screen, shown to admins only.
- Backup and Install on another device moved from the System screen to a new Backup screen (`/backup`, admins only).
- The System screen no longer has the "Modules on this Pi" card. A stopped module is started with START on its own screen; stop one with `./manage.sh stop <module>`. Turning features on and off is on Config.
- Dependencies updated: NestJS 12.6, TanStack Router and Query, Tiptap, MapLibre 6.21, Vite 8.4, TypeScript 6, and the certificate library (`@peculiar/x509` 3). Existing certificates are kept; nothing to do.

### Fixed
- Dialogs taller than the screen (long forms on a phone) scroll their content, while the title and the Save/Cancel buttons stay in view.

## 0.10.0 (2026-12-07)

Encrypted sync between outposts, HTTPS only in browsers, Node.js 26, power saving on the Pi, and a friendlier app: first steps on Home, supplies and missions offline, no lost forms.

### Added
- Power saving for the Pi (`host/power-save`): Bluetooth and services Outpost doesn't use off, the screen dark after 10 minutes, a USB hard disk spinning down when idle, optionally the LEDs off. The Outpost OS image installs it at the first start (`POWER_SAVE` and `LEDS` in `outpost.conf`); elsewhere `sudo host/power-save/install-power-save.sh`, undone by `uninstall-power-save.sh`. See the new Power page under Operations.
- Home: a "First steps" checklist for admins after an install (accounts for the team, phones on HTTPS, a map region, books, supplies, a first backup), ticked off by itself and gone once everything is done; **Hide** removes it on that device.
- Supplies and missions stay readable on an installed app when the Pi is out of reach, like the board and notes.

### Changed
- Action needed: update every outpost you sync with. Sync between outposts is now encrypted: each device trusts only the other's own certificate, handed over right after pairing (vouched for by the pairing secret) or at the first sync of devices paired before, over TLS 1.3. An outpost with an older version, or with `TLS=false`, can't sync with this one until it is updated (it is told so); existing pairings keep working without pairing again.
- Browsers use Outpost over HTTPS only: an `http://` address is sent to `https://`, and plain HTTP no longer reaches the API, live updates or module files from another device. The captive portal's welcome page, the certificate download and the scripts on the Pi keep working over `http://`. `TLS_ONLY=false` in `.env` allows plain HTTP again; `TLS_REDIRECT` is gone. The install summary and the OS image's first-start notes show the `https://` addresses. A login made over `http://` from another device ends the next time the browser comes back (its cookie may have crossed the Wi-Fi unencrypted): log in again over `https://`.
- Outpost runs on Node.js 26 (the current LTS, 26.14.0) instead of 22, in the container image and in process mode (`./update.sh` gets it; the Outpost OS image brings it along). To develop on Outpost you need Node.js 26 or newer.
- Faster on phones: the web app's files go out compressed (brotli or gzip, prepared when it is built: the largest file drops from 1.1 MB to about 260 KB), core's API answers are gzipped, the app's files are cached for good once loaded (each new version has new file names), and Home shows at once while its map loads after it.
- The Pi is sampled every 15 seconds while nobody has the System screen open (`SAMPLE_IDLE_INTERVAL_MS`), every 2 seconds while someone does (`SAMPLE_INTERVAL_MS`): less work for an idle Pi on battery or solar. The status strip shows values up to 15 seconds old.
- Less power while idle: the containers and connections list is read every minute instead of every 5 seconds unless the System screen is open; the internet check spreads out to every 15 minutes while offline (a new network connection is checked at once); looking for nearby outposts happens every 15 minutes unless the Sync screen is open or a device with automatic sync is paired; the 24-hour history is saved every 15 minutes. Browsers get the module list pushed instead of asking every 4 seconds, and the status strip asks every 15 seconds (it notices a lost connection to the Pi within 15 seconds).
- Network is listed with the admin screens in the nav (the bottom of the rail; ADMIN in the phone's menu) instead of with the apps.
- Deleting, unpairing and blocking ask in Outpost's own dialog, in the app's language and with the action in red, instead of the browser's confirmation box.

### Fixed
- A form with something typed in it (a board post, a supply, a mission's waypoint, step, person or checklist item) no longer closes on a tap next to it, Escape or the close button without asking whether to discard the changes.
- A change that fails after you left its screen, or a supply's - and + buttons, now say so in a message instead of failing silently; without a link to the Pi it says "Not saved: no link to the Pi."

## 0.9.1 (2026-12-06)

### Fixed
- Network: the hotspot and a Wi-Fi connection at the same time on two Wi-Fi interfaces (`wlan0` and a USB stick) work reliably. The device list follows the hotspot when it moves to the other interface (it looked switched off before), the Wi-Fi card no longer offers a hotspot on an interface that can't run one (many USB sticks), `./manage.sh network hotspot on wlan1` swaps the two interfaces instead of dropping the Wi-Fi, and in hotspot mode without a second Wi-Fi the Pi no longer tries to join the old Wi-Fi on the hotspot's interface at boot. Update the network helper with `./manage.sh network install-guard` and the hotspot fallback with `sudo host/hotspot-pi/install-hotspot-fallback.sh` (it keeps its settings; the Outpost OS image does both on `outpost update`).

## 0.9.0 (2026-12-06)

The Outpost OS image for the Raspberry Pi, a tactical Home dashboard, alerts on this device, and the Pi's Wi-Fi settings on the Network screen.

### Fixed
- Outpost OS image: Wi-Fi works without a Wi-Fi country. Raspberry Pi OS keeps the Wi-Fi switched off until one is set, so every Wi-Fi interface (a USB stick's too) stayed down and no hotspot opened; the first start and the hotspot fallback now switch it on. The setup in the browser then asks for the country (or set `WIFI_COUNTRY` in `outpost.conf`).
- Outpost OS image: the first start opens the hotspot before it installs Outpost, not at the end, so it is there within a minute of switching the Pi on, while the install runs and also when the install fails (`outpost-setup.txt` says why).

### Added
- System screen: shows how Outpost runs, in a container (Podman or Docker), in process mode (without containers, e.g. the Outpost OS image) or in development, in the context line and the System card.
- Network screen: a Wi-Fi card switches the Pi between its own hotspot and your Wi-Fi network (which interface, the Wi-Fi to join, the Wi-Fi country), any time, not only during the first setup. If the Pi can't join the Wi-Fi, the previous settings come back.
- Outpost OS image: an Outpost banner on the Pi's screen before the login, with the addresses (updated at every start) and the setup code while no account exists, and after every login (also over SSH) with a short status: whether Outpost runs, its addresses, the hotspot and what setup is still due. Put `outpost-banner.txt` on the card's boot partition to show your own. While the hotspot runs, both show a QR code: scan it with a phone's camera to join the hotspot without typing its password. Where others can see the screen, switch the note before the login off on the System screen (The Pi's screen).
- Outpost OS image: the first start always opens the hotspot, even when the Pi knows a Wi-Fi. Right after the admin account, the setup in the browser asks for the Wi-Fi country (the Pi's own, or a guess from the browser's language settings), which Wi-Fi interface runs the hotspot and which joins your Wi-Fi (with its password, from a list of the networks nearby); if the Wi-Fi can't be joined, the previous settings come back. A Wi-Fi from `outpost.conf` or Raspberry Pi Imager is offered there instead of being joined at the first start.
- Hotspot fallback: `HOTSPOT_MODE=always` (the hotspot at every boot, the preferred Wi-Fi on a second interface, `CLIENT_IFACE`) and `hotspot-fallback.sh --apply`; open networks (empty `PREFERRED_PASSWORD`).
- Home is now a tactical dashboard: a status bar with the condition (green, amber, red) and key figures, a map with saved places and the waypoints of open missions, what needs a look (expired or low supplies, water below your target, active and upcoming missions, open needs; for admins also under-voltage, a full disk, heat, memory and modules that should run but don't), the system's health (power, temperature, CPU, memory, disk, internet, modules, the last hour), a log of what happened (posts, missions, notes, supplies, places, power events; for admins also the activity log), and a short view of the board, missions and supplies. Every app is listed in the status bar with its state, the ones that are not running first; the module tiles are gone from Home.
- **Alerts on this device** (account button): a notification when something needs a look appears or gets worse (an expired supply, a new need, a mission under way; for admins also under-voltage, a full disk, heat), while Outpost is open, also in the background. Needs the secure connection (HTTPS).
- Home's log is now a journal of every change as it happens, by whom: deletions, supplies used and restocked, missions started and finished, and what a sync with another outpost brought. Repeated changes (a note saved while typing) are one line with a count.
- Board and Supplies update live on every open screen and on Home, like Notes and Missions.
- **Outpost OS image** for the Raspberry Pi, attached to every release: write it with Raspberry Pi Imager and start the Pi, and Outpost installs itself at the first start **without internet** (Node, the tools, the build, the map fonts and every package are on the image). Optional settings go in `outpost.conf` on the card; the hotspot's password and the setup code end up in `outpost-setup.txt` there. On the Pi, `sudo outpost <command>` runs the scripts. See Installation > Outpost OS image.

### Changed
- Action needed: the Network module is now for admins only. Other accounts no longer see it; to apply the Wi-Fi card, update the network helper with `./manage.sh network install-guard` (the Outpost OS image does this on `outpost update`).
- The Outpost logo: on the login and setup screens, the boot screen, as the app icon (install the app again to see the new icon on a phone's home screen) and on the landing site.
- `update.sh` now checks release signatures: the maintainer's key is in `.github/release-signers`, so updates install only releases signed with it (from the release after this one).
- On a phone the bottom bar shows Home, the apps used most (Board, Maps, Missions; more on a wider screen) and MENU, which opens the other apps, Info and Connect and, for admins, the admin screens. Wide screens keep the rail.
- The on/off switches for modules moved from Home to the System screen (Modules on this Pi, admins only).
- The hotspot fallback (`host/hotspot-pi`) works without a preferred Wi-Fi: with `PREFERRED_SSID` empty it keeps a Wi-Fi connection NetworkManager has of its own (e.g. one set in Raspberry Pi Imager) and opens the hotspot only without one.

## 0.8.0 (2026-12-04)

Backups, four languages, a captive portal on the hotspot and outposts that
find each other on the network.

### Added

- **Nearby outposts**: outposts on the same hotspot or LAN find each other.
  The Sync screen lists them under **Nearby**; **Pair** fills in the
  address, so only the code is left to type. A paired device that moved to
  another address is found there again (after it proved it is the paired
  device), and its card shows **on the network** while it is heard. Uses
  multicast DNS (UDP 5353) next to the system's own; switch it off with
  `SYNC_DISCOVERY=false`. Both devices need this version.

- **Captive portal on the hotspot**: a phone that joins the Pi's hotspot
  shows Outpost's welcome page by itself, like the sign-in page of a hotel
  Wi-Fi, with the address to open in the browser. `http://outpost.local`
  now works without `:8080`. It comes with the hotspot name helper: run
  `./install.sh` and accept its update (sudo), or `./manage.sh network
  portal popup`. `quiet` tells phones they are online without a page, `off`
  switches it off. Only the phones' own online check is redirected; with
  internet on the Pi, phones browse as before. See Network and hotspot.

- **Backup and restore**: the System screen (admins) makes a backup, a zip
  of everything you can't download again: accounts, notes, missions,
  places, board, supplies, sync pairings, the HTTPS certificate and the
  other settings, optionally with the shared files. Restoring one checks
  it, restarts Outpost and keeps the replaced data in the data folder
  (`before-restore-<time>/`). On the Pi: `./manage.sh backup [--files]
  [DEST]` and `./manage.sh restore FILE`. Map regions and books are not
  inside. See Backup and restore.
- **Languages**: the web app speaks English, Deutsch, Français and
  Italiano. Each device picks the language its browser prefers; choose
  another one in the account dialog or on the login screen (kept per
  device). The documentation, the messages from the Pi (errors, check
  results, sync summaries), the diagnostics report and the status strip
  stay in English.

## 0.7.0 (2026-12-03)

### Added

- **Install on another device**: the System screen makes an install
  package, a zip of this Outpost without any data but with what
  installing would download (the core image, or Node.js and the built app
  without containers; the map fonts). Unpack it on a new device and run
  `./install.sh`: no internet needed. Admins only. See Install.
- **Running without containers**: `./install.sh --processes` runs Outpost
  without Podman. Core runs as a plain program with its own Node.js; the
  installer downloads it and the modules' tools (checked against
  `tools.lock`) into `.runtime/` and builds Outpost on the machine. A
  systemd user unit runs it, restarts it after a crash and keeps it to the
  data folders where systemd can. New setting `OUTPOST_RUNTIME`
  (`containers` by default). For machines where Podman can't be
  installed; containers stay the recommended way. See Install.
- **Go to and search**: press `⌘K` (`Ctrl+K`) or tap the magnifier in
  the header to jump to any screen or documentation page, and to search
  saved places, library books, files, board posts, supplies, missions and
  notes at once. Links to a single place (`/maps?place=`), board post
  (`/board?post=`) and supply (`/supplies?item=`) now work too.

### Changed

- The app is called **Outpost** (with a capital O) everywhere: the web
  app, the installed app's name, the documentation and the scripts'
  messages. Technical names stay as they are (`outpost-*` containers,
  `outpost.service`, `~/outpost`, `OUTPOST_*` settings).
- New installs name the hotspot `Outpost` (was `Basecamp-1`) and open at
  `outpost.local` on it (was `basecamp.local`). An existing install keeps
  its names; to switch, set `HOTSPOT_SSID="Outpost"` in
  `/etc/hotspot-fallback.env` and run
  `./manage.sh network hotspot-name outpost`; the new Wi-Fi name starts
  with the next boot, and phones join it once.
- **Maps, Library and Network are part of core**: Outpost is now one
  container. They are still chosen in `./install.sh`, but have no
  container, image or port of their own; core's image carries the tools
  they need (`pmtiles`, `kiwix-serve`, `iw`). Faster updates, less memory,
  less to download. Updating removes the old `outpost-maps`,
  `outpost-knowledge` and `outpost-network` containers and images; every
  data folder stays where it is.
- Maps: the places you saved move from `MAPS_DATA_DIR/offline-maps.db` to
  `CORE_DATA_DIR/places.json` at the first start (the old file is kept as
  `offline-maps.db.migrated`). New setting `PLACES_MAX_MB` (16). Fonts and
  sprites are fetched by core at its first start when online. A Postgres
  database for the places (`MAPS_DATABASE_URL`) is no longer supported.
- Library: core downloads the books itself and runs `kiwix-serve`; it can
  still be switched off on the home page. A download the old container
  left half-finished may start over once. `./manage.sh knowledge sync`
  now returns at once; the progress is on the Library screen.
- Network: `./manage.sh network` commands go through core;
  `./manage.sh network hotspot on IFACE` picks the interface. The host
  helper (`./manage.sh network install-guard`) is unchanged.

### Fixed

- Maps over `https://`: the map stayed empty because its tiles, fonts and
  symbols were loaded from `http://` addresses, which the browser blocks
  on a secure page. They now use the address the page was opened with.

### Removed

- The settings `MAPS_PORT`, `NETWORK_PORT`, `MAPS_DATABASE_URL`,
  `MAPS_DB_LOGGING` and `MAPS_ALLOWED_ORIGINS` (no longer read; they can
  stay in `.env`). `./manage.sh logs maps` (and `knowledge`, `network`)
  now follow core's log.

## 0.6.0 (2026-12-01)

### Added

- **HTTPS**: outpost now also answers on `https://`, on the same port
  (`https://<pi>:8080`). Logins and data are encrypted on the Wi-Fi, and
  the map can show your location on a phone (browsers allow it only on a
  secure connection). outpost makes its own certificate; the browser warns
  on the first visit until you continue or install the certificate (see
  Connect). The certificate only works for local addresses, so installing
  it can't affect any website. Settings: `TLS`, `TLS_REDIRECT`,
  `TLS_HOSTNAMES` (new in `.env.example`). `http://` keeps working.
- **Connect** screen: QR codes to join the Wi-Fi and to open outpost, to
  show newcomers or print as a poster, and how to trust the secure
  connection on Android, iPhone and computers. The hotspot's Wi-Fi is
  filled in by itself once the Network module's host helper reports it
  (run `./manage.sh network install-guard` once more on an existing
  install); otherwise an admin enters the Wi-Fi.
- **Install as an app**: on the secure connection, outpost can be put on
  a phone's home screen and opens full screen, with its own icon. It
  opens at once, even before the phone is back on the Pi's Wi-Fi, and the
  board and the notes the phone saw last stay readable without the Pi
  (with a banner saying since when). Logging out removes them from the
  phone. A new version shows "A new version of outpost is ready" with
  Reload. Works once the phone trusts outpost's certificate (see Connect).
- **Maps: measure distance**: the ruler button; tap points on the map for
  the total length, the last leg with its bearing, and the distance from
  your position.
- **Maps: a place as a QR code**: in a place's dialog; a phone that scans
  it opens the place in its own map app.
- **Files: a QR code per file**: scanned with a phone, it opens outpost on
  that folder with the file ready to download.
- **Users: logins**: where each account is logged in (device, address,
  last active), with a log out per login and for all of them. Logins
  from before this version show as "Unknown device".
- **Network: names for devices**: admins give a device a name ("Anna's
  phone"), shown instead of its hostname or vendor.
- **Notes: checklists**: the To-do button in the toolbar (also in mission
  briefings); ticks are saved and seen by everyone. A paired outpost on an
  older version drops checklists from shared notes it receives (the text
  of the items too), so update both before sharing notes with checklists.
- **Users: activity log**: a new Activity tab shows who logged in (and
  failed to), changes to accounts, what was deleted from Files, the board,
  notes, missions, supplies and maps, and admin actions (devices, modules,
  sync, Wi-Fi), with time and address. Admins only, kept 180 days.
- **Row buttons on a phone**: in Files and Users, a row's buttons fold
  into one ⋯ button on a phone, which lists them with the full name, so
  long file names are no longer cut short.
- `update.sh` checks a release's signature: release tags are signed, and
  once the installed version lists the release keys
  (`.github/release-signers`), a release with a wrong or missing signature
  is refused (`OUTPOST_REQUIRE_SIGNED=true` refuses unsigned ones already
  now).
- The images are signed. With cosign installed on the Pi, the installer
  checks each image's signature and downloads exactly the signed image
  (`OUTPOST_VERIFY_IMAGES`, `OUTPOST_IMAGES_IDENTITY`, new in
  `.env.example`). See Updating.
- Each GitHub Release carries `get.sh` and its checksum, to check the
  installer before running it.

### Changed

- Notes and missions have a total size limit, 32 MB each by default
  (`NOTES_MAX_MB`, `MISSIONS_MAX_MB`, new in `.env.example`). Past it, new
  and longer ones are refused until old ones are deleted or shortened; a
  sync skips what doesn't fit.
- Files: one account can run 3 uploads at once (8 in all), and uploads
  running at the same time count with what they still bring when the free
  space is checked. An upload without a known size is checked again while
  it streams.
- Sync limits what another device can send: answers up to 48 MB, pages up
  to 1000 entries, at most 20000 remembered deletions per kind and 20000
  places on the map. A device asks to fetch back at most every 2 minutes,
  and download links from a device can't be valid for longer than they
  are made for.

### Fixed

- Sync: a file transfer that took longer than a minute was cut off. Now
  only a transfer that gets no data for a minute is given up.
- Core's files (accounts, notes, missions, ...) are flushed to the disk on
  every save, so a power cut right after a change can't leave an empty
  file. A file that can't be read is kept as `<name>.broken-<time>`
  instead of being overwritten. If the accounts, this device's identity or
  the paired devices can't be read, core stops with a message instead of
  starting over (which would open the first-run setup again).
- A deletion from another device dated in the future is no longer kept
  forever.
- The scripts no longer run `.env` as a script: a value is read as written,
  so a `$(...)` or a space in it can't run anything or break a script. The
  hotspot fallback reads `/etc/hotspot-fallback.env` the same way.
- `uninstall.sh` refuses to delete a data folder that is the root of a
  drive, a drive folder under `/media`, `/mnt` or `/Volumes`, or a
  top-level folder, even with `--purge`.
- Some checks in the update and hotspot scripts could fail at random
  (`nmcli | grep -q` under `pipefail`).

## 0.5.0 (2026-11-30)

A security release: who may change and delete what is now enforced by
outpost itself, and the web app, the library and sync are hardened
against other web pages, crafted books and misbehaving peers. Some
actions are now for admins or for whoever created the item (see Changed).
Action needed only if you use the hotspot fallback: set your own hotspot
password.

### Changed

- Only an admin can delete a map region, replace one, or remove books from
  the Library selection (that deletes them). Users can still download new
  regions and add books.
- Board: a post can only be edited or deleted by whoever posted it, or an
  admin (before: anyone edited, only admins deleted). Posts written before
  this version, and posts from other outposts, are an admin's. Anyone can
  still mark a post done. When the typed name differs from the account
  that posted it, the card also shows the account.
- Notes and missions: only whoever created one, or an admin, can switch
  its sharing with other outposts. Deleting a note needs the right to
  delete every note inside it, so nobody can delete other people's notes
  by moving them into their own.
- Files: replacing a file by uploading one with the same name is admin
  only, like deleting.
- Library: book pages open without their scripts, so a book can't act
  with your login. Text, pictures and links work as before; a few
  interactive books need their scripts: set `KNOWLEDGE_BOOK_SCRIPTS=true`
  in `.env` to allow them.
- The API documentation (`/api/docs`) is for admins only, and only admins
  see why modules can't be started (the details of the Podman setup).
- Action needed if you use the hotspot fallback (`host/hotspot-pi`): it no
  longer starts with the example password `hotspotpassword` or one shorter
  than 8 characters. Set your own `HOTSPOT_PASSWORD` in
  `/etc/hotspot-fallback.env`. A new install of the hotspot fallback now
  puts a random password there and prints it.

### Fixed

- Security: the web app sends a Content-Security-Policy (only its own
  scripts, no plugins, no framing by other sites), and pages served from
  the map and network modules can no longer run as part of outpost.
- Security: every change to outpost's data now needs the app's request
  header, checked in one place, so a forgotten check can't open a hole for
  other web pages.
- Security: a module can no longer set cookies in your browser, and the
  live-update connection refuses visitors who are not logged in on every
  channel.
- Security: a logged-in user could send changes straight to a module's
  container through `/svc/`, bypassing the admin checks. Only WebSocket
  connections are passed on now.
- Security: map and library changes now need the same request header as
  every other change, which stops other web pages from making them.
- Security: a map region imported from another outpost no longer follows
  redirects, so a peer can't point the download at a service on this
  device.
- Sync: a change stamped more than 30 days in the future (a peer's broken
  or malicious clock) is ignored instead of winning against every later
  edit.
- Sync: a peer that keeps answering "more changes" no longer keeps a sync
  running for good; Cancel now also works while changes are being read.

## 0.4.0 (2026-11-30)

An offline assistant on the Pi's own Ollama, coordinate search on the map
and complete mission printouts. Nothing to do when updating; for the
Assistant, install Ollama on the Pi and re-run `./install.sh`.

### Added

- Assistant (`/assistant`): ask a language model on the Pi through the
  Ollama installed there, without internet. Only Ollama's models are
  listed (add them with `ollama pull <model>`). Answers stream in word by
  word and can be stopped. To get it, install Ollama on the Pi
  (`curl -fsSL https://ollama.com/install.sh | sh`), pull a model, and
  re-run `./install.sh`: it finds Ollama and asks whether to use it. It is
  a companion for the outpost: with every question it gets the screens you
  can open, the fitting sections of the manual (shown under the answer),
  the current missions, supplies warnings and board, and what admins wrote
  under **Instructions**; it points you to the right screen with a link
  and steps. With a model that uses tools (e.g. `qwen2.5:3b`) it also
  looks into notes, the board, supplies and missions to answer, and
  suggests changes (a board post, a supply item, a note, a mission and its
  checklist and timetable) that only happen when you press **Confirm**. See
  [Assistant](03-modules/18-assistant.md).

- Maps: **Go to coordinates** (the magnifier in the map controls). Type or
  paste coordinates (decimal, with N/S/E/W, or degrees, minutes and
  seconds) and the map flies there and marks the spot; save it as a place
  from there.
- Missions: the printed briefing and the briefing saved to Files include
  the linked notes in full, in an appendix (each note on a new page), so
  one printout has everything.

### Fixed

- Missions: a printed briefing no longer gets a black frame around the
  pages when the browser prints background graphics in the dark theme,
  and numbered and bulleted lists are no longer cut off at the left edge.

## 0.3.0 (2026-11-29)

Outposts working together, and planning: sync between paired outposts (by
hand, automatically when they meet, or on a USB drive), Notes, and
Missions with briefings, waypoints, timetables and printable map images.
Nothing to do when updating; to sync, update both outposts to this
version and pair them on the new Sync screen.

### Added

- Missions (`/missions`): plan a trip or an operation in one place:
  objective and status, a briefing with formatting and linked notes,
  waypoints on the offline map (optionally as a route), a timetable, the
  team with callsigns, a gear and task checklist, comms channels and
  risks. Duplicate a mission as a template, print the briefing for the
  field (with map images of every waypoint, made from the offline map) or
  save it to Files as one page to share, and share single missions with
  paired outposts. The waypoints of open missions also show on the Maps
  screen, as a layer you can switch off. See
  [Missions](03-modules/17-missions.md).

- Notes (`/notes`): notes in a tree with simple formatting (headings,
  lists, quotes, code, links), saved as you type, for every account. Each
  note can be shared with paired outposts (**Share with paired outposts**):
  only those travel when Notes is shared in Sync. See
  [Notes](03-modules/16-notes.md).

- Sync (`/sync`, admins): share board posts, supplies, files, map regions
  and library books with another outpost. Pair two devices once with a
  code, choose per device what it sends and receives, and press Sync now:
  a preview shows what comes in, then this device fetches it. Nothing syncs
  by itself unless you turn on "Sync automatically" for a device: then the
  two sync as soon as they see each other.
  Without a common network, export a bundle into Files, carry it on a USB
  drive and import it on the other device. Board posts from another device
  show where they come from; Supplies shows the other devices' stock read
  only. Sharing maps also shares the places added on the map, both ways.
  See [Sync](03-modules/15-sync.md).

## 0.2.0 (2026-11-28)

Accounts and login, new apps (Files, Board, Supplies, Network), new
screens for Settings and Diagnostics, ready-made images and a one-line
install, start at boot, `basecamp.local` on the hotspot, and an update
banner for new releases.

Action needed: after updating, open outpost in a browser and create the
admin account with the setup code that `./start.sh` prints.

### Added

- Update banner: once a day, while the Pi is online, outpost asks GitHub
  whether a newer release exists and shows admins a banner on Home with
  what's new and the command to run (`./update.sh`). The System screen
  has a Version card with **Check now**, and `./start.sh` and
  `./manage.sh status` mention a new release too. Turn the check off with
  `CORE_UPDATE_CHECK=false` in `.env`.

- Devices on the Pi's Wi-Fi hotspot open outpost at
  `http://basecamp.local:8080` instead of the IP address. `./install.sh`
  offers it with the Network module (sudo); set it up or change the name
  with `./manage.sh network hotspot-name [NAME]` or
  `sudo host/hotspot-name/install-hotspot-name.sh --name NAME`, remove it
  with `sudo host/hotspot-name/uninstall-hotspot-name.sh`. `./start.sh`
  prints the address as `Hotspot:`.

- Accounts and login: outpost is only open to logged-in accounts. On the
  first visit after installing (or after this update) the web app asks you
  to create the admin account, with a setup code that `./install.sh` and
  `./start.sh` print (also `./manage.sh users setup-code`), so only someone
  with access to the Pi can become admin. Admins add further accounts on the new Users
  screen (`/users`) and choose the role: `admin` or `user`. The account
  button in every header changes your password and logs you out. Forgot
  the admin password? `./manage.sh users reset-password NAME` on the Pi.
- System, Logs, Settings, Diagnostics and Users are for admins only:
  users don't see them, and core refuses their data to users. The status
  strip stays visible to everyone.
- One-line install:
  `curl -fsSL https://raw.githubusercontent.com/faebeee/offline-pi/main/get.sh | bash`
  installs git if needed, clones outpost to `~/outpost` and runs the
  installer.
- Ready-made images: every version's images are published for 64-bit
  Raspberry Pis and PCs, so installing and updating download them in a few
  minutes instead of building for 10 to 30 minutes on the Pi. Without
  published images (local changes, a fork) they are still built locally;
  `--build` forces that.
- outpost starts by itself when the Pi boots, and stops cleanly at
  shutdown, so a power cut no longer leaves it off. `./manage.sh autostart
  off` turns that off. Existing installs get it with the next
  `./install.sh` or `./update.sh`.
- Files (`/files`): a shared folder on the Pi. Everyone on its network can
  upload (button or drag and drop, with progress), make folders, rename,
  open and download files; deleting is for admins. Files are
  plain files in `FILES_DATA_DIR`; `FILES_MAX_UPLOAD_MB` and
  `FILES_MIN_FREE_MB` limit uploads. Part of outpost itself: always there.
- Board (`/board`): a notice board for notices, needs, offers and
  check-ins, no accounts needed. Needs and offers can be marked done;
  pinning and deleting are for admins. It is part of outpost
  itself (posts in `CORE_DATA_DIR/board.json`), so it is there after
  `./start.sh`, no install step needed.
- Supplies (`/supplies`): your emergency stock with quantities, places
  and best-before dates. Warns about expired, expiring and low items and
  shows how many days the water lasts for your household. Part of outpost
  itself (`CORE_DATA_DIR/supplies.json`): always there.
- Library: an "In an emergency" section on the library home with topics
  such as CPR, bleeding, burns, hypothermia and water purification; each
  opens the best article in your books. Without a searchable book it
  offers an emergency starter set (WikiMed, Military medicine, NHS
  Medicines, CD3WD), which CHOOSE BOOKS can also tick in one go.
- Network module (`/network`): who is on the Pi's Wi-Fi hotspot, with
  MAC address, vendor (looked up offline), IP, hostname, signal, traffic
  and the devices of the last 30 days. Devices can be blocked (with a
  note) and unblocked; a blocked device gets no traffic through the Pi.
  Blocking is enforced by a small host helper (`host/network-guard`,
  root, nftables). Re-run `./install.sh`, choose Network and let it
  install the helper.
- Network: `./install.sh` asks whether the Wi-Fi hotspot should be on or
  off (default: leave it) and on which Wi-Fi interface (also used at boot
  and watched by the Network screen), and `./manage.sh network hotspot on|off`
  switches it any time. It is on purpose not in the web app, so nobody can
  cut everyone off from a browser. It needs the hotspot fallback
  (`host/hotspot-pi`) and the current blocking helper: run
  `./manage.sh network install-guard` once on the Pi.
- Three new themes in the theme picker (the sun/moon button in the
  header): Night vision (red only, keeps your eyes used to the dark, the
  map is tinted red too), Terminal (green on black) and Paper (a warm
  light theme).
- Hotspot fallback: `sudo hotspot-fallback.sh --hotspot` opens the
  hotspot without looking for the preferred Wi-Fi. Re-run
  `sudo ./install-hotspot-fallback.sh` to get it.

- Hotspot fallback (`host/hotspot-pi`): started by hand
  (`sudo hotspot-fallback.sh`), the script lets you choose the Wi-Fi
  interface for the hotspot from a list and can save it as the boot
  default; `--iface <name>` skips the question. Re-run
  `sudo ./install-hotspot-fallback.sh` to get it.
- Maps: region downloads can be paused and resumed. What a download
  fetched is kept on the Pi, so after a pause, a dropped connection, an
  error or a restart, RESUME DOWNLOAD goes on from where it stopped
  instead of starting over. CANCEL AND DELETE throws it away. Unfinished
  downloads are listed on the Regions tab. While it downloads, a region
  needs about its archive size plus its download size of free space.
  Rebuild with `./start.sh` (or `./update.sh`) to get it.
- `./stop.sh` stops outpost (core, then every module). Nothing is removed
  and the module switches on the home page are kept; `./start.sh` starts
  it again.
- Settings (`/settings`): a new screen with every setting of the Pi, read
  only. It lists the `.env` values with their meaning and default (changed
  ones marked, PINs and passwords hidden) and every data folder with its
  path, drive, free space and size. Rebuild with `./start.sh` (or
  `./update.sh`) to get it.
- Diagnostics (`/diagnostics`): a new screen for troubleshooting. It
  checks whether every installed module runs and answers, whether each
  data folder exists, sits on its drive (not on the SD card because the
  USB drive is not mounted), is writable for the containers and has free
  space, plus the USB drive, Podman, power supply, temperature, memory and
  clock. Each problem comes with what to do; REPORT downloads the result as
  a text file. Rebuild with `./start.sh` (or `./update.sh`) to get it.
- The status strip shows `NET ONLINE` or `NET OFFLINE`: whether the Pi
  gets out to the internet. Core checks about once a minute against the map
  and library download servers; set `CORE_INTERNET_CHECK_URLS` empty to
  switch it off.
- Themes: the theme button in the header opens a theme picker with three
  new neon themes next to Outpost and Daylight: Neon (magenta on violet),
  Netrunner (cyan on deep blue) and Toxic (acid lime on black).
- The status strip at the top of every screen shows the Pi's vitals:
  CPU temperature, input voltage, CPU and memory usage and the system
  disk, in amber or red when they need attention.
- `host/usb-storage`: mounts a USB stick or SSD automatically at every
  boot and whenever it is plugged in, so maps and library data can live on
  it. Run `sudo host/usb-storage/install-usb-storage.sh`, then
  `./install.sh` to point the data directories at the drive.

### Changed

- `./update.sh` installs releases only: the newest version tag (for
  example `v0.2.0`), no longer the newest commit on `main`. If your
  checkout is already newer than the newest release, it stays as it is
  until a newer release comes out. New installs with `get.sh` start on the
  newest release too.
- The passthrough to the modules (`/svc/...`: map tiles, Library pages) is
  read only: changes go through the API, where your login and role are
  checked.
- Starting and stopping modules, blocking devices,
  deleting shared files, Board posts and supplies, and pinning posts are
  for admins now, instead of asking for a control PIN.
- The installer asks much less. A first install asks which modules, one
  folder for all data (for example on the SSD) and what a module can't do
  without. Port, access and a folder per module are asked
  only with `./install.sh --advanced`.
  Re-running it with a new data folder moves all data there.
- `./update.sh` now downloads the new images instead of rebuilding them
  and keeps every installer answer. `--clean` builds them locally from
  scratch.
- `./start.sh` downloads the images of the installed version when they are
  missing and removes images of older versions to free the disk.
  `--build` builds them locally instead; `--pull` is gone.
- Core's restart policy is now `on-failure` like the modules' (a crash is
  still restarted), and `install.sh` no longer enables
  `podman-restart.service`: outpost starts at boot through its own unit
  (see Added). `podman-restart.service` is left enabled on existing
  installs, since other containers may use it; disable it with
  `systemctl --user disable podman-restart.service` if nothing else needs
  it.
- The menu is split in two: your apps (Maps, Library, ...) at the top,
  the screens of outpost itself (System, Logs, Info, Settings,
  Diagnostics) at the bottom. On a phone the bottom bar shows a line
  between the two groups.
- System: the Power events card shows the latest 5 events; ALL in its
  header opens a window with every recorded event.
- The status strip is now exactly the same on every screen: the link to
  the Pi (`CORE · LIVE`), its vitals and the UTC time. What used to be
  screen-specific moved onto the screen: GNSS accuracy into the Maps
  context line, error and warning counts into the Logs context line; the
  region count, download and sync progress were already shown there.
- Module numbers in the headers follow the new list: Maps 01, Library 02,
  Network 03, Files 04, Board 05, Supplies 06, System 07, Logs 08, Info
  09, Settings 10, Diagnostics 11.
- Hotspot fallback: the hotspot is called `Basecamp-1` by default (new
  installs, or an empty `HOTSPOT_SSID`). An existing
  `/etc/hotspot-fallback.env` keeps its name; change `HOTSPOT_SSID` there
  to switch.

### Fixed

- Library: searching all books of a language, and the "In an emergency"
  topics, could fail with `Library answered HTTP 400` when a book without
  a full-text index (`TITLES ONLY`) or a book in several languages was
  installed. Such books are now left out or searched one by one, and an
  error from the Library says what is wrong.
- Maps: the setup failed with `ENOTEMPTY: directory not empty, rmdir
  '.../assets/fonts/Noto Sans Regular'` when the map assets live on a
  damaged exFAT drive (after a power cut). The setup now puts the new
  fonts and sprites in place without deleting the old ones first and only
  leaves an undeletable old copy behind (`fonts.old-*`). A failed setup no
  longer always blames the internet connection: drive errors point to
  Diagnostics.
- Maps: downloading a large region no longer fails with `stream error:
  ... PROTOCOL_ERROR`. The download now uses HTTP/1.1 and starts over by
  itself (up to 3 tries) when the connection to the map server drops.
- `./update.sh` and `./start.sh --pull` failed with podman-compose
  (`argument --pull: invalid choice: 'core'`).
- `./update.sh` and `./start.sh --pull` failed with podman-compose 1.3
  (Raspberry Pi OS) with `argument --pull: ignored explicit argument
  'always'`. The build now uses the pull option the installed compose
  understands.

### Removed

- The `CONTROL_PIN` setting: the admin role replaces it. It is ignored if
  it is still in your `.env`.
- Mesh: the Meshtastic messaging module, its screen and the nodes layer
  of Maps are gone, together with the old Mesh map module and the `MESH_*`
  settings. On an existing install, remove the old container and images
  with `podman rm -f outpost-mesh; podman rmi $(podman images -q '*outpost-mesh*')`;
  your old message history stays in `MESH_DATA_DIR` (`data/mesh` by
  default) until you delete it yourself.

## 0.1.0 (2026-11-10)

The first versioned release: everything outpost could do up to this point.

### Added

- One app on one port: core (the API and the web app) with the modules
  Maps, Library, Mesh and Mesh map behind it, plus the System, Logs and
  Info screens.
- Maps: offline vector maps by region, downloads with progress, place
  search and points of interest.
- Library: offline Kiwix content (emergency knowledge, Wikipedia
  selections), with a catalog to download from the UI.
- Mesh: Meshtastic messaging over a USB or network node; Mesh map: the
  nodes of the mesh on the offline map.
- System: a live dashboard of the host (CPU, memory, temperatures, power,
  disks, network, containers); start and stop modules, protected by the
  control PIN.
- Logs: the logs of core and every module in one screen, with download.
- Info: this documentation in the app, with navigation and search.
- `install.sh`, `start.sh`, `update.sh`, `manage.sh` and `uninstall.sh`,
  on a Raspberry Pi (Linux) and on macOS with a Podman machine.
- Data directories that can be moved to an SSD.
- Versioning: the version in `package.json` and this changelog.

### Changed

- The project is called **outpost** now (it was offline-pi). Containers
  and images are named `outpost-*`; the first `./start.sh` or
  `./update.sh` replaces the old `offline-pi-*` ones and keeps the data.
