# backend/

The BackPlane API: Express on Node 24, with the whole model in one SQLite file (`node:sqlite`).

## Layout

| Folder | What it holds |
|---|---|
| `src/server.ts`, `src/app.ts` | Entry point and options; the Express app, middleware and the per-request transaction |
| `src/database.ts`, `src/webApp.ts` | Opening (or creating) the database; serving the built web app in production |
| `src/routes/` | HTTP routes, one per screen action. Each calls one service. |
| `src/services/` | User actions (sites, devices, fibers, patch matrix, inventory, settings), each one change |
| `src/canonical/` | The data model: store, schema, migrations, domain functions. See [its README](src/canonical/README.md). |
| `src/views/` | Builds each screen's response from a snapshot of the model |
| `src/outputs/` | Configs, runbooks and LOAs: site view, renderers, PDF rendering |
| `src/secrets/` | Encryption of stored secrets, and filling them into downloads |
| `tests/` | Node test runner tests; test data is built through the services (`tests/fixtures/`) |

## Scripts

| Command | What it does |
|---|---|
| `npm run check` | Typecheck the tests, run them, build |
| `npm test` | Run the tests |
| `npm run build` / `npm start` | Build to `dist/`, and run the build (it reads `backplane/.env`) |
| `npm run playwright:install` | Install the Chromium headless shell used for PDFs |

Configuration: [docs/configuration.md](../../docs/configuration.md).

> TODO: an endpoint reference (`/api/sites`, `/api/fibers`, `/api/connections`, `/api/warehouse`, `/api/outputs`,
> settings and users, `/api/monitoring`, `/api/system`, `/health`).
