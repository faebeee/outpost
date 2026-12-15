import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ModulesService } from '../../../platform/modules/modules.service';
import { MODULE_DIRS } from '../../../platform/storage/module-dirs';
import type { NetworkInterfaceDetail, NetworkState, SetInterfaceRequest } from '../domain/network.dto';
import { WifiStore } from '../infrastructure/wifi.store';
import { checkSet, hotspotPassword, type HotspotWifi, networkState, runningHotspot, wifiInterface } from './wifi';

/**
 * Domain "network" inside core (the module is chosen in install.sh, MODULES):
 * the Pi's interfaces and each Wi-Fi interface's job (join a network or run
 * a hotspot), through root's Wi-Fi helper (host/wifi). 404 while the module
 * is not installed; the store is made on first use, so core leaves the data
 * folder alone on an outpost without the module.
 */
@Injectable()
export class NetworkService {
  private readonly logger = new Logger('Network');
  private wifi: WifiStore | null = null;

  constructor(private readonly modules: ModulesService) {}

  installed(): boolean {
    return this.modules.isInstalled('network');
  }

  private store(): WifiStore {
    if (!this.installed()) {
      throw new NotFoundException({ statusCode: 404, message: 'Network is not installed: run ./install.sh.', module: 'network' });
    }
    this.wifi ??= new WifiStore(MODULE_DIRS.network);
    return this.wifi;
  }

  state(): NetworkState {
    const store = this.store();
    const report = store.report();
    return networkState(report, store.requestState(report));
  }

  /** One Wi-Fi interface with its hotspot's password (admins: the whole module is theirs). */
  detail(name: string): NetworkInterfaceDetail {
    const state = this.state();
    const found = wifiInterface(state, name);
    return { interface: found, hotspotPassword: found.job === 'hotspot' ? hotspotPassword(this.store().secrets(), found.name) : null, state };
  }

  /** Sends NAME's new job to the helper. */
  setInterface(name: string, body: SetInterfaceRequest): NetworkState {
    const req = checkSet(name, body, this.state());
    this.store().request(req);
    this.logger.log(`${name}: ${body.job}${body.job !== 'off' && body.ssid ? ` '${body.ssid}'` : ''} requested`);
    return this.state();
  }

  /** Asks the helper to look for networks nearby. */
  scan(): NetworkState {
    const state = this.state();
    if (!state.helper) throw new ConflictException('The Wi-Fi helper is not installed on the Pi: ./manage.sh network install-helper.');
    if (state.applying) throw new ConflictException('A change is being applied: try again in a moment.');
    this.store().request({ ACTION: 'scan' });
    return this.state();
  }

  setCountry(country: string): NetworkState {
    const state = this.state();
    if (!state.helper) throw new ConflictException('The Wi-Fi helper is not installed on the Pi: ./manage.sh network install-helper.');
    if (state.applying) throw new ConflictException('A change is being applied: try again in a moment.');
    if (!/^[A-Z]{2}$/.test(country) || country === '00') throw new BadRequestException('The Wi-Fi country is two letters, e.g. CH.');
    this.store().request({ ACTION: 'country', COUNTRY: country });
    return this.state();
  }

  /** The hotspot people join now (Connect's QR code); null when not installed or none runs. */
  hotspotWifi(): HotspotWifi | null {
    if (!this.installed()) return null;
    try {
      return runningHotspot(this.store().secrets(), this.state());
    } catch {
      return null;
    }
  }
}
