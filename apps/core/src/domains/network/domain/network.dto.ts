// The network domain's contract: the devices on the Pi's Wi-Fi hotspot and
// the block list (application/network.ts builds these from iw, the lease
// files and the data folder; the files there keep the container's
// snake_case, infrastructure/network.store.ts).
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** The host helper (host/network-guard) that turns the block list into a firewall rule. */
export class BlockEnforcer {
  /** the helper has reported at least once (it is installed) */
  installed!: boolean;
  /** unix seconds of its last run */
  appliedAt!: number | null;
  /** its last run failed (e.g. nft missing) */
  error!: string | null;
  /** the block list changed and the helper has not applied it (yet) */
  pending!: boolean;
}

/**
 * The hotspot's state. Admins switch it on the Network screen's Hotspot
 * card (POST /api/network/hotspot), the scripts with ./manage.sh network
 * hotspot on|off, through the host helper (host/network-guard,
 * outpost-network-hotspot); with the hotspot fallback installed the switch
 * is kept for every start (WifiSetupState.hotspotMode).
 */
export class HotspotState {
  /** the hotspot runs now (the interface is in access-point mode) */
  active!: boolean;
  /** the host helper is installed (it has reported at least once) */
  helper!: boolean;
  /** the last switch asked for */
  requested!: 'on' | 'off' | null;
  /** unix seconds of that request */
  requestedAt!: number | null;
  /** asked for, but the helper has not handled it (yet) */
  pending!: boolean;
  /** unix seconds of the helper's last run */
  appliedAt!: number | null;
  /** the helper's last switch failed */
  error!: string | null;
}

export class NetworkStatus {
  /** `iw` works (false: no Wi-Fi on this host, e.g. macOS) */
  iwAvailable!: boolean;
  /** the hotspot interface (NETWORK_IFACE, or the first in AP mode) */
  interface!: string | null;
  interfaceFound!: boolean;
  /** "ap" while the hotspot runs, "managed" while the Pi is a Wi-Fi client */
  mode!: string | null;
  ssid!: string | null;
  channel!: number | null;
  /** devices associated right now */
  connected!: number;
  blocked!: number;
  /** entries in the offline vendor database */
  vendorPrefixes!: number;
  /** the DHCP leases folder is mounted (IP and hostname) */
  leasesReadable!: boolean;
  enforcer!: BlockEnforcer;
  hotspot!: HotspotState;
}

/** Live radio facts of an associated device (iw station dump). */
export class StationInfo {
  signalDbm!: number | null;
  signalAvgDbm!: number | null;
  connectedSeconds!: number | null;
  /** ms since the last frame from the device */
  inactiveMs!: number | null;
  /** bytes received from the device */
  rxBytes!: number | null;
  /** bytes sent to the device */
  txBytes!: number | null;
  rxBitrate!: string | null;
  txBitrate!: string | null;
  authorized!: boolean | null;
}

export class HotspotClient {
  /** lower case, colon separated */
  mac!: string;
  /** the name an admin gave the device (Network screen); null if none */
  name!: string | null;
  ip!: string | null;
  /** the name the device sent with its DHCP request */
  hostname!: string | null;
  /** manufacturer from the IEEE registry; null if unknown or randomized */
  vendor!: string | null;
  /** a private (locally administered) address: phones use one per network */
  randomized!: boolean;
  /** associated with the hotspot right now */
  connected!: boolean;
  blocked!: boolean;
  /** the block is in the firewall (the host helper applied it) */
  enforced!: boolean;
  note!: string | null;
  /** unix seconds */
  blockedAt!: number | null;
  /** unix seconds */
  firstSeen!: number | null;
  /** unix seconds */
  lastSeen!: number | null;
  /** unix seconds; null for no live lease */
  leaseExpires!: number | null;
  /** the browser that asked is this device (same IP) */
  you!: boolean;
  /** only while connected */
  station!: StationInfo | null;
}

export class BlockRequest {
  /** why it is blocked, shown in the list */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  note?: string;
}

export class SetDeviceNameRequest {
  /** the device's name, up to 40 characters; null or empty removes it */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  name?: string | null;
}

/**
 * Switch the hotspot (hotspot.request for the host helper): on, on an
 * interface, or off. With the hotspot fallback installed it is the setting
 * for every start too: on runs it at every start (hotspotMode always),
 * off keeps it off (off; it still opens when the Pi has no other
 * connection). The helper refuses off while the hotspot is the Pi's only
 * connection. Admins (the Hotspot card) and ./manage.sh network hotspot.
 */
export class HotspotSwitchRequest {
  @IsIn(['on', 'off'])
  state!: 'on' | 'off';

  /** the Wi-Fi interface to run it on (only with "on") */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9._-]{1,15}$/)
  interface?: string;
}

/** One of the Pi's Wi-Fi interfaces, as NetworkManager sees it. */
export class WifiInterface {
  /** wlan0 */
  name!: string;
  /** connected, disconnected, unavailable, ... */
  state!: string;
  /** the profile it runs, e.g. pi-hotspot; null when none */
  connection!: string | null;
  /** it runs the hotspot now */
  hotspot!: boolean;
  /** it can run a hotspot (access-point mode; many USB Wi-Fi sticks can't); null: unknown */
  ap!: boolean | null;
}

/** A Wi-Fi network seen nearby (the last scan). */
export class WifiNetwork {
  ssid!: string;
  /** 0 to 100 */
  signal!: number;
  /** needs a password */
  secure!: boolean;
}

/**
 * The Wi-Fi settings (the Network screen's Wi-Fi card): which interface
 * runs the hotspot and which joins a Wi-Fi. From the host helper's report
 * (hotspot.json); passwords never leave the Pi's root files.
 */
export class WifiSetupState {
  /** the host helper (host/network-guard) has reported */
  helper!: boolean;
  /** a choice was sent and the host helper has not applied it yet */
  applying!: boolean;
  interfaces!: WifiInterface[];
  networks!: WifiNetwork[];
  /** the interface of the hotspot now (its settings) */
  hotspotInterface!: string | null;
  /** always: runs at every start; fallback: only when the joined Wi-Fi is out of range; off: stopped on the Hotspot card (opens only when the Pi has no other connection) */
  hotspotMode!: 'always' | 'fallback' | 'off' | null;
  hotspotSsid!: string | null;
  /** the hotspot has no password (the Outpost OS image starts it open; Home warns admins): the next choice must set one */
  hotspotOpen!: boolean;
  /** the interface that joins a Wi-Fi, and its name (a saved password stays on the Pi) */
  joinInterface!: string | null;
  joinSsid!: string | null;
  /** the Wi-Fi country set on the Pi (two letters); null: none (the channels allowed everywhere) */
  country!: string | null;
  /** the Pi's host name: <hostname>.local on the joined Wi-Fi */
  hostname!: string | null;
  /** Outpost's port (PORT): http://<hostname>.local:<port> on the joined Wi-Fi */
  port!: number;
  /** unix seconds of the host helper's last report */
  appliedAt!: number | null;
  /** what went wrong with the last choice */
  error!: string | null;
}

/**
 * The Wi-Fi step's choice: the Wi-Fi country and the roles. At least one interface; not the same one for
 * both. An empty password with a Wi-Fi name the Pi already knows (from
 * Raspberry Pi Imager or outpost.conf) uses the saved one; otherwise it is
 * an open network.
 */
export class WifiSetupRequest {
  /** the interface that runs the hotspot; null: only as a fallback of the joined one */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9._-]{1,15}$/)
  hotspotInterface?: string | null;

  /** the interface that joins a Wi-Fi; null: none */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9._-]{1,15}$/)
  joinInterface?: string | null;

  /** the Wi-Fi to join */
  @IsOptional()
  @IsString()
  @MaxLength(32)
  ssid?: string;

  /** its password (WPA2: 8 to 63 characters); empty: saved or open */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  password?: string;

  /**
   * a new password for the hotspot (WPA2: 8 to 63 letters, digits or
   * punctuation, no double quote); required while it is open (hotspotOpen),
   * empty: kept as it is
   */
  @IsOptional()
  @IsString()
  @MaxLength(63)
  hotspotPassword?: string;

  /** the Wi-Fi country (ISO 3166 code, e.g. CH): which channels the radios may use; empty: left as it is */
  @IsOptional()
  @IsString()
  @Matches(/^([A-Z]{2})?$/)
  country?: string;
}
