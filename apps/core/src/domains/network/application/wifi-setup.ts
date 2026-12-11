// The Wi-Fi settings (the Network screen's Wi-Fi card, for admins; Home
// warns them while the hotspot is open): the host helper's
// report (hotspot.json, written as root by host/network-guard's
// outpost-network-hotspot.sh) as the API's view, and the checks on a choice
// before it goes to the host helper (which checks it again).
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { WifiInterface, WifiNetwork, WifiSetupRequest, WifiSetupState } from '../domain/network.dto';
import type { HotspotReport } from '../infrastructure/network.store';

/** what the host helper lists at most */
const MAX_INTERFACES = 8;
const MAX_NETWORKS = 40;

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v ? Array.from(v).slice(0, max).join('') : null);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The setup's view of the host helper's report and the last request. */
export function wifiSetupState(
  report: HotspotReport | null,
  request: { requested: string | null; at: number | null },
  hotspotSsid: string | null,
  port = 8080,
): WifiSetupState {
  const r: Record<string, unknown> = isObject(report) ? report : {};
  const interfaces: WifiInterface[] = (Array.isArray(r.wifi_devices) ? r.wifi_devices : [])
    .filter(isObject)
    .slice(0, MAX_INTERFACES)
    .flatMap((d) => {
      const name = str(d.device, 15);
      if (!name) return [];
      const connection = str(d.connection, 64);
      const ap = typeof d.ap === 'boolean' ? d.ap : null;
      return [{ name, state: str(d.state, 40) ?? 'unknown', connection, hotspot: connection === (str(r.connection, 64) ?? 'pi-hotspot'), ap }];
    });
  const networks: WifiNetwork[] = (Array.isArray(r.networks) ? r.networks : [])
    .filter(isObject)
    .slice(0, MAX_NETWORKS)
    .flatMap((n) => {
      const ssid = str(n.ssid, 32);
      if (!ssid) return [];
      const signal = typeof n.signal === 'number' && Number.isFinite(n.signal) ? Math.max(0, Math.min(100, Math.round(n.signal))) : 0;
      return [{ ssid, signal, secure: n.secure !== false }];
    });
  const wifi: Record<string, unknown> = isObject(r.wifi) ? r.wifi : {};
  const mode = wifi.hotspot_mode === 'always' || wifi.hotspot_mode === 'fallback' || wifi.hotspot_mode === 'off' ? wifi.hotspot_mode : null;
  const appliedAt = typeof r.applied_at === 'number' ? r.applied_at : null;
  const asked = request.requested === 'wifi' || request.requested === 'scan';
  return {
    helper: report !== null,
    applying: report !== null && asked && request.at !== null && request.at > (appliedAt ?? 0),
    interfaces,
    networks,
    hotspotInterface: str(wifi.hotspot_iface, 15),
    hotspotMode: mode,
    hotspotSsid,
    hotspotOpen: wifi.hotspot_open === true,
    // in fallback mode the joined interface is the hotspot's (WIFI_IFACE); off: CLIENT_IFACE, else WIFI_IFACE
    joinInterface: wifi.ssid
      ? mode === 'always'
        ? str(wifi.client_iface, 15)
        : mode === 'off'
          ? (str(wifi.client_iface, 15) ?? str(wifi.hotspot_iface, 15))
          : str(wifi.hotspot_iface, 15)
      : null,
    joinSsid: str(wifi.ssid, 32),
    country: typeof wifi.country === 'string' && /^[A-Z]{2}$/.test(wifi.country) && wifi.country !== '00' ? wifi.country : null,
    hostname: str(r.hostname, 63),
    port,
    appliedAt,
    // only the Wi-Fi step's own errors
    error: r.request === 'wifi' ? str(r.error, 300) : null,
  };
}

/** The choice as the host helper takes it (wifi-setup.request). */
export interface WifiChoice {
  hotspotIface: string;
  joinIface: string;
  ssid: string;
  password: string;
  /** two letters, or empty: left as it is */
  country: string;
  /** the hotspot's new password, or empty: kept */
  hotspotPassword: string;
}

/** The choice as the host helper takes it, or 400/409. */
export function checkWifiChoice(
  body: WifiSetupRequest,
  state: WifiSetupState,
): WifiChoice {
  if (!state.helper) throw new ConflictException('The Wi-Fi setup needs the host helper: sudo outpost network install-guard on the Pi.');
  if (!state.hotspotMode) throw new ConflictException('The hotspot fallback is not installed (host/hotspot-pi): the Wi-Fi settings need it.');
  const hotspotIface = body.hotspotInterface ?? '';
  const joinIface = body.joinInterface ?? '';
  const country = body.country ?? '';
  if (country && (!/^[A-Z]{2}$/.test(country) || country === '00')) throw new BadRequestException('The Wi-Fi country is two letters, e.g. CH.');
  const known = new Set(state.interfaces.map((i) => i.name));
  if (!hotspotIface && !joinIface) throw new BadRequestException('Choose an interface for the hotspot or for joining a Wi-Fi.');
  for (const i of [hotspotIface, joinIface]) {
    if (i && !known.has(i)) throw new BadRequestException(`'${i}' is not a Wi-Fi interface of this Pi.`);
  }
  if (hotspotIface === joinIface) throw new BadRequestException("One interface can't run the hotspot and join a Wi-Fi.");
  if (hotspotIface && state.interfaces.find((i) => i.name === hotspotIface)?.ap === false) {
    throw new BadRequestException(`'${hotspotIface}' can't run a hotspot (no access-point mode): choose another interface for it.`);
  }
  // the hotspot's password: required while it is open (even joining a Wi-Fi, it opens again as the fallback)
  const hotspotPassword = body.hotspotPassword ?? '';
  if (hotspotPassword && (hotspotPassword.length < 8 || hotspotPassword.length > 63 || !/^[\x20-\x7e]+$/.test(hotspotPassword) || hotspotPassword.includes('"'))) {
    throw new BadRequestException('The hotspot password must be 8 to 63 characters (letters, digits, punctuation, no double quote).');
  }
  if (!hotspotPassword && state.hotspotOpen) throw new BadRequestException('The hotspot is open: choose a password for it (8 to 63 characters).');
  if (!joinIface) return { hotspotIface, joinIface, ssid: '', password: '', country, hotspotPassword };
  const ssid = body.ssid ?? '';
  const password = body.password ?? '';
  // eslint-disable-next-line no-control-regex
  const bad = /[\u0000-\u001f\u007f"]/;
  if (!ssid || Buffer.byteLength(ssid) > 32) throw new BadRequestException('The Wi-Fi name must be 1 to 32 bytes.');
  if (bad.test(ssid) || bad.test(password)) throw new BadRequestException('The Wi-Fi name and password must not contain control characters or double quotes.');
  if (password && !/^[0-9A-Fa-f]{64}$/.test(password) && (password.length < 8 || password.length > 63 || !/^[\x20-\x7e]+$/.test(password))) {
    throw new BadRequestException('The Wi-Fi password must be 8 to 63 characters (letters, digits, punctuation).');
  }
  return { hotspotIface, joinIface, ssid, password, country, hotspotPassword };
}
