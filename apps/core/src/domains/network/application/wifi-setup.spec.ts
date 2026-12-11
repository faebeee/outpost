import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkWifiChoice, wifiSetupState } from './wifi-setup';

const report = {
  applied_at: 100,
  request: 'wifi',
  connection: 'pi-hotspot',
  error: 'Could not join',
  hostname: 'outpost',
  wifi_devices: [
    { device: 'wlan0', state: 'connected', connection: 'pi-hotspot', ap: true },
    { device: 'wlan1', state: 'disconnected', connection: '', ap: false },
    { device: 'wlan2', state: 'disconnected', connection: '', ap: 'maybe' },
    { device: '' },
    'junk',
  ],
  networks: [
    { ssid: 'Home', signal: 120, secure: true },
    { ssid: 'Cafe', signal: 40, secure: false },
    { ssid: '', signal: 10 },
  ],
  wifi: { hotspot_iface: 'wlan0', hotspot_mode: 'always', client_iface: 'wlan1', ssid: 'Home', country: 'CH' },
};

describe('wifiSetupState', () => {
  it('reads the host helper report', () => {
    const s = wifiSetupState(report, { requested: 'wifi', at: 90 }, 'Outpost');
    assert.equal(s.helper, true);
    assert.equal(s.applying, false);
    assert.deepEqual(
      s.interfaces.map((i) => [i.name, i.hotspot, i.connection, i.ap]),
      [
        ['wlan0', true, 'pi-hotspot', true],
        ['wlan1', false, null, false],
        ['wlan2', false, null, null],
      ],
    );
    assert.deepEqual(s.networks, [
      { ssid: 'Home', signal: 100, secure: true },
      { ssid: 'Cafe', signal: 40, secure: false },
    ]);
    assert.equal(s.hotspotInterface, 'wlan0');
    assert.equal(s.joinInterface, 'wlan1');
    assert.equal(s.joinSsid, 'Home');
    assert.equal(s.hotspotSsid, 'Outpost');
    assert.equal(s.error, 'Could not join');
    assert.equal(s.country, 'CH');
  });

  it('has no country without a valid one', () => {
    for (const country of ['00', 'ch', 'CHE', 7, undefined]) {
      assert.equal(wifiSetupState({ ...report, wifi: { ...report.wifi, country } }, { requested: null, at: null }, null).country, null, String(country));
    }
  });

  it('is applying while a newer request waits', () => {
    assert.equal(wifiSetupState(report, { requested: 'wifi', at: 101 }, null).applying, true);
    assert.equal(wifiSetupState(report, { requested: 'on', at: 101 }, null).applying, false);
  });

  it('joins on the hotspot interface in fallback mode', () => {
    const s = wifiSetupState({ ...report, wifi: { hotspot_iface: 'wlan0', hotspot_mode: 'fallback', client_iface: '', ssid: 'Home' } }, { requested: null, at: null }, null);
    assert.equal(s.joinInterface, 'wlan0');
  });

  it('off mode: kept, joining on CLIENT_IFACE, else on the hotspot interface', () => {
    const off = (client_iface: string) =>
      wifiSetupState({ ...report, wifi: { hotspot_iface: 'wlan0', hotspot_mode: 'off', client_iface, ssid: 'Home' } }, { requested: null, at: null }, null);
    assert.equal(off('wlan1').hotspotMode, 'off');
    assert.equal(off('wlan1').joinInterface, 'wlan1');
    assert.equal(off('').joinInterface, 'wlan0');
    assert.equal(wifiSetupState({ ...report, wifi: { hotspot_mode: 'sometimes' } }, { requested: null, at: null }, null).hotspotMode, null);
  });

  it('has nothing without a report', () => {
    const s = wifiSetupState(null, { requested: null, at: null }, null);
    assert.equal(s.helper, false);
    assert.deepEqual(s.interfaces, []);
  });
});

describe('checkWifiChoice', () => {
  const state = wifiSetupState(report, { requested: null, at: null }, null);

  it('takes a hotspot and a joined Wi-Fi on two interfaces', () => {
    assert.deepEqual(checkWifiChoice({ hotspotInterface: 'wlan0', joinInterface: 'wlan1', ssid: 'Home', password: 'secret123', country: 'DE' }, state), {
      hotspotIface: 'wlan0',
      joinIface: 'wlan1',
      ssid: 'Home',
      password: 'secret123',
      country: 'DE',
      hotspotPassword: '',
    });
  });

  it('refuses a hotspot on an interface without access-point mode, takes one of unknown mode', () => {
    assert.throws(() => checkWifiChoice({ hotspotInterface: 'wlan1', joinInterface: 'wlan0', ssid: 'Home' }, state), /can't run a hotspot/);
    assert.equal(checkWifiChoice({ hotspotInterface: 'wlan2', joinInterface: 'wlan1', ssid: 'Home' }, state).hotspotIface, 'wlan2');
    // joining a Wi-Fi needs no access-point mode
    assert.equal(checkWifiChoice({ joinInterface: 'wlan1', ssid: 'Home' }, state).joinIface, 'wlan1');
  });

  it('drops the Wi-Fi without an interface to join it', () => {
    assert.deepEqual(checkWifiChoice({ hotspotInterface: 'wlan0', ssid: 'Home', password: 'secret123' }, state), {
      hotspotIface: 'wlan0',
      joinIface: '',
      ssid: '',
      password: '',
      country: '',
      hotspotPassword: '',
    });
  });

  it('refuses what the host helper would', () => {
    const bad = [
      {},
      { hotspotInterface: 'wlan0', joinInterface: 'wlan0', ssid: 'Home' },
      { hotspotInterface: 'eth0' },
      { joinInterface: 'wlan1' },
      { joinInterface: 'wlan1', ssid: 'Ho"me' },
      { joinInterface: 'wlan1', ssid: 'Home', password: 'short' },
      { joinInterface: 'wlan1', ssid: 'Home', password: 'line\nbreak1' },
      { joinInterface: 'wlan1', ssid: 'x'.repeat(33) },
      { hotspotInterface: 'wlan0', country: '00' },
      { hotspotInterface: 'wlan0', country: 'ch' },
      { hotspotInterface: 'wlan0', hotspotPassword: 'short' },
      { hotspotInterface: 'wlan0', hotspotPassword: 'with"quote' },
      { hotspotInterface: 'wlan0', hotspotPassword: 'line\nbreak1' },
      { hotspotInterface: 'wlan0', hotspotPassword: 'x'.repeat(64) },
    ];
    for (const body of bad) assert.throws(() => checkWifiChoice(body, state), Error, JSON.stringify(body));
  });

  it('needs the host helper and the hotspot fallback', () => {
    assert.equal(checkWifiChoice({ hotspotInterface: 'wlan0' }, state).hotspotIface, 'wlan0');
    assert.throws(() => checkWifiChoice({ hotspotInterface: 'wlan0' }, { ...state, helper: false }), /host helper/);
    assert.throws(() => checkWifiChoice({ hotspotInterface: 'wlan0' }, { ...state, hotspotMode: null }), /hotspot fallback/);
  });

  it('reads whether the hotspot is open', () => {
    assert.equal(state.hotspotOpen, false);
    assert.equal(wifiSetupState({ ...report, wifi: { ...report.wifi, hotspot_open: true } }, { requested: null, at: null }, null).hotspotOpen, true);
  });

  it('needs a hotspot password while the hotspot is open, whatever the mode', () => {
    const open = { ...state, hotspotOpen: true };
    assert.throws(() => checkWifiChoice({ hotspotInterface: 'wlan0' }, open), /choose a password/);
    assert.throws(() => checkWifiChoice({ joinInterface: 'wlan1', ssid: 'Home' }, open), /choose a password/);
    assert.equal(checkWifiChoice({ hotspotInterface: 'wlan0', hotspotPassword: 'good pass 1!' }, open).hotspotPassword, 'good pass 1!');
    // set already: empty keeps it, a new one replaces it
    assert.equal(checkWifiChoice({ hotspotInterface: 'wlan0' }, state).hotspotPassword, '');
    assert.equal(checkWifiChoice({ hotspotInterface: 'wlan0', hotspotPassword: 'newsecret' }, state).hotspotPassword, 'newsecret');
  });

  it('allows an empty password (saved or open) and a 64-digit key', () => {
    assert.equal(checkWifiChoice({ joinInterface: 'wlan1', ssid: 'Cafe' }, state).password, '');
    assert.equal(checkWifiChoice({ joinInterface: 'wlan1', ssid: 'Home', password: 'a'.repeat(64) }, state).password.length, 64);
  });
});
