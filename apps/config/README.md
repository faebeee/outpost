# config

The Config screen (`/config`, admins only): name this outpost, turn the
features of this outpost on and off (Files, Board, Supplies, Notes, Missions, Chat). User
guide: [docs/03-modules/21-config.md](../../docs/03-modules/21-config.md).

Config is a screen core serves itself: this folder holds only its manifest
(`"service": "core"`, `"optional": false`, `"admin": true`, `"nav":
"system"`). It has no domain of its own: the switches are the modules'
(`POST /api/modules/:id/start|stop`, kept in `CORE_DATA_DIR/modules.json`).
A screen becomes one of them with `"switchable": true` in its manifest; see
"Adding a module" in the root `AGENTS.md` for what turning it off does
(`platform/modules/feature-gate.ts`, `ModulesService.isInstalled`).

The screen: `apps/web/src/features/config/ConfigScreen.tsx`, with the cards
`apps/web/src/features/modules/FeatureSwitches.tsx`, `Storage.tsx` (where
maps, books and files are kept, the system domain's `/api/system/storage`;
also the first run's question, `StorageWelcome`), `SshCard.tsx` and
`NameCard.tsx` (the outpost's name: `PUT /api/system/name`,
`OutpostNameController` in domain system, stored by `InstanceService` in
`CORE_DATA_DIR/instance.json`; every account reads it in
`GET /api/auth/state`, the web app through `useOutpostName()` in
`app/auth.tsx`, which also sets the browser tab's title).
