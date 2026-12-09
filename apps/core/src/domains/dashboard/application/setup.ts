// The first steps after an install (GET /api/dashboard/setup, admins): what
// an admin usually sets up before Outpost is useful, and what is done.
// Only facts core can see; the web app adds "this device uses HTTPS".
import type { DashboardSetup, DashboardSetupStep } from '../domain/dashboard.dto';

export interface SetupFacts {
  /**
   * the Wi-Fi settings (Network module with its host helper and the hotspot
   * fallback): done once the first start's Wi-Fi setup applied and the
   * hotspot has a password; null: no step (nothing to set up there)
   */
  wifi: { done: boolean } | null;
  /** accounts, the first admin included */
  accounts: number;
  /** null: the module isn't installed (no step) */
  mapRegions: number | null;
  books: number | null;
  supplyItems: number | null;
  /** a backup was made (the activity log remembers it after its file is gone) */
  backupMade: boolean;
}

/** The steps in the order they are worth doing; a module not installed has none. */
export function setupSteps(f: SetupFacts): DashboardSetup {
  const steps: DashboardSetupStep[] = [];
  // first: the Outpost OS image's hotspot is open until it has a password
  if (f.wifi) steps.push({ id: 'wifi', done: f.wifi.done, count: 0 });
  steps.push({ id: 'accounts', done: f.accounts > 1, count: f.accounts });
  if (f.mapRegions !== null) steps.push({ id: 'maps', done: f.mapRegions > 0, count: f.mapRegions });
  if (f.books !== null) steps.push({ id: 'library', done: f.books > 0, count: f.books });
  if (f.supplyItems !== null) steps.push({ id: 'supplies', done: f.supplyItems > 0, count: f.supplyItems });
  steps.push({ id: 'backup', done: f.backupMade, count: f.backupMade ? 1 : 0 });
  return { steps };
}
