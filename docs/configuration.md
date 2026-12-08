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

> TODO: what each setting does in the generated configs.

## Production

See [deployment.md](deployment.md).
