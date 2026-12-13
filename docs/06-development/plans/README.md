# Plans

Plans for work that isn't built yet. Each one is split into sessions that
can each be done, and tested on a Pi, on their own. Once a plan is built,
it is removed: the module's docs and `AGENTS.md` then describe what was
built, and git history keeps the plan.

| Plan | What | Hardware needed |
|---|---|---|
| [radio.md](radio.md) | A Radio module: listen to FM, DAB+ and PMR446 through an RTL-SDR dongle | RTL-SDR dongle, antenna, powered USB hub |
| [mesh.md](mesh.md) | A Mesh module: messages over Meshtastic and MeshCore radios plugged in by USB | A LoRa board with each firmware, a phone with the official apps |
| [portable.md](portable.md) | A portable download for Linux, macOS and Windows, without an install | Machines of each system to test on |

## Open items of built plans

These were left over when the plans for features that are now built were
removed.

**Sync** ([user guide](../../03-modules/15-sync.md)):

- [ ] Verify a full run between two Pis: bundle export and import, pairing,
  a LAN run with maps, books, files and records.
- [ ] `SYNC_MAX_MBPS`: a bandwidth limit for big files, so a run doesn't
  starve the SSD on a weak power supply.
- [ ] `./manage.sh sync peers|now <peer>|export`.
- [ ] Hold the preview's items until the run (the run plans again today,
  so it may differ from what the preview showed).
- [ ] Supplies merged both ways (today they are shown read only from a
  peer and carry no sync fields).
- [ ] Recipe mode for maps and library: send what to download, not the
  files.
- [ ] Hub topology: one outpost relays between others.

**Captive portal** ([Network and hotspot](../../02-installation/03-network-and-hotspot.md)):

- [ ] Test on real devices on the hotspot (Android, iPhone, a Windows
  laptop) in both modes, `popup` and `quiet`: the sign-in sheet shows the
  welcome page, and `quiet` stays connected without one.

## How to use a plan in a session

- Start a session with: "Implement session `<ID>` from
  `docs/06-development/plans/<file>.md`".
- Each session lists **Goal**, **Tasks** and **Done when**. Tick a box
  only once "Done when" was checked on a Pi, not just on a laptop.
- When a session changes a decision of the plan, update the plan in the
  same session, so the next one starts from what is true.
- A plan follows `AGENTS.md`; where they disagree, `AGENTS.md` wins and
  the plan is corrected.
