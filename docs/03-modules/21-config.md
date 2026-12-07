# Config

Config is where admins choose what this outpost offers. Not every outpost
needs everything: Config has a switch for each of Files, Board, Supplies,
Notes, Missions and Chat. Open it with Config in the module nav
(`/config`). Only admins can open it (see
[Users and login](14-users.md#admins-and-users)).

The other places to change the Pi: the optional modules (Maps, Library,
Network) are started with START on their screen and stopped with
`./manage.sh stop` (see [System](05-system.md#starting-and-stopping-modules)),
and the values in `.env` are shown, read only, on [Settings](08-settings.md).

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
`/chat`). The choice is stored on the Pi (in `modules.json`, like the
module switches) and survives restarts. Every switch is written to the
activity log (Users).
