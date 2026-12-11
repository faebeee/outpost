import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** One of the Pi's interfaces: a Wi-Fi interface (each does one job) or a cable (shown only). */
export class NetworkInterface {
  /** wlan0, eth0 */
  name!: string;
  type!: 'wifi' | 'ethernet';
  /** NetworkManager's state: connected, disconnected, unavailable, ... */
  state!: string;
  /** connected (also: running a hotspot) */
  connected!: boolean;
  /** the NetworkManager profile it runs now (an Outpost one, or e.g. Raspberry Pi Imager's) */
  connection!: string | null;
  /** its IPv4 address */
  address!: string | null;
  /** Wi-Fi: it can run a hotspot (access-point mode; many USB sticks can't); null: unknown or a cable */
  canHotspot!: boolean | null;
  /** Wi-Fi: its job set on the Network screen; off: none (the interface is left alone); null: a cable */
  job!: 'join' | 'hotspot' | 'off' | null;
  /** the network it joins or the hotspot's name (job join or hotspot) */
  ssid!: string | null;
  /** the rescue hotspot runs on it (opened at boot because the Pi had no connection) */
  rescue!: boolean;
}

/** A Wi-Fi network seen nearby. */
export class WifiNetwork {
  ssid!: string;
  /** 0 to 100 */
  signal!: number;
  /** has a password */
  secure!: boolean;
}

/** The rescue hotspot: opened at boot when the Pi has no connection at all. */
export class RescueHotspot {
  ssid!: string;
  /** the interface it runs on now; null: not running */
  device!: string | null;
}

/** The Pi's network: every interface, the networks nearby, the Wi-Fi country. */
export class NetworkState {
  /** the Wi-Fi helper (host/wifi) has reported; without it nothing can be changed */
  helper!: boolean;
  /** a change was sent and the helper has not answered it yet */
  applying!: boolean;
  /** the interface that change is for */
  applyingInterface!: string | null;
  /** unix seconds of the helper's last report (the Pi's clock) */
  reportedAt!: number | null;
  /** the last change failed: why (it was undone) */
  error!: string | null;
  /** the interface that error is about */
  errorInterface!: string | null;
  interfaces!: NetworkInterface[];
  networks!: WifiNetwork[];
  /** the Wi-Fi country (two letters); null: none set (only the channels allowed everywhere) */
  country!: string | null;
  /** the Pi's host name (http://<hostname>.local) */
  hostname!: string | null;
  rescue!: RescueHotspot;
}

/** One Wi-Fi interface with what its sub page needs. */
export class NetworkInterfaceDetail {
  interface!: NetworkInterface;
  /** the hotspot's password (job hotspot; admins only, like the whole module); null: open or none */
  hotspotPassword!: string | null;
  state!: NetworkState;
}

/** A Wi-Fi interface's new job. */
export class SetInterfaceRequest {
  @IsIn(['join', 'hotspot', 'off'])
  job!: 'join' | 'hotspot' | 'off';

  /** the network to join, or the hotspot's name (join, hotspot): 1 to 32 bytes */
  @IsOptional()
  @IsString()
  @MaxLength(32)
  ssid?: string;

  /** its password: empty for an open network; 8 to 63 characters (or 64 hex digits to join) */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  password?: string;
}

/** The Wi-Fi country. */
export class SetCountryRequest {
  @IsString()
  @Matches(/^[A-Z]{2}$/)
  country!: string;
}
