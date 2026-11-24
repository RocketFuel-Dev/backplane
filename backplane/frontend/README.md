# frontend/

The BackPlane web app: React, Vite, Tailwind and Radix UI components (shadcn style, `src/components/ui/`). Data is
fetched with TanStack Query (`src/api/hooks.ts`).

## Layout

| Folder | What it holds |
|---|---|
| `src/pages/` | Screens: dashboard, sites, fibers, connections, warehouse, network topology, settings |
| `src/components/` | Components by area: devices, patch matrix, rack, inventory, outputs (documents) and others |
| `src/api/` | API client and query hooks |
| `src/types/` | Re-exports of `../shared/types.ts` and UI types |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite development server; `/api` is proxied to `BACKPLANE_API_TARGET` |
| `npm run build` | Typecheck and build to `dist/` |
| `npx vitest run` | Run the tests |

`scripts/dev.sh start` runs it together with the API.

> TODO: the screens and what each does, and how a screen reads and changes data.
