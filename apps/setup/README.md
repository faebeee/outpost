# Setup

The admins' screen for the data of the modules (`/setup`, in the admin
bar): which map regions, library books and translation languages this
outpost has, and the Assistant's models. Only here is data downloaded,
updated or deleted; the module screens (Maps, Library, Translate,
Assistant) show it to every account and say so while something is
missing or downloading. User guide:
[docs/03-modules/24-setup.md](../../docs/03-modules/24-setup.md).

A screen served by core (`"admin": true`): no domain of its own. Its pages
use the modules' domains, whose changing routes are admins only
(`@AdminOnly()`):

| Page | Path | API |
|---|---|---|
| Overview | `/setup` | the modules' status reads |
| Maps | `/setup/maps` | `/api/maps`: `setup`, `places`, `downloads*`, `jobs/:id` pause and cancel, `DELETE regions/:name` |
| Library | `/setup/library` | `/api/library`: `PUT selection`, `POST sync`, `prune`, `files` |
| Translate | `/setup/translate` | `/api/translate/languages/:code`, `catalog` |
| Assistant | `/setup/assistant` | `/api/assistant/models`, `status` (read only: models are added with `ollama pull` on the host) |

A page is shown for an installed (and configured) module only.

Code: `apps/web/src/features/setup/`, routes `apps/web/src/routes/setup.*.tsx`.
