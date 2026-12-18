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

## API

The routes follow the screens: each one is something a screen loads or does, and the response is the shape that
screen uses (`shared/types.ts`, or the output types in `frontend/src/api/outputs.ts`). The routers are mounted in
`src/app.ts`; each route calls one service, and the service's comment says what the body may hold.

### Conventions

- **Responses** are JSON: `{ "success": true, "data": …, "message": … }`. A failure is
  `{ "success": false, "error": …, "message": "…" }`, with a `code` when the data model refused it, and a status:
  400 for invalid input, 404 for an unknown site, fiber or address, 409 when a rule refuses the change, the form's
  revision is stale or the database is busy, 415 for a `POST` or `PUT` that isn't `application/json`, and 500
  otherwise. The message is written for the screen to show.
- **A change is one transaction.** Any request other than `GET` commits only if it succeeds, so a failed one changes
  nothing. The document routes are the exception: they run short transactions of their own.
- **Path IDs:** a site is its code (`AAA-1`, any case) and a fiber is its fiber ID; the internal IDs work too.
  Accounts, SNMP users, syslog hosts and allowlist entries are addressed by their position in the list, from 0.
  An interface name in a path is URL-encoded (`Ethernet1%2F1`).
- **Lists** (`GET /api/sites`, `GET /api/fibers`) take `page`, `pageSize` (50), `sort` and `order` (`asc`, `desc`), and
  return `{ items, total, page, pageSize, totalPages, stats }`.
- **Secrets are write-only.** Passwords, SNMP secrets and unlock codes go in through the routes that set them and
  never come back; responses say only whether one is stored (`password_set`, `auth_set`, `priv_set`).
- There's no authentication ([docs/security.md](../../docs/security.md)).

### Health and status

| Method | Path | What it does | Used by |
|---|---|---|---|
| GET | `/health` | The process is up | The Docker healthcheck |
| GET | `/api/system/status` | Counts of sites and fibers, and when the database last changed | Dashboard |

### Sites: `/api/sites`

| Method | Path | What it does | Used by |
|---|---|---|---|
| GET | `/` | Sites, with counts by status. Filters: `q` (name, location, hostname, model, code), `status`, `location`, `deviceModel` | Sites, topology, fiber form, move dialog |
| POST | `/` | Creates a site | New site |
| GET | `/:id` | The site with its devices, patch matrix and details | Site page, edit form, topology |
| PATCH | `/:id` | Saves the parts of the site in the body. Send the `revision` you loaded; a stale one gets 409. | Edit form |
| GET | `/:id/fibers` | The fibers with an endpoint at the site | Site page |
| PUT | `/:id/oob-config` | Saves the switch's out-of-band management | Site page: OOB management |
| PUT | `/:id/dia-config` | Saves a DIA connection's addressing (`connectionId`: a fiber ID, or `primary`) | Site form |
| POST | `/:id/dia-config/validate` | Checks DIA addressing without saving it | Site form |

### Devices: `/api/sites/:id/devices`

| Method | Path | What it does | Used by |
|---|---|---|---|
| POST | `/` | Adds a device (a switch, a converter or other equipment), with its ports | Devices tab |
| PUT | `/:deviceId` | Saves a device's details (name, model, serial, OS, rack unit, unsupported optics and their unlock code) and its management | Devices tab |
| POST | `/:deviceId/install` | Installs a planned device at its planned position | Devices tab |
| DELETE | `/:deviceId` | Takes a device off the site; it stays in the site's stock. Refused while connections use it. | Devices tab |

### Patch matrix and connections

| Method | Path | What it does | Used by |
|---|---|---|---|
| POST | `/api/sites/:id/ports/assign` | Puts a fiber on the patch matrix: `fiberId`, `patchPanelPort`, `switchInterface` | Patch matrix |
| DELETE | `/api/sites/:id/ports/:fiberId/assign` | Ends the fiber's connection at the site. With `?removeReference=true` the fiber also leaves the site, unless its delivery at the panel is recorded. | Patch matrix, fiber page |
| PUT | `/api/sites/:id/connections/:interfaceName` | Moves a connection to another panel port or interface, routes it through a converter (`viaDeviceId`), and saves its cabling details | Patch matrix |
| PATCH | `/api/sites/:id/patch-matrix/:fiberId` | Saves the addressing on the fiber's patch at the site (`ip_config`) | Fiber page: network configuration |
| GET | `/api/connections/statuses` | The connection states and their labels | Status badge |
| PATCH | `/api/connections/:siteId/:interface/status` | Changes a connection's state (`status`, and `deviceId` when interface names repeat). Leaving `installed` releases its inventory. | Status badge |

### Fibers: `/api/fibers`

| Method | Path | What it does | Used by |
|---|---|---|---|
| GET | `/` | Fibers, with counts by status and type. Filters: `q`, `status`, `provider`, `type`; `site` limits it to one site, and with `unassigned=true` returns the fibers not yet patched there (a plain array) | Fibers, topology |
| GET | `/providers` | Known providers and the ones already in use | Fiber form |
| POST | `/` | Creates a fiber | New fiber |
| GET | `/:id` | The fiber with its endpoints and details | Fiber page, edit form |
| PUT | `/:id` | Saves the fiber. Send the `revision` you loaded; a stale one gets 409. | Edit form, site page |
| DELETE | `/:id` | Archives the fiber (`?reason=`); it's hidden but kept | Fiber page |

### Inventory

| Method | Path | What it does | Used by |
|---|---|---|---|
| GET | `/api/sites/:siteId/inventory` | Items at the site, by ID | Site page, device dialog |
| POST | `/api/sites/:siteId/inventory/assign` | Assigns a transceiver, an adapter or a cable to a connection, replacing what it had of the same kind | Status badge |
| PATCH | `/api/sites/:siteId/inventory/:itemId/status` | Changes an item's status (items only; cables follow their assignments) | Site page |
| POST | `/api/sites/:siteId/inventory/:itemId/move` | Moves an item, or a `quantity` of cables, `to` the warehouse or another site | Site page |
| GET | `/api/warehouse/inventory` | Items in the warehouse, by ID | Warehouse, device dialog |
| POST | `/api/warehouse/inventory` | Adds an item to the warehouse | Warehouse |
| PATCH | `/api/warehouse/inventory/:itemId/status` | Changes an item's status | Warehouse |
| POST | `/api/warehouse/inventory/:itemId/move` | Moves an item, or a `quantity` of cables, `to` a site | Warehouse |

### Settings

| Method | Path | What it does | Used by |
|---|---|---|---|
| GET, PUT | `/api/settings/company-information` | The organisation's details | Organization tab |
| GET | `/api/settings/network-management` | The allowlist, SNMP and syslog, and which of them configs include | Security tab |
| PUT | `/api/settings/network-management/included` | Includes or leaves out `allowlist`, `snmp`, `syslog` | "Include in generated configs" switches |
| POST | `/api/settings/network-management/whitelist` | Adds an allowlist entry (`ip`, `description`) | Security tab |
| DELETE | `/api/settings/network-management/whitelist/:index` | Removes an allowlist entry | Security tab |
| GET | `/api/users` | Device login accounts | User Management tab |
| POST | `/api/users` | Adds an account with its `password` (8 characters or more; stored as a hash) | User Management tab |
| PUT | `/api/users/:index` | Saves an account's username, role, privilege level and description | User Management tab |
| PUT | `/api/users/:index/password` | Sets an account's password | User Management tab |
| DELETE | `/api/users/:index` | Removes an account | User Management tab |
| GET | `/api/monitoring/snmp` | SNMP: view and group names, users, allowlist | Monitoring tab |
| PUT | `/api/monitoring/snmp` | Saves the view and group names (`view_name`, `group_name`; empty clears one) | Monitoring tab |
| GET, POST | `/api/monitoring/snmp/users` | SNMP users; a new one needs `auth_password` and `priv_password` | Monitoring tab |
| PUT, DELETE | `/api/monitoring/snmp/users/:index` | Saves or removes a user; a blank password keeps the stored one | Monitoring tab |
| POST | `/api/monitoring/snmp/whitelist` | Adds an SNMP allowlist entry | Monitoring tab |
| DELETE | `/api/monitoring/snmp/whitelist/:index` | Removes an SNMP allowlist entry | Monitoring tab |
| GET | `/api/monitoring/syslog` | Syslog: message format and hosts | Monitoring tab |
| PUT | `/api/monitoring/syslog` | Saves the message `format` (empty clears it) | Monitoring tab |
| GET, POST | `/api/monitoring/syslog/hosts` | Syslog hosts (`hostname`, `port`, `protocol`, `description`) | Monitoring tab |
| PUT, DELETE | `/api/monitoring/syslog/hosts/:index` | Saves or removes a host | Monitoring tab |

### Documents: `/api/outputs`

These routes check their input strictly: an unknown field or query parameter gets 400 `INVALID_REQUEST`. A
generation that fails is still recorded, and the error response carries it in `data`. What each document holds:
[docs/documents.md](../../docs/documents.md).

| Method | Path | What it does |
|---|---|---|
| GET | `/capabilities?siteCode=&deviceId=` | What can be generated for the site (and switch): scopes, sections, connections and LOA circuits, each with what blocks it |
| POST | `/config` | A switch config: `siteId`, optional `deviceId` |
| POST | `/installation` | An installation runbook: `siteId`, `scope`, `formats` (`html`, `pdf`, `markdown`), optional `sections`, `connections`, `deviceId` |
| POST | `/staging` | A staging runbook: `siteId`, `scope`, `formats`, `sections` (only with `staging-custom`), optional `deviceId` |
| POST | `/loa` | An LOA for a DZX fiber: `siteId`, `circuitId`, `formats` (`["pdf"]`, the only one) |
| GET | `/?siteId=&limit=&cursor=` | Generated documents, newest first (`limit` up to 100), with `nextCursor` for the next page |
| GET | `/:generationId` | One generated document's record |
| GET | `/:generationId/source` | The site view it was generated from, and its options |
| GET | `/:generationId/files/:fileId` | Downloads a file, with secrets filled in |
| DELETE | `/:generationId/files/:fileId` | Deletes a file; the record stays |

A generation is `completed`, `incomplete` (generated with issues, such as a missing value) or `failed`. Generating
answers 201 with the record. The site's Documents tab and the fiber page's LOA panel use these routes;
`GET /:generationId` is for checking one record, as the tests do.

An address the API doesn't have gets 404 (`Route GET /api/… not found`).
