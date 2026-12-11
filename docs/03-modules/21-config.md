# Config

Config is where admins name this outpost and choose what it offers. Not
every outpost needs everything: Config has the outpost's name, a switch for
each of Files, Board, Supplies, Notes, Missions and Chat, the choice where
maps, books and files are kept, and a switch for SSH on the Pi. Open it with Config,
the first entry of the admin bar (`/config`). Only admins can open it (see
[Users and login](14-users.md#admins-and-users)).

The other places to change the Pi: the optional modules (Maps, Library,
Network) are started with START on their screen and stopped with
`./manage.sh stop` (see [System](05-system.md#starting-and-stopping-modules)),
and the values in `.env` are shown, read only, on [Settings](08-settings.md).

## Name

The Name card gives this outpost a name of your own, such as `Basecamp`
or `Hütte Nord` (up to 40 characters, one line). Until you choose one, the
outpost is called like the Pi's host name. The name shows:

- on the login screen and in the header above it;
- as Home's title and in the browser tab (`Maps · Basecamp`);
- on other outposts: in their Sync screen, for a paired device (from its
  next sync), and in the list of outposts found on the network;
- on board posts that travel to other outposts (`from Basecamp`), in the
  name of a sync bundle, on the hotspot's welcome page, and in the Assistant's
  answers;
- in the terminal app (`./manage.sh tui`) and as the default name of a new
  hotspot on the Network screen.

It is only a label: the address (`<host>.local`, see
[Network and hotspot](../02-installation/03-network-and-hotspot.md)), the
pairings and the HTTPS certificate stay as they are. Sync's card **This
device** renames the outpost too, as does Admin > Sync in the terminal app.
Every rename is written to the activity log (Users).

## Features

The Features card lists the six features with a switch each; its head
shows how many are on.

Turning a feature **off**, after a question:

- hides it for **everyone**, admins included: it leaves the module nav,
  Home's tiles, the go-to menu and the overall search;
- leaves it out of the other screens too: Home's figures and short lists,
  the first-steps checklist, the Assistant's tools and answers, the mission
  waypoints on Maps and Home, a mission's linked notes and its SAVE TO
  FILES, and Sync's shortcuts to Files;
- closes it for the API and live updates: open screens of it lose their
  connection at once, and a saved link shows `<Feature> is turned off`;
- **keeps its content**. Nothing is deleted: turn the feature on again
  and everything is back as it was. Backups still include it, and Sync
  still shares what you chose to share with other outposts.

Turning it **on** again shows it everywhere at once. An admin can also
turn a feature on with TURN ON on its screen (open its address, e.g.
`/chat`). The installer asks for the same choice on a first install (all
on by default) and with `./install.sh --advanced`. The choice is stored on the Pi (in `modules.json`, like the
module switches) and survives restarts. Every switch is written to the
activity log (Users).

## Storage

The Storage card shows where maps, map fonts, books and the shared files
are (on the Pi, in its data folder, or on a USB drive) and how much space
is free there. It lists the Pi's SD card and every USB drive plugged in;
LOOK AGAIN finds a drive plugged in since. Pick one and MOVE HERE: after a
confirmation Outpost mounts the drive (at every boot too), stops, moves
the data, and starts again; the page follows by itself and says when it
is done. A drive Outpost can't use (another file system than exFAT, FAT32,
NTFS, ext4, XFS or Btrfs) can't be picked. If the move fails, the card
shows why and nothing changed. A red banner says when the chosen drive is
not plugged in.

Accounts and settings always stay on the Pi. The same question comes
right after the first admin is made. It needs a small root helper; where
it is missing, the card says to run `./manage.sh storage setup` on the
Pi. Admins only; each choice is in the activity log. More in
[Storage and SSD](../02-installation/02-storage.md#choosing-a-drive-in-the-web-app).

## SSH

The SSH card switches whether people can log in to the Pi from another
computer (`ssh <account>@<pi address>`) with one of the Pi's system
accounts, not an Outpost account. Turning it on asks first: anyone on the
network, the hotspot included, who knows such a password can then log in.
The Pi switches within a few seconds ("Switching on…"); sessions that are
open stay when it is turned off. Every switch is written to the activity
log (Users).

The switch needs a small helper on the Pi that runs as root. Until it is
set up, the card says to run `./manage.sh ssh setup` on the Pi once; the
installer offers it on a first install, and the Outpost OS image has it.
Details and the commands for the Pi's terminal: [SSH](../02-installation/01-install.md#ssh).
