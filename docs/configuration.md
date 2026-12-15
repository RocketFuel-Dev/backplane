# Configuration

## Server

`npm start` also reads them from `backplane/.env` ([`.env.example`](../backplane/.env.example)).


| Variable | Default | What it sets |
|---|---|---|
| `BACKPLANE_DB_PATH` | required | The SQLite database file. Created empty on the first start. |
| `BACKPLANE_SECRET_KEY_FILE` | none | The key file for encrypting stored secrets, created with a new database. Keep it: without it, the secrets must be entered again. Without the variable, secrets can't be stored. |
| `BACKPLANE_PORT` (or `PORT`) | `3001` | The server's port |
| `BACKPLANE_HOST` | `127.0.0.1` | The address the server listens on |
| `BACKPLANE_WEB_DIR` | `frontend/dist`, if built | The built web app the server serves next to the API. Empty: the API only (development, where Vite serves the web app). |
| `BACKPLANE_LOA_LOGO` | the built-in logo | The LOA letterhead logo: a PNG, JPEG or SVG file up to 1 MB, or `none` (see [deployment.md](deployment.md#the-loa-logo)) |
| `NODE_ENV` | | `development` adds error details to API error responses |

## Frontend (development server)

| Variable | Default | What it sets |
|---|---|---|
| `BACKPLANE_API_TARGET` | `http://127.0.0.1:3001` | Where Vite proxies `/api` |
| `VITE_API_URL` | `/api` | The API's base URL in the web app, read when it's built or Vite starts. Leave it unset unless the API is somewhere else. |

## `scripts/dev.sh`

| Variable | Default | What it sets |
|---|---|---|
| `BACKPLANE_DEV_DIR` | `~/.local/share/backplane-dev` | Folder for the database and key |
| `BACKPLANE_DB_PATH` | `$BACKPLANE_DEV_DIR/backplane.sqlite` | The database file |
| `BACKPLANE_SECRET_KEY_FILE` | `$BACKPLANE_DEV_DIR/secret.key` | The key file |
| `API_PORT` | `3031` | The API's port |
| `WEB_PORT` | `5191` | The web app's port |

`dev.sh` takes these from the shell; it doesn't read `backplane/.env`, which is for `npm start`.

## Settings in the app

Device accounts, SNMP, syslog, ACLs and the organisation's details are edited on the Settings page and stored in the
database. The management allowlist, SNMP and syslog each have an "Include in generated configs" switch; a new database
includes none of them until it's switched on.

### What each setting does in the switch config

The production config is generated for an Arista 7280CR3A-32S (`backend/src/outputs/renderProductionConfig.ts`).
These settings apply to every switch's config:

| Setting (Settings tab) | In the config |
|---|---|
| **Device accounts** (User Management) | One `username … privilege … role … secret sha512 …` line per account. The password hash is filled in only in the download. Accounts are always written; a missing role or privilege level is reported as an issue. The model can also hold per-device exceptions to the accounts (override, leave out, add one); they're applied, but no screen edits them yet. |
| **Management allowlist** (Security), when included | The `SSH-MGMT` standard ACL, attached to the SSH server. Its addresses are also permitted for SSH in the `MGMT-INBOUND` and `DIA-INBOUND` ACLs, which then deny SSH from anywhere else, including to the DIA subnet and its extra prefixes. A single address is written as `/32` or `host`, a range as itself. |
| **SNMP** (Monitoring), when included | An SNMPv3 view and group, named on the Monitoring tab, and one user per SNMP user, with its auth and privacy secrets filled in only in the download. Its allowlist's addresses are permitted for SNMP in the inbound ACLs; with out-of-band management they also form the `SNMP-MGMT` ACL the SNMP server uses. |
| **Syslog** (Monitoring), when included | Console and buffered logging, one `logging host` line per syslog host, the message format if set, and the source interface. |
| **Organization** | Not in the config. It's used by the runbooks and LOAs ([documents.md](documents.md#what-comes-from-the-organisations-settings)). |

A section that isn't included is left out of the config entirely, and so are its lines in the inbound ACLs. A
section's values are kept while it's switched off.

The device's own settings (Devices tab) and its connections add the rest:

- **Management:** with out-of-band management, the config has the MGMT VRF, the management interface with its
  address, a default route in the VRF, and SSH, SNMP, syslog and DNS through the VRF. In-band, they use the DIA
  interface and address.
- **DIA:** the default route through the DIA gateway, the DNS servers, and a loopback for each extra prefix.
- **Hostname:** the `hostname` line and the file name.
- **Connections:** an interface section each, with its description, its address, and a forced speed for a 10G or
  100G circuit. The DIA interface also gets the `DIA-INBOUND` ACL.
- **Unsupported transceivers:** the vendor name and unlock code go in a `service unsupported-transceiver` line, the
  code filled in only in the download.

A value the config needs but that isn't recorded is written as `BACKPLANE_MISSING_…` and listed as an issue on the
generated document, so it can't be deployed by mistake.

## Production

See [deployment.md](deployment.md).
