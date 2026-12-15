/**
 * Domain "location": where this outpost is, from what knows it (a GPS on
 * the host). Read only; every account may read it.
 */

/** Where a position came from: today only the Mesh module's radio. */
export type LocationSource = 'mesh';

export class OutpostPosition {
  latitude!: number;
  longitude!: number;
  /** unix seconds: when the fix was taken, if the source says, else when it was received */
  at!: number;
  source!: LocationSource;
  /** what gave it, as a person recognises it: the radio's name (from the radio: show as text) */
  from!: string;
}

export class OutpostLocation {
  /** the newest position any source knows; null when none knows one */
  position!: OutpostPosition | null;
}
