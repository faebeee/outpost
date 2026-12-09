// The first steps after an install (GET /api/dashboard/setup, admins): what
// an admin usually sets up before Outpost is useful, and what is done.
// Only facts core can see; the web app adds "this device uses HTTPS".
import type { DashboardSetup, DashboardSetupStep } from '../domain/dashboard.dto';

export interface SetupFacts {
  /** accounts, the first admin included */
  accounts: number;
  /** where maps, books and files go was chosen; null: no choice here (no storage helper) */
  storageChosen: boolean | null;
  /** null: the module isn't installed (no step) */
  mapRegions: number | null;
  books: number | null;
  supplyItems: number | null;
  /** a backup was made (the activity log remembers it after its file is gone) */
  backupMade: boolean;
}

/** The steps in the order they are worth doing; a module not installed has none. */
export function setupSteps(f: SetupFacts): DashboardSetup {
  const steps: DashboardSetupStep[] = [{ id: 'accounts', done: f.accounts > 1, count: f.accounts }];
  // before the downloads: they go where this says
  if (f.storageChosen !== null) steps.push({ id: 'storage', done: f.storageChosen, count: f.storageChosen ? 1 : 0 });
  if (f.mapRegions !== null) steps.push({ id: 'maps', done: f.mapRegions > 0, count: f.mapRegions });
  if (f.books !== null) steps.push({ id: 'library', done: f.books > 0, count: f.books });
  if (f.supplyItems !== null) steps.push({ id: 'supplies', done: f.supplyItems > 0, count: f.supplyItems });
  steps.push({ id: 'backup', done: f.backupMade, count: f.backupMade ? 1 : 0 });
  return { steps };
}
