// ./manage.sh network status: the Network screen's state as text for the
// terminal (no control characters from the report get through).
import type { NetworkState } from '../domain/network.dto';

// eslint-disable-next-line no-control-regex
const clean = (s: string | null | undefined) => (s ?? '').replace(/[\u0000-\u001f\u007f]/g, '?');

/** One line per interface, then the rescue hotspot, the country and the last error. */
export function statusText(s: NetworkState): string {
  if (!s.helper) return 'Wi-Fi helper: not installed (./manage.sh network install-helper)\n';
  const rows = s.interfaces.map((i) => {
    const job =
      i.type === 'ethernet'
        ? 'cable'
        : i.rescue
          ? `rescue hotspot ${clean(s.rescue.ssid)}`
          : i.job === 'join'
            ? `joins ${clean(i.ssid)}`
            : i.job === 'hotspot'
              ? `hotspot ${clean(i.ssid)}`
              : `not used by Outpost${i.connection ? ` (${clean(i.connection)})` : ''}`;
    return `${clean(i.name).padEnd(10)} ${clean(i.state).padEnd(14)} ${clean(i.address ?? '-').padEnd(16)} ${job}\n`;
  });
  return (
    `${'INTERFACE'.padEnd(10)} ${'STATE'.padEnd(14)} ${'ADDRESS'.padEnd(16)} JOB\n` +
    rows.join('') +
    `Country:   ${s.country ?? 'none set'}\n` +
    `Rescue:    ${clean(s.rescue.ssid)}${s.rescue.device ? ` runs on ${clean(s.rescue.device)}` : ' (opens at boot when the Pi has no connection)'}\n` +
    (s.applying ? 'Applying a change...\n' : '') +
    (s.error ? `Last change failed: ${clean(s.error)}\n` : '')
  );
}
