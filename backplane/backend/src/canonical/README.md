# Canonical store

The SQLite data model behind the app's screens, and the rules that keep it consistent (a service layer of
transaction scripts over plain domain functions).

## Layers

- **`store.ts` (`CanonicalStore`)** opens one explicitly chosen database file and runs the numbered migrations.
  - `write(change, fn)`: one change, a user action. It is a savepoint inside the request's
    transaction (or a transaction of its own), checked by the archive guard and logged once in `change_log` with
    `change` (a type and what was changed, never a secret value) and what `fn` returned. A write inside another
    joins it, unless `change` has its own `id`.
  - `snapshot()`: a consistent read of the whole model. `changeLog()`, the secrets helpers and
    `rows()` for read queries.
- **Domain functions** (`site-store.ts`, `circuit-store.ts`, `connection-store.ts`, `physical-store.ts`,
  `hardware-store.ts`, `local-patch-store.ts`, `allocation-store.ts`, `inventory-store.ts`, `bulk-stock-store.ts`,
  `network-store.ts`, `settings-store.ts`, `archive-store.ts`) take a `Tx` and an input, check the input with its
  schema (`*-inputs.ts`, `input.ts`), apply the rules and write. They throw `CanonicalError` with a plain message.
- **Services** (`../services/`) are the user actions: one function per thing a screen does, each one `write`
  calling the domain functions it needs. Routes (`../routes/`) call one service per request; reads go through
  `../views/`.
- The database's foreign keys, UNIQUE and CHECK constraints are the safety net under all of it.

Edit conflicts: the site and fiber forms send the revision they loaded and their services refuse a stale one;
everything else is last-write-wins.

Requires Node >= 22.13 for the built-in `node:sqlite` (it prints an experimental API warning).

Tests use disposable file-backed or in-memory databases. `tests/fixtures/model.ts` runs a domain function as one
change; `tests/fixtures/build.ts` builds test data through the services.

The schema is `schema.ts` (version 19), created on an empty database; a database from before it can't be opened.
Later changes are numbered migrations after 19 in `store.ts` (`MIGRATIONS`): use the next number,
never rewrite an applied one, and don't run asynchronous callbacks inside a transaction.
