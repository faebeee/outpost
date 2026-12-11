import { Injectable } from '@nestjs/common';
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { CA_PATH } from '../../../platform/tls/routes';
import { hotspotName, permittedIp, TlsService } from '../../../platform/tls/tls.service';
import { NetworkService } from '../../network/application/network.service';
import { CaptivePortalService } from './captive-portal.service';
import type { ConnectAddress, ConnectInfo, ConnectWifi, SetWifiRequest } from '../domain/connect.dto';
import { ConnectStore } from '../infrastructure/connect.store';

/** Interfaces that never face people: containers, bridges, VPN-less virtual links. */
const INTERNAL_IFACE = /^(lo|podman|cni|veth|docker|br-|virbr|vnet|flannel|cali|kube)/;

/**
 * Every address a phone may reach Outpost on: one per local IPv4 address
 * of the host's interfaces (the hotspot's first), plus the hotspot's name
 * (host/hotspot-name). SCHEME is https while HTTPS is on. With the
 * captive portal on (HOTSPOT_PORTAL) the helper sends ports 80 and 443 of
 * the hotspot to core, so the name goes without a port.
 */
export function connectAddresses(
  ifaces: Record<string, NetworkInterfaceInfo[] | undefined>,
  opts: { scheme: 'http' | 'https'; port: number; hotspotIface: string | null; hotspotName: string | null; hotspotPortal?: boolean },
): ConnectAddress[] {
  const base = (host: string, defaultPort = false) =>
    `${opts.scheme}://${host}${defaultPort || (opts.scheme === 'http' && opts.port === 80) || (opts.scheme === 'https' && opts.port === 443) ? '' : `:${opts.port}`}`;
  const out: ConnectAddress[] = [];
  for (const [name, addrs] of Object.entries(ifaces)) {
    if (INTERNAL_IFACE.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal || !permittedIp(a.address)) continue;
      const hotspot = name === opts.hotspotIface;
      const label = hotspot ? 'Hotspot' : /^(wl|wlan)/.test(name) ? `Wi-Fi (${name})` : /^(eth|en)/.test(name) ? `Cable (${name})` : /^(tailscale|wg|tun)/.test(name) ? `VPN (${name})` : name;
      out.push({ url: base(a.address), label, hotspot });
    }
  }
  if (opts.hotspotName) out.push({ url: base(`${opts.hotspotName}.local`, opts.hotspotPortal), label: 'Name on the hotspot', hotspot: true });
  return out.sort((a, b) => Number(b.hotspot) - Number(a.hotspot));
}

/**
 * Domain "connect": what someone needs to get a phone onto outpost: the
 * Wi-Fi (the hotspot's, from the network module's host helper, or one an
 * admin set), the addresses, and how to trust the HTTPS certificate.
 * Everyone logged in sees it, the Wi-Fi password included: showing the QR
 * code to a newcomer is the point.
 */
@Injectable()
export class ConnectService {
  constructor(
    private readonly store: ConnectStore,
    private readonly network: NetworkService,
    private readonly tls: TlsService,
    private readonly portal: CaptivePortalService,
  ) {}

  async info(user: SessionUser | undefined): Promise<ConnectInfo> {
    // the hotspot that runs now (root's Wi-Fi helper reports it); null: none, or no Network module
    const hotspot = this.network.hotspotWifi();
    const name = await hotspotName();
    const custom = this.store.get();
    let wifi: ConnectWifi | null = null;
    let wifiNote: string | null = null;
    if (custom) wifi = { ...custom, source: 'custom' };
    else if (hotspot) wifi = { ssid: hotspot.ssid, password: hotspot.password, hidden: false, source: 'hotspot' };
    else {
      wifiNote = 'No Wi-Fi known. An admin can enter the network people should join below.';
    }
    const cert = this.tls.cert();
    const hotspotIface = hotspot?.device ?? null;
    return {
      wifi,
      wifiNote,
      addresses: connectAddresses(networkInterfaces(), {
        scheme: cert ? 'https' : 'http',
        port: Number(process.env.PORT) || 8080,
        hotspotIface,
        hotspotName: name,
        hotspotPortal: this.portal.mode() !== 'off',
      }),
      secure: {
        enabled: !!cert,
        caUrl: cert ? CA_PATH : null,
        fingerprint: this.tls.caFingerprint(),
        covers: (() => {
          const c = this.tls.covered();
          return [...c.dns, ...c.ips];
        })(),
      },
      canEdit: user?.role === 'admin',
    };
  }

  async setWifi(body: SetWifiRequest): Promise<void> {
    await this.store.set({ ssid: body.ssid, password: body.password ?? null, hidden: body.hidden === true });
  }

  async clearWifi(): Promise<void> {
    await this.store.set(null);
  }
}
