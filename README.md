# BackPlane

BackPlane plans and documents network deployments in data centres. It tracks:

- **Sites**: rack space in a facility, with its patch panel, power and rack layout.
- **Devices** at each site: switches, media converters, servers and other equipment.
- **Fiber circuits** between sites and providers (WAVE, DIA, DZX), and how each one is patched from the panel to a
  device port.
- **Inventory**: optics, cables and devices, at sites and in the warehouse.

From that model it generates the documents a deployment needs: switch configurations, installation and staging
runbooks (HTML and PDF), and letters of authorisation (LOAs) for cross-connects.

> **Status:** the repository is being prepared for open source. The app lives in `backplane/`.

## Quick start

### Run it

With Docker, from `backplane/`:

```sh
docker compose up -d          # http://127.0.0.1:3001
```

Without Docker, see [docs/deployment.md](docs/deployment.md): `npm run build`, then `npm start` serves the API and
the web app together. Either way the first start creates an empty database and the key for stored secrets.

### Develop

Requirements:
- **Node.js 24.22 or later.** The app uses the built-in `node:sqlite`, and `.nvmrc` names the version.
- **npm.**
- **Chromium's system libraries and fonts**, to render PDFs. On Debian these are `libnss3`, `libgbm1`,
  `libxkbcommon0` and the rest that Playwright lists, plus `fontconfig` and `fonts-dejavu-core`.

```sh
cd backplane
npm ci
npm --workspace backend run playwright:install   # the Chromium headless shell used for PDFs
scripts/dev.sh start                             # API on 127.0.0.1:3031, web app on http://127.0.0.1:5191
```

The first `start` creates an empty database and the key for stored secrets. To try the app with some data,
`scripts/dev.sh demo` adds two demo sites to the running app.

The [development guide](docs/development.md) covers tests and the demo data.

## Configuration

The backend reads its settings from environment variables. The main ones:

| Variable | Default | What it sets |
|---|---|---|
| `BACKPLANE_DB_PATH` | required | The SQLite database file |
| `BACKPLANE_SECRET_KEY_FILE` | none | The key that encrypts stored secrets (device passwords, SNMP secrets) |
| `BACKPLANE_PORT` | `3001` | The API's port |
| `BACKPLANE_HOST` | `127.0.0.1` | The API's address |

`scripts/dev.sh` fills these in for local use, and `npm start` reads them from `backplane/.env`
([`.env.example`](backplane/.env.example)). [docs/configuration.md](docs/configuration.md) has the full list, including
the LOA logo (`BACKPLANE_LOA_LOGO`).

> **There is no login.** Anyone who can reach the API or web app can read and change everything. Run it only
> behind your own access control. See [docs/security.md](docs/security.md).

## Using BackPlane

> TODO: a short tour of the screens, with screenshots, covering:
> - **Sites:** create a site, add its devices, patch connections in the patch matrix, assign inventory.
> - **Fibers:** circuits between sites, their IP settings, LOAs.
> - **Warehouse:** stock and items that aren't at a site.
> - **Documents tab:** generate, keep and download configs, runbooks and LOAs.
> - **Settings:** device accounts, SNMP, syslog, the organisation's details.

## Repository layout

| Path | What it is |
|---|---|
| `backplane/backend/` | The API: Express on Node, a SQLite data model, and the document generators |
| `backplane/frontend/` | The web app: React, Vite, Tailwind |
| `backplane/shared/` | Types and rules used by both |
| `backplane/scripts/` | Development helpers (`dev.sh`, demo data) |
| `docs/` | Architecture and how-to documentation |

## Documentation

- [Architecture](docs/architecture.md): how the pieces fit together.
- [Data model](docs/data-model.md): what the database holds and how changes are made.
- [Documents](docs/documents.md): how configs, runbooks and LOAs are generated.
- [Configuration](docs/configuration.md), [deployment](docs/deployment.md) and [security](docs/security.md).
- [Development](docs/development.md): setup, running it locally, tests, demo data, troubleshooting.
- [Contributing](.github/CONTRIBUTING.md): bug reports, feature requests and pull requests.

## Contributing

Bug reports, feature requests and pull requests are welcome. [CONTRIBUTING.md](.github/CONTRIBUTING.md) explains how,
and what never to post in a public issue. Everyone taking part follows the
[code of conduct](.github/CODE_OF_CONDUCT.md).

## License

MIT. See [LICENSE](LICENSE).
