# Development

## Setup

You need Node 24.22 or later (`.nvmrc`; it has the built-in `node:sqlite`), npm and Bash. On Windows, use WSL. PDFs
need Chromium's system libraries and fonts.

```sh
cd backplane
npm ci                                            # with the dev dependencies: TypeScript, ts-node, Vite
npm --workspace backend run playwright:install    # only needed for PDFs
```

## `scripts/dev.sh`

Run it from `backplane/`.

| Command | What it does |
|---|---|
| `start` | Runs the API (nodemon) and the web app (Vite) on the local database, creating an empty one (and the secrets key) if there's none |
| `check` | Backend typecheck, tests and build; frontend tests and build. Run it before every merge. |
| `demo` | Adds two demo sites to the running app: several devices, media converters, connections in every state |

## Running it locally

`scripts/dev.sh start` runs until Ctrl+C:

| | Address |
|---|---|
| Web app | http://127.0.0.1:5191 |
| API | http://127.0.0.1:3031 (`/api/…`; Vite proxies `/api` from the web app's port) |

The database and the key for stored secrets are in `~/.local/share/backplane-dev/` (`backplane.sqlite`,
`secret.key`). They belong together: the key is created with the database, and without it the stored secrets can't
be read. To use another folder or other ports, set `BACKPLANE_DEV_DIR`, `API_PORT` or `WEB_PORT` in the shell
([configuration.md](configuration.md#scriptsdevsh) has the full list); `dev.sh` doesn't read `backplane/.env`.

To check that it's up:

```sh
curl http://127.0.0.1:3031/health              # {"status":"healthy",…}: the process is up
curl http://127.0.0.1:3031/api/system/status   # data.database.connected: true: the model loads
```

`scripts/dev.sh demo` writes to the database of the running app, so run it on one you don't mind filling with demo
data; it isn't undone by running it again. To start again from an empty database, stop `start` and delete the
database file, or point `BACKPLANE_DEV_DIR` at a new folder and keep the old one.

### When it doesn't start

| Symptom | What to check |
|---|---|
| `node:sqlite` is missing, or npm warns about the engine | Node 24.22 or later |
| `BACKPLANE_DB_PATH is not set` | The backend was started directly: use `scripts/dev.sh start`, or set the variables ([configuration.md](configuration.md)) |
| A port is already in use (`EADDRINUSE`, or Vite refuses the port) | Another process has 3031 or 5191: set `API_PORT` / `WEB_PORT` |
| `Secret key file … must be …` | The key file must be a regular file owned by you, mode 600, with 64 hex characters |
| `stored with a different key` | The key doesn't belong to this database: restore its own key, or enter the secret again |
| The data seems to be gone | `dev.sh` and `npm start` use different databases by default (`~/.local/share/backplane-dev/` and `backplane/data/`) |
| PDFs fail | `npm --workspace backend run playwright:install`, and Chromium's system libraries and fonts |

## Tests

- **Backend:** `backplane/backend/tests/`, with Node's test runner. Tests use throwaway databases; fixtures are in
  `tests/fixtures/`.
- **Frontend:** Vitest, next to the components.

Tests build their data through the services, as the screens do (`tests/fixtures/build.ts`): a small deployment in
`fixtures/world.ts`, and a fuller one with complete settings for the document tests in `fixtures/sample.ts`.

## Conventions

- Database migrations are one numbered chain (`canonical/store.ts`).
- A new screen action is one service function calling domain functions. Reads go through `views/`.
- Generated documents never store secrets.

Code style, branches, commits and pull requests: see [CONTRIBUTING.md](../.github/CONTRIBUTING.md#pull-requests).
