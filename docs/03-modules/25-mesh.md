# Mesh

Mesh (`/mesh`) sends and receives text messages over a LoRa radio plugged
into the Pi by USB. LoRa radios reach a few kilometres on their own, and
much further through other radios that pass messages along (the mesh). No
internet, mobile network or Wi-Fi is involved, so Mesh keeps working when
everything else is down.

Outpost works with the two common firmwares for these radios:

- **Meshtastic**: the most widespread. Every radio passes messages on.
- **MeshCore**: only repeaters pass messages on; companion radios (like the
  one on the Pi) don't.

Mesh is a module: `./install.sh` asks whether to install it (it is off by
default, as it needs a radio).

## The radio

Any LoRa radio running Meshtastic or MeshCore's *USB companion* firmware
works, for example a Heltec V3, a LilyGO T-Beam or a RAK WisBlock. Set the
radio up (region, channels, its name) with the firmware's own app or web
flasher before you plug it into the Pi: Outpost uses the radio as it is
and changes none of its settings.

1. Plug the radio into the Pi.
2. Run `./install.sh` again and tick Mesh in the list of modules. It finds the radio, remembers it
   (`MESH_DEVICE`) and, when the Pi's account may not use it yet, adds the
   account to the `dialout` group (you confirm once; the Pi then needs a
   restart, or a new login, for it to count).
3. Open Mesh. The header shows the radio's name and firmware once it is
   connected.

Outpost tells the two firmwares apart by itself (`MESH_FIRMWARE=auto`).

A radio with a GPS (a T-Beam, a T-Echo, a RAK board with a GPS module),
or one with a fixed position set in its app, also tells Outpost where it
is: that becomes **the outpost's position**, shown on
[Maps](02-maps.md#this-outpost) and Home's map, and where Maps' locate button
goes when your browser can't tell where you are. A Meshtastic radio
reports a new position as it moves; a MeshCore radio is asked every five
minutes. The last position is kept while the radio is unplugged.
The radio is optional for Outpost itself: Outpost starts without it, and
Mesh then shows the radio as disconnected. Unplugging it is fine too. Mesh
looks for the radio every 10 seconds and connects as soon as it is plugged
in; **Check again** on the banner looks right away. No restart is needed.

On a Mac (for development) the container can't reach USB devices; run
Outpost in process mode there to use a radio.

## Messages

On the left are the radio's **channels**, then the **direct messages** with
other nodes. A channel is heard by every radio on it, as far as the mesh
reaches; a direct message goes to one node.

- Write a message and press **Send** (or Enter; Shift+Enter is a new line).
  The counter under the text shows how many bytes are left: the radio
  carries at most about 200 bytes (Meshtastic) or 150 (MeshCore; on a
  channel a little less, as the radio's name goes along). Letters like
  é or ü take two bytes, an emoji four.
- Your messages go out under **the radio's name**, not your account's: on
  the mesh, every message from this Pi comes from the same radio. Admins
  see which account sent each message, under the message.
- Under each message sent from here is its state: **Waiting** (the radio
  has it), **Sent** (on the air), **Delivered** (the other radio
  confirmed it; direct messages and, on Meshtastic, channel messages heard
  by another radio) or **Failed** (hover for why). A channel message that
  no radio confirmed stays Sent: radios nearby may still have heard it.
- Under messages that arrived: how many radios passed them on (**hops**)
  and how clear the signal was (**SNR**, higher is better).
- **Nodes** lists every node the radio has heard, with when it was last
  heard, its battery and its position when it shares one. **Write** starts
  a direct message. Nodes that share a position also appear on
  [Maps](02-maps.md#mesh-nodes).

**Radio** (next to Nodes) shows the radio's statistics, refreshed while
it is open:

- **The radio**, as a Meshtastic radio reports about itself every
  30 minutes or so: how busy the channel is and how much of the last hour
  this radio sent (bars that turn amber when it gets too much), the channel
  load of each report since Outpost started, battery, voltage, uptime, the
  nodes it counts online, the noise floor, its send queue and memory. Then
  its packet counters: sent, received, corrupt, duplicates, relayed for
  others, dropped. A MeshCore radio doesn't report these over USB yet.
- **USB link**: since when the radio is connected, how often it connected,
  the data and frames in each direction, frames that couldn't be read.
- **On this outpost**: messages received and sent (in all and today),
  delivered and failed, and the nodes heard in the last 15 minutes, hour and
  day.

A busy channel (over 25 %) delays and loses messages for everyone; much
airtime of your own (Europe allows 10 % of an hour on 868 MHz) means the
radio, or this outpost, sends too often. The same findings show on the
[Diagnostics](09-diagnostics.md) screen as the check **Mesh radio**.

Every account may read and write. To keep the mesh usable for everyone,
the Pi sends at most `MESH_SEND_PER_MINUTE` (6) messages a minute, and one
account at most half of that. LoRa is slow and shared: a minute of
messages from one Pi would otherwise drown out everyone else.

Outpost keeps the last 5000 messages and 2000 nodes in `MESH_DATA_DIR`.
They are not part of a backup.

## Commands

```bash
./manage.sh mesh status           # the radio: connected or not, its name and firmware
./manage.sh mesh nodes            # the nodes heard on the mesh
./manage.sh mesh send ch:0 "Water at the school, 14:00"
./manage.sh mesh send node:!a1b2c3d4 "Are you there?"
```

`ch:0` is the first channel; `node:` takes a node id as the Nodes list
shows it.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `MESH_DATA_DIR` | `./data/mesh` | Messages and nodes heard (a few MB at most). |
| `MESH_DEVICE` | `/dev/null` | The radio's serial device, best its `/dev/serial/by-id/...` name; set by `./install.sh`. `/dev/null`: no radio. |
| `MESH_FIRMWARE` | `auto` | `meshtastic`, `meshcore` or `auto` (try both). |
| `MESH_SEND_PER_MINUTE` | `6` | Messages the Pi sends per minute at most (1 to 60); one account half of it. |
