# Architecture

## Overview

```
 browser ──► frontend (React, Vite) ──/api──► backend (Express)
                                                 ├─ routes/      one route per screen action
                                                 ├─ services/    the user actions, one transaction each
                                                 ├─ canonical/   the data model: domain functions over SQLite
                                                 ├─ views/       database → the screens' response shapes
                                                 └─ outputs/     configs, runbooks, LOAs (HTML, PDF, text)
                                                        │
                                                   SQLite file (node:sqlite)
```

- **Frontend** (`backplane/frontend/`): a single-page React app. In development, Vite serves it and proxies `/api`
  to the backend. In production the backend serves the built app itself, on the same port as the API
  ([deployment.md](deployment.md)).
- **Backend** (`backplane/backend/`): an Express API on Node 24. It holds the whole model in one SQLite file.
- **Shared** (`backplane/shared/`): TypeScript types and rules used by both, such as port naming, constants and the
  view of a site that documents are generated from.

## A request

1. **Route** (`routes/`): checks the request and calls one service.
2. **Service** (`services/`): runs the user action as one change. A service calls domain functions in
   `canonical/`, and each domain function validates its input and writes rows.
3. **Transaction:** a request that changes data runs in one transaction. It commits only when the response succeeds,
   so a request that fails part-way leaves nothing behind (`app.ts`).
4. **Reads** go through `views/`. Each view builds the response a screen expects from a snapshot of the model.

Generating a document is different: it runs short transactions of its own, so rendering a PDF never holds the
database's write lock (`routes/outputs.ts`).

## Modules

| Module | Path | Read more |
|---|---|---|
| Data model | `backend/src/canonical/` | [data-model.md](data-model.md), `canonical/README.md` |
| User actions | `backend/src/services/` | TODO |
| API routes | `backend/src/routes/` | TODO: list of endpoints |
| Screen views | `backend/src/views/` | TODO |
| Documents | `backend/src/outputs/` | [documents.md](documents.md) |
| Secrets | `backend/src/secrets/` | [security.md](security.md) |
| Web app | `frontend/src/` | `frontend/README.md` |

## Main concepts

> TODO: one paragraph each, with a diagram where it helps:
> - **Site and devices:** a site is its rack space; it holds devices, and only one 32S switch layout is profiled.
> - **Circuit, endpoint and patch:** a fiber circuit has endpoints; a local patch joins a panel port to a device
>   port. A path through a media converter is two patches.
> - **Connection details:** connector, cable and IP settings, held on each patch.
> - **Inventory:** serialised assets, bulk stock with part numbers, and allocations to connections.
> - **Network contexts:** interfaces, addresses, routes and management (in-band or out-of-band).
> - **Settings:** device accounts, SNMP, syslog, ACLs.

## Design decisions

> TODO: the few decisions a newcomer needs:
> - One SQLite file and synchronous writes.
> - Archive instead of delete.
> - Secrets kept out of stored documents.
> - Documents ported from the legacy templates.
