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

How the main parts of the model relate:

```mermaid
flowchart LR
  circuit[Fiber circuit] -- delivered at a panel port --> site[Site]
  device[Device] -- installed at --> site
  connection[Connection] -- patched from the panel to --> device
  connection -- carries --> circuit
  inventory[Inventory] -- assigned to --> connection
  device -. is an item of .-> inventory
  network[Network setup] -- belongs to --> device
  network -. out-of-band line .-> circuit
  documents[Documents] -- generated from --> site
```

The tables behind each part. Each `*_details` table holds one record's descriptive fields, and a missing row means
they're all unknown.

| Area | Tables | What they hold |
|---|---|---|
| Sites | `sites`, `site_details`, `panels`, `ports` | A site, its facility and rack details, its patch panel and the panel's ports |
| Circuits | `circuits`, `circuit_details`, `endpoints`, `handoffs`, `handoff_ports` | A fiber (WAVE, DIA, DZX) and its provider details; its A and Z ends, at one of our sites or external; the panel ports an end is delivered at |
| Connections | `local_patches`, `local_patch_ends`, `installed_*_patch_claims`, `connection_details`, `connection_dns_servers`, `connection_extra_prefixes` | A cable between two ports at a site, the circuit it carries, its state, and our side's details (connector, cable, latency, DIA addressing) |
| Devices | `devices`, `device_ports`, `device_installations`, `device_hardware_profiles`, `device_hardware_slots` | A device and its ports, where it's planned or installed, and the 32S port layout |
| Inventory | `part_models`, `inventory_locations`, `assets`, `inventory_movements`, `bulk_stock`, `bulk_stock_balances`, `bulk_stock_movements`, `allocations` | Models; the sites and the warehouse as locations; items one by one and cables by count, with their movements; what's assigned to which connection |
| Network | `network_contexts`, `network_child_identities`, `network_interfaces`, `network_addresses`, `network_routes`, `management_paths`, `management_path_interfaces` | A device's network setup: route scope, interfaces and addresses, routes, management paths |
| Settings | `organization`, `device_settings`, `device_accounts`, `device_account_exceptions`, `allowlist_entries`, `snmp_users`, `snmp_allowlist_entries`, `syslog_hosts` | The Settings page: the organisation, login accounts and per-device exceptions, the allowlist, SNMP and syslog, and which of them go into configs |
| Secrets | `secrets` | Password hashes, SNMP secrets and unlock codes, encrypted, by name |
| Documents | `output_generations`, `output_files` | Each generated document, the site view it was made from, and its files |
| History | `change_log`, `schema_migrations` | Every change, and the migrations applied |

A device is an inventory item too: `devices.id` is its `assets.id`, so it has a model, a serial number and a location.

## Rules worth knowing

- **Codes and IDs:** sites and circuits have an internal `id` and a `code`, the readable ID people use in URLs and
  documents. Codes are unique, ignoring case.
- **Archive instead of delete:** an archived site, circuit or device is hidden but kept, with everything that refers
  to it; nothing cascades. It can't gain anything new (a panel, a circuit end, an installation, a patch, stock), but
  clean-up such as removing a patch still works. The archive guard in `store.write` enforces this. On the screens,
  deleting a fiber archives it.
- **Revisions:** the site and fiber forms send the revision they loaded, and a save over a newer one is refused
  (409). Everything else is last write wins. Cable stock numbers its movements by its own revision, and a network
  setup's revision records when each interface, route or management path was added and removed.
- **Unknown values:** an empty field is stored as `null`, meaning unknown. A part's manufacturer and model also treat
  "TBD", "N/A", "none" and the like as unknown. Documents print some unknown values as "TBD".
- **Ports and patches:** a patch is planned, installed, cancelled or removed, and only planned → installed or
  cancelled, and installed → removed, are allowed. An installed patch claims its ports, so a port has at most one
  installed patch. Installing needs the patch's assigned inventory at the site; cancelling or removing releases it.
- **Allocations:** an item is in use on at most one connection. Cables are taken from one location's count, and
  can't exceed what's free there.
- **Installations:** a device has at most one planned and one current installation.
- **Fixed records:** a 32S port layout can't change once recorded, and a network child's ID is never reused. Triggers
  enforce both.
- **Secrets** live only in `secrets`, encrypted with the key file and looked up by name. The change log records a
  secret's name, never its value ([security.md](security.md)).
- **Documents:** a generation keeps the site's name and the view it was made from, so its history survives later
  changes. One still pending when the server stopped is marked interrupted on the next start.
- **Management:** a switch is managed in-band unless it has out-of-band management (a MGMT VRF setup, from the
  device's management settings). Its out-of-band line is a DIA circuit recorded on that setup's management path:
  a fiber created as `management_oob` (its site needs a switch with out-of-band management), or a DIA patched to a
  switch's Management1. The screens and documents show that circuit as `management_oob`.
- **Warehouse:** it's created with the first item added there.
