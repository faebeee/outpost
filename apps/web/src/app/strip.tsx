import { useSystemVitals } from "@outpost/api-client";
import { statusStrip, type Strip } from "@outpost/ui/outpost.js";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { hostItems } from "../features/system/hostItems";

/**
 * Core samples the Pi every 15 s while no System screen is open
 * (SAMPLE_IDLE_INTERVAL_MS): asking more often only wakes both radios.
 */
const POLL_MS = 15_000;

/**
 * The status strip: the same on every screen and mounted across routes (one
 * clock). The LED is the link to core (`CORE · LIVE / CONNECTING /
 * OFFLINE`), then the host vitals (TEMP, VOLT, CPU, MEM, DISK), the
 * installed version of Outpost (VER) and the UTC time. Screens don't add to it; their own state goes in their context line
 * or banners. Polls core's vitals over REST (GET /api/system/vitals, open
 * to every account; the System screen itself is admins only); paused in
 * hidden tabs.
 */
export function StripProvider({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [strip, setStrip] = useState<Strip | null>(null);
  const bound = useRef(false);
  useEffect(() => {
    if (!ref.current || bound.current) return;
    bound.current = true;
    setStrip(statusStrip(ref.current));
  }, []);

  const { data, isError } = useSystemVitals({ query: { refetchInterval: POLL_MS, staleTime: POLL_MS / 2 } });
  const live = !!data && !isError;
  useEffect(() => {
    if (!strip) return;
    if (isError) strip.setLink("crit", "CORE · OFFLINE");
    else strip.setLink(data ? "ok" : "cau", data ? "CORE · LIVE" : "CORE · CONNECTING");
    // values only while core answers: nothing old, nothing invented
    strip.setHost(live ? hostItems(data) : []);
  }, [strip, data, isError, live]);

  // the version stays while core is away: it is what was installed
  const version = data?.version;
  useEffect(() => {
    strip?.setItems(version ? [{ label: "VER", value: version }] : []);
  }, [strip, version]);

  return (
    <>
      <div ref={ref} />
      {children}
    </>
  );
}
