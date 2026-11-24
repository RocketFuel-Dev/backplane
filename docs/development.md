# Development

## Setup

You need Node 24.22 or later (`.nvmrc`) and npm. PDFs need Chromium's system libraries and fonts.

```sh
cd backplane
npm ci
npm --workspace backend run playwright:install
```

## `scripts/dev.sh`

Run it from `backplane/`.

| Command | What it does |
|---|---|
| `start` | Runs the API (nodemon) and the web app (Vite) on the local database, creating an empty one (and the secrets key) if there's none |
| `check` | Backend typecheck, tests and build; frontend tests and build. Run it before every merge. |
| `demo` | Adds two demo sites to the running app: several devices, media converters, connections in every state |

## Tests

- **Backend:** `backplane/backend/tests/`, with Node's test runner. Tests use throwaway databases; fixtures are in
  `tests/fixtures/`.
- **Frontend:** Vitest, next to the components.

Tests build their data through the services, as the screens do (`tests/fixtures/build.ts`): a small deployment in
`fixtures/world.ts`, and a fuller one with complete settings for the document tests in `fixtures/sample.ts`. To start
again from an empty local database, stop `start` and delete the database file.

## Conventions

- Database migrations are one numbered chain (`canonical/store.ts`).
- A new screen action is one service function calling domain functions. Reads go through `views/`.
- Generated documents never store secrets.

> TODO: code style, branch and commit conventions, how to propose a change.
