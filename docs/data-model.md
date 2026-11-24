# Data model

The model is one SQLite database, opened with Node's built-in `node:sqlite`. The code is in
`backplane/backend/src/canonical/`. Its README describes the layers: the store, domain functions, services and
constraints.

## Store and changes

- `CanonicalStore` (`store.ts`) opens the database file and runs the migrations.
- Every change goes through `store.write(change, fn)`. It runs as one savepoint, is checked by the archive guard,
  and is recorded once in `change_log`. The record holds the change's type and what changed, never a secret value.
- `store.snapshot()` reads the whole model consistently, and the views build their responses from it.

## Schema and migrations

- `schema.ts` creates the full schema (version 19) on an empty database.
- Later changes are numbered migrations in `store.ts` (`MIGRATIONS`). Each one takes the next number. Never rewrite
  a migration that has already been applied.

## Entities

> TODO: a table or diagram of the main tables and how they relate:
> - **Sites:** `sites`, site details.
> - **Devices:** `devices`, `device_ports`, hardware profiles, installations.
> - **Circuits:** circuits, endpoints, `local_patches`, `connection_details`.
> - **Inventory:** `assets`, `part_models`, `bulk_stock`, allocations, inventory locations.
> - **Network:** network contexts, interfaces, addresses, routes, management paths.
> - **Settings and secrets:** settings, `secrets`.
> - **Documents:** output generations and files.
> - **History:** `change_log`.

## Rules worth knowing

> TODO, including:
> - Archived records are hidden but kept; a write to one is refused.
> - The site and fiber forms send the revision they loaded, and a stale revision is refused. Everything else is
>   last write wins.
> - Placeholders such as "TBD" or "n/a" are stored as unknown (`null`).

- **Management:** a switch is managed in-band unless it has out-of-band management (a MGMT VRF setup, from the
  device's management settings). Its out-of-band line is a DIA circuit recorded on that setup's management path:
  a fiber created as `management_oob` (its site needs a switch with out-of-band management), or a DIA patched to a
  switch's Management1. The screens and documents show that circuit as `management_oob`.
- **Warehouse:** it's created with the first item added there.
