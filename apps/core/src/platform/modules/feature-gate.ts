import type { NextFunction, Request, Response } from 'express';
import { rulePath } from '../auth/auth.middleware';

/**
 * The feature (switchable screen, see Module.switchable) PATH belongs to,
 * when it is one of the turned-off IDS: `/api/<id>` and everything under it
 * (or `/<id>` for a Socket.IO namespace, given as `/api/<id>`). Compared on
 * rulePath() like every rule (lower case, slashes collapsed).
 */
export function turnedOffFeature(rawPath: string, ids: readonly string[]): string | null {
  const path = rulePath(rawPath);
  return ids.find((id) => path === `/api/${id}` || path.startsWith(`/api/${id}/`)) ?? null;
}

/** What core answers for a feature an admin turned off: as if it weren't there (404), saying why. */
export function turnedOffMessage(label: string): string {
  return `${label} is turned off. An admin can turn it on again under Config.`;
}

/**
 * Refuses the API of a feature an admin turned off (404), for everyone,
 * admins included: its screen is hidden, its data kept. IDS and LABEL are
 * asked per request (the switch changes while core runs).
 */
export function featureGate(ids: () => readonly string[], label: (id: string) => string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const off = turnedOffFeature(req.path, ids());
    if (!off) return next();
    res.status(404).json({ statusCode: 404, message: turnedOffMessage(label(off)) });
  };
}
