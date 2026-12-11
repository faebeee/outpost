// The Network screen's view of root's Wi-Fi helper (host/wifi): its report
// (wifi.json) as the API's state, and the checks on a change before it goes
// to the helper (which checks it again). No I/O here.
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { NetworkInterface, NetworkState, SetInterfaceRequest, WifiNetwork } from '../domain/network.dto';
import type { Report, RequestState, WifiRequest } from '../infrastructure/wifi.store';

/** what the helper lists at most */
const MAX_INTERFACES = 16;
const MAX_NETWORKS = 40;

/** A plain interface name (the helper accepts the same). */
export const IFACE_RE = /^[A-Za-z0-9._-]{1,15}$/;

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v ? Array.from(v).slice(0, max).join('') : null);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** One interface of the report, or null when it is not one. */
function iface(d: unknown): NetworkInterface | null {
  if (!isObject(d)) return null;
  const name = str(d.device, 15);
  if (!name || !IFACE_RE.test(name)) return null;
  const type = d.type === 'wifi' || d.type === 'ethernet' ? d.type : null;
  if (!type) return null;
  const state = str(d.state, 60) ?? 'unknown';
  const wifi = type === 'wifi';
  const job = d.job === 'join' || d.job === 'hotspot' ? d.job : 'off';
  return {
    name,
    type,
    state,
    connected: state.startsWith('connected'),
    connection: str(d.connection, 64),
    address: str(d.address, 45),
    canHotspot: wifi && typeof d.ap === 'boolean' ? d.ap : null,
    job: wifi ? job : null,
    ssid: wifi && job !== 'off' ? str(d.ssid, 32) : null,
    rescue: wifi && d.rescue === true,
  };
}

/** The state of the Pi's network from the helper's REPORT (null: it never reported). */
export function networkState(report: Report | null, req: RequestState): NetworkState {
  const r: Record<string, unknown> = report ?? {};
  const interfaces = (Array.isArray(r.interfaces) ? r.interfaces : [])
    .slice(0, MAX_INTERFACES)
    .map(iface)
    .filter((i): i is NetworkInterface => i !== null)
    // Wi-Fi first, then cables, each by name
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'wifi' ? -1 : 1));
  const networks: WifiNetwork[] = (Array.isArray(r.networks) ? r.networks : [])
    .filter(isObject)
    .slice(0, MAX_NETWORKS)
    .flatMap((n) => {
      const ssid = str(n.ssid, 32);
      if (!ssid) return [];
      const signal = typeof n.signal === 'number' && Number.isFinite(n.signal) ? Math.max(0, Math.min(100, Math.round(n.signal))) : 0;
      return [{ ssid, signal, secure: n.secure !== false }];
    });
  const rescue: Record<string, unknown> = isObject(r.rescue) ? r.rescue : {};
  const country = str(r.country, 2);
  return {
    helper: report !== null,
    applying: req.applying,
    applyingInterface: req.applyingInterface,
    reportedAt: typeof r.applied_at === 'number' ? r.applied_at : null,
    error: req.error,
    errorInterface: req.errorInterface,
    interfaces,
    networks,
    country: country && /^[A-Z]{2}$/.test(country) && country !== '00' ? country : null,
    hostname: str(r.hostname, 63),
    rescue: { ssid: str(rescue.ssid, 32) ?? 'Outpost', device: str(rescue.device, 15) },
  };
}

/** The Wi-Fi interface NAME of STATE, or 404. */
export function wifiInterface(state: NetworkState, name: string): NetworkInterface {
  const found = state.interfaces.find((i) => i.name === name && i.type === 'wifi');
  if (!found) throw new NotFoundException(`'${name.slice(0, 20)}' is not a Wi-Fi interface of this Pi.`);
  return found;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** A change of NAME's job as the helper takes it, or 400/404/409. */
export function checkSet(name: string, body: SetInterfaceRequest, state: NetworkState): WifiRequest {
  if (!state.helper) throw new ConflictException('The Wi-Fi helper is not installed on the Pi: ./manage.sh network install-helper.');
  if (state.applying) throw new ConflictException('A change is being applied: try again in a moment.');
  const found = wifiInterface(state, name);
  if (body.job === 'off') return { ACTION: 'set', IFACE: found.name, MODE: 'off', SSID: '', PASSWORD: '' };
  const ssid = body.ssid ?? '';
  const password = body.password ?? '';
  if (!ssid || Buffer.byteLength(ssid) > 32 || CONTROL.test(ssid)) throw new BadRequestException('The network name must be 1 to 32 bytes, without control characters.');
  const hex = body.job === 'join' && /^[0-9A-Fa-f]{64}$/.test(password);
  if (password && !hex && (password.length < 8 || password.length > 63 || !/^[\x20-\x7e]+$/.test(password))) {
    throw new BadRequestException('The password must be 8 to 63 characters (letters, digits, punctuation), or empty for an open network.');
  }
  if (body.job === 'hotspot' && found.canHotspot === false) {
    throw new BadRequestException(`'${found.name}' can't run a hotspot (no access-point mode): choose another interface.`);
  }
  return { ACTION: 'set', IFACE: found.name, MODE: body.job, SSID: ssid, PASSWORD: password };
}

/** A hotspot's name and password, for the join QR codes (Connect). */
export interface HotspotWifi {
  ssid: string;
  password: string | null;
  /** the interface it runs on */
  device: string | null;
}

/**
 * The hotspot people join (wifi-secrets.json): the first one of Outpost's
 * that runs, else the rescue hotspot while it runs; null: none.
 */
export function runningHotspot(secrets: Report | null, state: NetworkState): HotspotWifi | null {
  const s: Record<string, unknown> = secrets ?? {};
  const pick = (h: Record<string, unknown>, device: string | null): HotspotWifi | null => {
    const ssid = str(h.ssid, 32);
    return ssid ? { ssid, password: str(h.password, 63), device } : null;
  };
  for (const h of (Array.isArray(s.hotspots) ? s.hotspots : []).filter(isObject)) {
    if (h.active === true) {
      const device = str(h.device, 15);
      const w = pick(h, device && IFACE_RE.test(device) ? device : null);
      if (w) return w;
    }
  }
  if (state.rescue.device && isObject(s.rescue)) return pick(s.rescue, state.rescue.device);
  return null;
}

/** The password of NAME's hotspot (wifi-secrets.json), or null. */
export function hotspotPassword(secrets: Report | null, name: string): string | null {
  const s: Record<string, unknown> = secrets ?? {};
  const h = (Array.isArray(s.hotspots) ? s.hotspots : []).filter(isObject).find((x) => x.device === name);
  return h ? str(h.password, 63) : null;
}
