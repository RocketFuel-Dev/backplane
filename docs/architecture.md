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

On the frontend, screens read and change data with TanStack Query: most through the hooks in
`frontend/src/api/hooks.ts`, documents through `api/outputs.ts`. A change invalidates the queries it affects, and the
screen loads them again.

## Modules

Paths are under `backplane/`.

| Module | Path | What it holds | Read more |
|---|---|---|---|
| Data model | `backend/src/canonical/` | Store, schema, migrations, and the domain functions that check and write rows | [data-model.md](data-model.md), [its README](../backplane/backend/src/canonical/README.md) |
| User actions | `backend/src/services/` | One file per area (sites, devices, fibers, patch matrix, inventory, settings, secrets), one function per thing a screen does | Each file's header comment |
| API routes | `backend/src/routes/` | One router per group (`/api/sites`, `/api/fibers`, `/api/outputs`, …), mounted in `app.ts` | [backend README](../backplane/backend/README.md) |
| Screen views | `backend/src/views/` | `model.ts` loads one snapshot per request; `sites.ts` and `fibers.ts` turn it into the shapes in `shared/types.ts` | |
| Documents | `backend/src/outputs/` | The site's document view, the renderers, PDF rendering | [documents.md](documents.md) |
| Secrets | `backend/src/secrets/` | Encryption of stored secrets, and filling them into downloads | [security.md](security.md) |
| Web app | `frontend/src/` | Pages, components, and the API hooks | [frontend README](../backplane/frontend/README.md) |
| Shared | `shared/` | Types and rules used by both sides | [shared README](../backplane/shared/README.md) |

## Main concepts

### Site and devices

A **site** is rack space in a facility: its details (facility, cage, cabinet, rack, power) and a **patch panel**
with named ports. **Devices** are installed at a site: switches, media converters, servers and other equipment. A
device is described port by port; a converter always has two ports. One switch model, the Arista 7280CR3A-32S, has a
fixed port layout (32 front ports and a management port, `canonical/hardware-definitions.ts`), and it's the only
device that gets a production configuration.

### Circuit, endpoint and patch

```
           fiber circuit (WAVE, DIA, DZX)
     A endpoint ─────────────────────── Z endpoint
          │                         (another of our sites,
          │ delivered at               or an external party)
          ▼
   site ─ panel port ──patch──► switch port
                     ──patch──► converter ──patch──► switch port
```

A **circuit** (a fiber, on the screens) has two **endpoints**, A and Z. Each one is either at one of our sites or
external, named only. At our site, an endpoint is delivered at one or more panel ports. A **local patch** is a cable
between two ports at a site: from a panel port to a device port, or between two devices. The patch from the panel
carries the circuit. Through a media converter a connection is two patches: panel to converter, converter to device.
The patch matrix shows each connection from its panel port to its device.

A patch is planned, installed, cancelled or removed; "in progress" and "decommissioned" are flags on top of that. An
installed patch claims its ports, so a port has at most one installed patch.

### Connection details

The circuit holds what's true of the whole fiber: the provider, references, bandwidth and partner contact. Each patch
holds what's true of our side of it: connector, cable and media type, latency, and for DIA the remote address, DNS
servers, extra prefixes and access control. The documents read both.

### Inventory

- **Items** are counted one by one, each with a model, a serial number and a location: a site or the warehouse.
  Transceivers and adapters are items, and so is every device.
- **Cables** are counted stock: one pool per model, with a quantity at each location.
- **Allocations** assign an item, or a number of cables from one location, to a patch. Installing a patch needs its
  inventory at the site. An allocation is in use until it's unassigned, or the patch is cancelled or removed.
- Every move of an item or of stock is recorded with the change that made it.

### Network setups

A device's network setup (a "network context" in the code) holds a route scope (the default one, or a VRF),
interfaces with their addresses, routes, and **management paths**. A physical interface is bound to one of the
device's ports. A management path is in-band or out-of-band, and an out-of-band path names the DIA circuit it uses:
a switch with out-of-band management has a setup in the MGMT VRF ([data-model.md](data-model.md#rules-worth-knowing)).
Interfaces, routes and management paths keep their IDs for good, and a removed one's ID isn't reused.

### Settings

Settings apply to every switch and are edited on the Settings page: the organisation's details (for LOAs and
runbooks), device login accounts, the management allowlist, SNMP and syslog. The model also lets a device
override an account, leave it out or add one of its own, though no screen edits that yet. The allowlist, SNMP and syslog each have an "Include in generated configs"
switch. Passwords and SNMP secrets are stored encrypted, by name, and never returned by the API.

## Design decisions

- **One SQLite file, one process, synchronous writes.** The model is small, and one file is easy to run and back
  up. `node:sqlite` is synchronous, so a request's change runs start to finish without interleaving with another,
  and each one is a single transaction. The cost is one server process per database: don't run two against the
  same file. Document generation is the one asynchronous path, so it keeps its transactions short.
- **The API is shaped by the screens.** Routes follow screen actions and views return the shapes the screens use
  (`shared/types.ts`), rather than a general-purpose REST API over the tables. A change to a screen changes its
  route and view.
- **Rules in the domain functions, constraints as the safety net.** Domain functions check their input and refuse
  invalid changes with a plain message. Foreign keys, UNIQUE and CHECK constraints and a few triggers catch anything
  that gets past them.
- **Archive instead of delete.** Deleting a fiber archives it: it's hidden but kept with everything that refers to
  it, and nothing new can refer to it. Nothing cascades, so history and documents stay intact.
- **Every change is logged.** Each user action writes one entry to `change_log`, with what changed but never a
  secret's value.
- **Secrets stay out of stored documents.** A stored document holds a marker where a secret goes, and the value is
  filled in only in the download ([security.md](security.md)).
- **Documents read only the model.** They started as ports of an earlier generator's templates, and now take
  everything from the site's document view, so what a document shows is what the screens show
  ([documents.md](documents.md)).
- **No login.** BackPlane is meant for a private network or behind your own access control
  ([security.md](security.md)).
