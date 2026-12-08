import { createContext, useContext, useEffect } from "react";

/**
 * What a screen tells the frame: that it is taking text (so the frame's
 * keys, 1-6, Tab and q, type into the field instead), and a short message
 * for the status line.
 */
export interface Frame {
  /** true takes one hold, false gives one back (see useTyping) */
  setTyping: (on: boolean) => void;
  flash: (text: string, tone?: "ok" | "crit") => void;
  isAdmin: boolean;
  username: string;
  /** rows the screen may use */
  rows: number;
  columns: number;
}

export const FrameContext = createContext<Frame | null>(null);

export function useFrame(): Frame {
  const f = useContext(FrameContext);
  if (!f) throw new Error("useFrame outside the frame");
  return f;
}

/**
 * Marks the screen as taking text (or its own letter keys) while `on`.
 * Holds are counted: a form inside an Admin section closing doesn't give
 * the frame its keys back while the section is still open.
 */
export function useTyping(on: boolean): void {
  const { setTyping } = useFrame();
  useEffect(() => {
    if (!on) return;
    setTyping(true);
    return () => setTyping(false);
  }, [on, setTyping]);
}
