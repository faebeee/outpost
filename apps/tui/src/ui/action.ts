import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { refresh } from "../live";
import { errorText } from "./format";
import { useFrame } from "./frame";

/**
 * Runs one change at a time: `busy` while it runs, the outcome in the status
 * line, then the queries under `prefixes` read again.
 */
export function useAction(...prefixes: string[]) {
  const { flash } = useFrame();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (what: () => Promise<unknown>, ok?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      await what();
      if (ok) flash(ok);
      return true;
    } catch (err) {
      flash(errorText(err), "crit");
      return false;
    } finally {
      setBusy(false);
      if (prefixes.length) refresh(qc, ...prefixes);
    }
  };
  return { busy, run };
}
