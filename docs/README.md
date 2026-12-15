# BackPlane documentation

Start with [architecture.md](architecture.md), then read the page for the part you're working on.

| Page | Covers |
|---|---|
| [architecture.md](architecture.md) | The modules, how a request flows, the main concepts and the design decisions |
| [data-model.md](data-model.md) | The SQLite model: its tables, changes and the change log, migrations, and the rules it keeps |
| [documents.md](documents.md) | Configs, installation and staging runbooks, LOAs: inputs, rendering, history, scopes, changing a template |
| [configuration.md](configuration.md) | Environment variables and files |
| [deployment.md](deployment.md) | Running it in production, with or without Docker; reaching it; small servers and an AWS Lightsail example; the LOA logo; backups and upgrades |
| [security.md](security.md) | Secrets, encryption, and the lack of authentication |
| [development.md](development.md) | Setup, `scripts/dev.sh`, running it locally, tests, demo data, troubleshooting |

To report a bug, request a feature or open a pull request, see [CONTRIBUTING.md](../.github/CONTRIBUTING.md).

Each module also has a README of its own:
- [`backplane/README.md`](../backplane/README.md)
- [`backplane/backend/README.md`](../backplane/backend/README.md)
- [`backplane/backend/src/canonical/README.md`](../backplane/backend/src/canonical/README.md)
- [`backplane/frontend/README.md`](../backplane/frontend/README.md)
- [`backplane/shared/README.md`](../backplane/shared/README.md)

## History

BackPlane started as a single JSON file, edited by hand. A Python/Jinja command-line tool generated the documents from
it, and a first web app edited the same file. The current app replaces both with a SQLite model behind that app's
screens, and its documents are ports of the earlier tool's templates.
