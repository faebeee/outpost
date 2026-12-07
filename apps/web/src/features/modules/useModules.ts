import {
  getModulesListQueryKey,
  modulesControl,
  useModulesList,
  type ModuleStatus,
} from "@outpost/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { translate, useLocale, type Locale } from "../../app/i18n";
import { useSocketEvent } from "../../app/realtime";
import { moduleMessages } from "./messages";

type ModulesList = { modules: ModuleStatus[] };

/** A module's name and tile line in the language in use (core sends English). */
export function localizeModule<M extends Pick<ModuleStatus, "id" | "label" | "description">>(m: M, locale?: Locale): M {
  const t = translate(moduleMessages, locale);
  const label = `label.${m.id}`;
  const desc = `desc.${m.id}`;
  return {
    ...m,
    label: label in moduleMessages.en ? t(label as "label.maps") : m.label,
    description: desc in moduleMessages.en ? t(desc as "desc.maps") : m.description,
  };
}

/**
 * Installed modules and their state: reloaded when core says the list
 * changed (/modules), else polled slowly; every few seconds only while the
 * live connection is down (one request per screen and device wakes the
 * Pi's and the phone's radio).
 */
export function useModules() {
  const locale = useLocale();
  const qc = useQueryClient();
  const { connected } = useSocketEvent("/modules", "changed", () => {
    void qc.invalidateQueries({ queryKey: getModulesListQueryKey() });
  });
  const select = useCallback(
    <D extends ModulesList>(data: D): D => ({ ...data, modules: data.modules.map((m) => localizeModule(m, locale)) }),
    [locale],
  );
  return useModulesList({ query: { refetchInterval: connected ? 60_000 : 4000, staleTime: 2000, select } });
}

export function useModule(id: string): ModuleStatus | undefined {
  return useModules().data?.modules.find((m) => m.id === id);
}

/** A feature (Board, Supplies, Chat, ...: `switchable`) an admin turned off: hidden for everyone, its data kept. */
export function isTurnedOff(m: ModuleStatus | undefined): boolean {
  return !!m && m.switchable && !m.enabled;
}

/** Shown in the nav, on Home and in the go-to menu: installed, and not a feature that is turned off. */
export function isAvailable(m: ModuleStatus | undefined): m is ModuleStatus {
  return !!m && m.installed && !isTurnedOff(m);
}

/** A module's container runs (core itself always does; a feature while it is on). */
export function isRunning(m: ModuleStatus | undefined): boolean {
  return isAvailable(m) && (!m.optional || m.state === "running");
}

/** Whether another feature's data may be used here (Maps drawing missions, a briefing's notes): it is on. */
export function useFeatureOn(id: string): boolean {
  return isRunning(useModule(id));
}

/** Start/stop a module (admins only; core answers 403 otherwise). */
export function useControlModule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "start" | "stop" }) =>
      (await modulesControl(id, action)).module,
    onSettled: () => qc.invalidateQueries({ queryKey: getModulesListQueryKey() }),
  });
}
