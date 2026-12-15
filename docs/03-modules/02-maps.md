# Maps

Maps shows vector maps that are stored on the Pi. An admin downloads a
region (a city, a state or a country) once while the Pi has internet, in
[Setup](24-setup.md) > Maps. After that everyone can pan and zoom it with
no internet at all. Open it with Maps in the module nav (`/maps`).

## One-time setup

Until it is done, Maps says that maps are not set up yet. Admins find
`ONE-TIME SETUP` with a `NEEDS INTERNET` badge in Setup > Maps. Maps needs three things on disk before it can
download regions: the extraction tool, the map fonts and sprites, and the
region catalog. Each shows `READY` or `TO DO`. The extraction tool comes
with Outpost.

Outpost fetches the fonts, sprites and the catalog by itself the first time
it runs with internet, and tries again every few minutes until it worked.
To do it right away, connect the Pi to the internet and press RUN SETUP.
Progress and the last log lines appear below. If it fails, check the
connection and press RETRY SETUP.

## The map screen

The map fills the screen. On a wide screen the panel with your regions and
places sits next to it. On a phone it is a sheet at the bottom.

- **Panel button** (list icon, top right): show or hide the panel.
- **Zoom**: the plus and minus buttons, or pinch and scroll.
- **Compass**: points north. Tap it to turn the map back to north up.
- **Locate** (bottom right): shows your own position and follows it. The
  browser only allows this on HTTPS or on `localhost`, so on a phone
  connected over the network it usually shows a message instead. The context
  line shows `GNSS ±8 M` (the accuracy) while you have a position. When
  the browser can't tell where you are (no HTTPS, location blocked, no fix)
  but the outpost knows where it is (see [This outpost](#this-outpost)),
  the map goes to the outpost instead and says so.
- **Cache badge** (top left): `TILES CACHED · <REGION>` when the map
  centre is inside a downloaded region, `NOT CACHED · OUTSIDE REGIONS` when
  it is not. Outside your regions the map is empty.

The context line under the header shows the number of regions, your GNSS
accuracy (when located), the zoom level (`Z12.4`) and the coordinates of
the map centre. The REGIONS tab shows the disk space your regions use.

All regions are shown at once on one map. The map follows the theme: the
light map with Daylight and Paper, the dark map with every other theme
(tinted red with Night vision).

## Downloading a region

Regions are downloaded by admins, in Setup > Maps (admin bar); other
accounts can't (core refuses it). Setup > Maps shows the same map with the
regions there, so you see what is covered. While a download runs, Maps
shows its progress to everyone.

1. In Setup > Maps press ADD REGION.
2. Type a city, state or country (at least two letters), for example
   `Berlin`. Searching needs internet. Matching places appear as a list.
3. Pick the right one. It is outlined on the map.
4. Check the REGION ID (used in file names) and choose a DETAIL LEVEL:

   | Level | What you get |
   |---|---|
   | Z10 | Towns and main roads |
   | Z11 | Street network |
   | Z12 | Minor streets |
   | Z13 | Street detail |
   | Z14 | Buildings |
   | Z15 | Buildings, house numbers (default) |

5. Press CHECK SIZE. The Pi measures the exact size before anything is
   downloaded and shows ARCHIVE (size on disk), TO DOWNLOAD and the
   PLANET BUILD date. A `Low disk space` banner warns you if it may not fit
   (while it downloads, the region needs about ARCHIVE plus TO DOWNLOAD).
6. Press DOWNLOAD to start, or DECLINE to stop here.

The download runs on the Pi with a progress bar. You can close the panel or
even the browser: it keeps running. Only one download runs at a time. When
it is done, the map jumps to the new region and a message says it now works
offline.

### Pause, resume, cancel

Everything a download fetches is kept on the Pi until the region is done,
so a download never has to start from zero again:

- **PAUSE** stops it and keeps what it downloaded. RESUME DOWNLOAD goes on
  from there, now or days later.
- If the connection to the map server drops, the Pi retries by itself and
  continues where it was. If the connection stays down, the download stops
  with an error and keeps what it has: press RESUME DOWNLOAD when you have
  internet again.
- If the Pi or Outpost restarts while it downloads, the download stops
  there and keeps what it has. It is not resumed on its own: press RESUME.
- **CANCEL AND DELETE** (hold to confirm) stops it and deletes what it
  downloaded. Starting the region again then downloads everything anew.

Downloads that did not finish are listed in Setup > Maps under
UNFINISHED DOWNLOADS, marked Paused, Failed or Interrupted (by a restart),
with how much is downloaded. RESUME goes on with one; the trash button
deletes it (hold to confirm). A resumed download always continues with the
planet build it started with. While a download for a region id is
unfinished, you cannot start another one with the same id.

## Storage needs

Rough sizes at the default level Z15: a city like Berlin is about 65 MB, a
country like Switzerland about 750 MB. Each level lower roughly halves the
size. For large countries choose Z13 or Z14. Regions are stored in
`MAPS_DATA_DIR`. To keep big regions off the SD card, put it on an SSD:
see [Storage](../02-installation/02-storage.md).

## Managing regions

The REGIONS tab lists every region with its detail range, build date and
size. Tap a row to zoom the map to that region.

- **Export** (download icon): saves the region as a `.pmtiles` file, for
  example to use in QGIS or on another device.
- **Delete** (bin icon, Setup > Maps only): opens a confirmation that says
  how much space it frees. Hold DELETE `<REGION>` for 3 seconds (or hold
  Space or Enter). Release early to cancel. The area stops working offline.
  Saved places are kept.

To update a region to newer map data, delete it and download it again.

## Saved places

Saved places are your own markers, for example a water source or a meeting
point. They are stored on the Pi (`places.json` in Outpost's own data
folder, up to 20 000 places) and work offline. Places saved before the
update that made Maps part of Outpost move there by themselves at the first
start.

- **Add**: right-click the map, long-press it on a touch screen, or open
  the PLACES tab and press SAVE PLACE AT MAP CENTRE. Give it a name and
  save. You can also type exact coordinates.
- **Kind**: pick what the place is in its dialog. The marker on the map,
  the PLACES list and Home's map show the kind's icon; Danger and Blocked
  route are drawn in the caution colour. The overall search finds places by
  their kind too (search for "water" or "medical").

  | Kind | For |
  | --- | --- |
  | Place | anything else (the default) |
  | Camp / shelter | where people sleep or take cover |
  | Meeting point | where to gather, an assembly or evacuation point |
  | Medical | first aid, a doctor, a field hospital |
  | Water | a well, spring or water point |
  | Supplies | food, tools, a depot or cache |
  | Power | a generator, a place to charge |
  | Radio / comms | a radio, a repeater, a spot with signal |
  | Landing zone | where a helicopter can land |
  | Danger | a hazard to keep away from |
  | Blocked route | a road or path that can't be used |

  Another outpost on an older version shows these places as plain places
  and keeps their kind when it changes them.
- **Edit, move or delete**: tap the marker, or tap the place in the PLACES
  tab. The dialog lets you rename it and move it: drag the marker on its
  small map, tap that map, or type the coordinates, then SAVE. Hold
  DELETE PLACE to remove it. The markers on the big map don't move when
  dragged, so panning never moves a place by accident.

**QR code for a phone** in the place's dialog shows a code with the place
(a `geo:` link with its name). Scanned with a phone camera, it opens the
place in the phone's own map app; an offline map app such as Organic Maps
or OsmAnd shows it without internet.

The PLACES tab lists only the places in the current map view and says how
many more are saved elsewhere. Places do not belong to a region: deleting
a region keeps them. At most 20000 places can be saved.

## Planned routes

A planned route is a line you draw on the map, point by point: the way to
the water point, an evacuation route, a way around a blocked road. Outpost has no road
network offline, so it doesn't find the way for you; you draw it along the
roads and paths you see.

- **Plan**: open the ROUTES tab and press PLAN A ROUTE. Tap the map where
  the route starts, then at every turn, in order. Drag a numbered point to
  move it; UNDO LAST POINT takes the last one back. Give it a name, choose
  how it is travelled (on foot, bicycle, vehicle) and add a note if there
  is something to know on the way (a ford, a checkpoint). SAVE ROUTE keeps
  it. With the panel closed on a phone, a bar at the top shows the length
  and NAME AND SAVE brings the panel back.
- **Length and time**: the panel shows the total length, the length and
  compass bearing of each leg (LEGS), and a rough time at a careful pace:
  4 km/h on foot, 12 km/h by bicycle, 30 km/h in a vehicle. It is a
  straight line between your points, so the real way is often longer.
- **See**: every saved route is drawn on the map (a dot at the start, a
  ring at the end). Tap one, on the map or in the list, to select it: it
  turns amber and the list shows its note, who drew it and from which
  outpost it came.
- **Change**: CHANGE opens it again to move, add or remove points, rename
  it or change the note. Every account may change a route.
- **Export GPX** saves the route as a GPX file for a phone's map app (such
  as Organic Maps or OsmAnd) or a GPS device.
- **Delete** is for whoever drew it and for admins; a route from another
  outpost only an admin deletes.

Routes are stored on the Pi (`routes.json` in Outpost's own data folder, up
to 2000 routes of 500 points each) and travel to paired outposts with the
maps (see [Sync](15-sync.md)).

## Go to coordinates

The magnifier button at the top of the map controls opens a field for
coordinates. Type or paste them and press **Go** (or Enter): the map flies
there and marks the spot with a crosshair. It understands the usual ways
of writing them:

| Example | Format |
|---|---|
| `46.7546, 7.6296` | Decimal degrees, latitude first (a comma or a space between) |
| `46,7546 7,6296` | With decimal commas |
| `-33.8688, 151.2093` | South and west as negative numbers |
| `46.75460 N · 007.62960 E` | As Outpost shows them, e.g. copied from the context line |
| `N 46.7546 E 7.6296`, `7.6296 E 46.7546 N` | With letters, in any order |
| `46°45'16.6"N 7°37'46.6"E`, `46° 45.276' N 7° 37.776' E` | Degrees, minutes, seconds (or decimal minutes) |

Without letters, the first number is the latitude; if only the second one
can be (`151.2, -33.9`), they are swapped and the field says so. A place
outside the downloaded regions is shown without detail. **Save as place**
saves the spot as a [saved place](#saved-places), **Clear** removes the
mark. Escape closes the field.

## Measure distance

The ruler button in the map controls starts measuring: tap or click the
map to add points (up to 100), drag a point to move it. The panel at the
top shows:

- the **total length** of the line through the points,
- the **last leg**: its length and bearing (`060°`, from north,
  clockwise),
- **from your position** to the last point, with its bearing, while the
  map shows your position (the locate button; needs HTTPS on a phone).

Distances are along the earth's surface in a straight line (great
circle), not along roads or paths. **Undo** removes the last point,
**Clear** all of them; the ruler button or the close button ends
measuring. Nothing is saved.

## Mission waypoints

The map also shows the waypoints of every open mission (planning, ready
or active) from [Missions](17-missions.md), in the same shapes and colours
as on the mission's own map: a letter for the kind (M meeting point,
O objective, C camp, W water, ! danger), the mission's name and, when the
mission has a route, the stop number. Tap one for its details and **Open
mission**. Done and cancelled missions are not shown.

The pin button in the map controls (under the list button) shows and hides
this layer; the choice is remembered in each browser. Mission waypoints are
moved and edited on the Missions screen, not here.

## This outpost

When the outpost knows where it is, the map shows it as a square mark
labelled OUTPOST. Today that position comes from the GPS of the radio of
[Mesh](25-mesh.md) (a radio with a GPS, or one with a fixed position set
in its own app). Tap the mark for which radio said so and when. A position
more than two hours old is drawn faded, with a dashed outline: the outpost may
have moved since. The last position stays on the map while the radio is
unplugged.

## Mesh nodes

With [Mesh](25-mesh.md) installed and a radio connected, the map also
shows every node the radio heard that shares its position: a round mark
with the node's short name. The position is the node's last report, so a
node not heard for two hours is drawn faded, with a dashed ring. Tap one
for when it was last heard, its hops, signal and battery, and **Write a
message**, which opens the direct conversation with it on the Mesh screen.

The antenna button in the map controls shows and hides this layer; the
choice is remembered in each browser. The layer updates by itself as
nodes report new positions.

## Search

Maps has no offline search for streets or addresses. The place search in
Setup > Maps > ADD REGION finds areas to download and needs internet. To find something
on the map offline, save it as a place and use the PLACES tab.

## Offline behaviour

Internet is needed only for the one-time setup and for each region
download (including the search for it). Everything else, the tiles, styles,
fonts and your places, comes from the Pi. Maps is part of Outpost itself
(no container of its own): when Outpost runs, Maps runs.
