import { Injectable } from '@nestjs/common';
import type { LocationSource, OutpostPosition } from '../domain/location.dto';

/** What a source knows now: its last position, or null. Called on every read (cheap, from memory). */
export type PositionSource = () => Omit<OutpostPosition, 'source'> | null;

/**
 * Where this outpost is. Sources register themselves (a domain that has a
 * GPS: Mesh's radio) and are asked on every read; the newest fix wins. A
 * browser's own geolocation is not a source: it is the browser's position,
 * kept in the browser.
 */
@Injectable()
export class LocationService {
  private readonly sources = new Map<LocationSource, PositionSource>();

  register(source: LocationSource, get: PositionSource): void {
    this.sources.set(source, get);
  }

  current(): OutpostPosition | null {
    let best: OutpostPosition | null = null;
    for (const [source, get] of this.sources) {
      let p: ReturnType<PositionSource>;
      try {
        p = get();
      } catch {
        continue;
      }
      if (p && (!best || p.at > best.at)) best = { ...p, source };
    }
    return best;
  }
}
