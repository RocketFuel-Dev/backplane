# backplane/

The BackPlane app: an npm workspace with the API (`backend/`) and the web app (`frontend/`), plus the code they share
and the development scripts.

| Folder | What it is | README |
|---|---|---|
| `backend/` | Express API, SQLite data model, document generators | [backend/README.md](backend/README.md) |
| `frontend/` | React web app | [frontend/README.md](frontend/README.md) |
| `shared/` | Types and rules used by both | [shared/README.md](shared/README.md) |
| `scripts/` | `dev.sh` (start, check, demo) and the demo sites | [../docs/development.md](../docs/development.md) |

`Dockerfile` and `compose.yaml` build and run the production image, and `.env.example` lists the settings for
`npm start`: see [docs/deployment.md](../docs/deployment.md).

To set it up and run it, see the [main README](../README.md#quick-start). For how it's built, see
[docs/architecture.md](../docs/architecture.md).
