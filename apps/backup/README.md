# backup

The Backup screen (`/backup`, admins only): back up and restore this
outpost, and make an install package for another device. User guide:
[docs/03-modules/22-backup.md](../../docs/03-modules/22-backup.md).

Backup is a screen core serves itself: this folder holds only its manifest
(`"service": "core"`, `"optional": false`, `"admin": true`, `"nav":
"system"`). It has no domain of its own: both cards use the system domain's
API (`/api/system/backup/*`, `/api/system/package/*`;
`apps/core/src/domains/system/`), which is admins only as a whole. See
"Backup and restore" and "Install package" in the root `AGENTS.md`.

The screen: `apps/web/src/features/backup/` (`BackupScreen.tsx`,
`BackupCard.tsx`, `PackageCard.tsx`).
