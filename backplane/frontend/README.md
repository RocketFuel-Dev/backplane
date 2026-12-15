# frontend/

The BackPlane web app: React, Vite, Tailwind and Radix UI components (shadcn style, `src/components/ui/`). Data is
fetched with TanStack Query (`src/api/hooks.ts`).

## Layout

| Folder | What it holds |
|---|---|
| `src/pages/` | Screens: dashboard, sites, fibers, warehouse, network topology, settings |
| `src/components/` | Components by area: devices, patch matrix, rack, inventory, outputs (documents) and others |
| `src/api/` | API client and query hooks |
| `src/types/` | Short names for the `../shared/types.ts` types the screens use |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite development server; `/api` is proxied to `BACKPLANE_API_TARGET` |
| `npm run build` | Typecheck and build to `dist/` |
| `npx vitest run` | Run the tests |

`scripts/dev.sh start` runs it together with the API.

## Screens

Routes are in `src/App.tsx`; an unknown address goes to the dashboard.

| Address | Screen | What it does |
|---|---|---|
| `/` | Dashboard | Counts of sites and fibers, and links to create them |
| `/sites` | Sites | Search and filter sites |
| `/sites/create`, `/sites/:id/edit` | Site form | The site's details, facility and power, and its DIA addressing |
| `/sites/:id` | Site page | One site, in tabs (below) |
| `/fibers` | Fibers | Search and filter fibers |
| `/fibers/create`, `/fibers/:id/edit` | Fiber form | The circuit, its two endpoints and the partner |
| `/fibers/:id` | Fiber page | Overview, circuit, endpoints, the addressing on each side (WAVE and DZX), partner and LOA, the sites it connects. Archiving is here. |
| `/warehouse` | Warehouse | Warehouse inventory: add, change status, move to a site |
| `/topology` | Network topology | Sites and the fibers between them as a graph (React Flow) |
| `/settings` | Settings | Organization, User Management (device login accounts), Security (management allowlist), Monitoring (SNMP and syslog) |

The site page's tabs:

| Tab | Component | What it does |
|---|---|---|
| Overview | `pages/sites/SiteDetailPage.tsx` | Status, connection and fiber counts, and the site's information |
| Devices | `components/devices/` | Add, edit, install and remove devices, with their ports |
| Network | `components/forms/OOBManagementView.tsx`, `DIAConfigurationView.tsx` | The switch's management (out-of-band or in-band) and the DIA addressing |
| Power | `pages/sites/SiteDetailPage.tsx` | Power circuit and PDU |
| Patch matrix | `components/patchMatrix/` | Put fibers on panel ports and switch interfaces, edit a connection's cabling, change its state, assign its inventory |
| Fibers | `pages/sites/SiteDetailPage.tsx` | The fibers with an endpoint at the site |
| Documents | `components/outputs/DocumentsPanel.tsx` | Generate, download and delete configs, runbooks and LOAs ([docs/documents.md](../../docs/documents.md)) |
| Inventory | `components/inventory/` | Items and cables at the site: status and move. Items are assigned to connections in the patch matrix |

## How a screen reads and changes data

- **Reading:** a screen calls a query hook from `src/api/hooks.ts` (`useSite`, `useFibers`, …). Each hook has a key
  in `queryKeys` and fetches through `apiClient` (`src/api/client.ts`), which prefixes `/api` (or `VITE_API_URL`)
  and throws the server's `message` when a response isn't OK. Queries stay fresh for five minutes and aren't
  refetched on focus or remount (`src/main.tsx`), so a screen shows what it loaded until something invalidates it.
- **Changing:** a mutation hook (`useUpdateSite`, `useAssignPort`, …) sends the request and, when it succeeds,
  invalidates the queries whose data it changed; those screens then load again. The server's answer is the source
  of truth: screens don't patch the cache themselves. A failed change shows the server's message, in a toast
  (`src/hooks/use-toast.ts`) or above the form.
- **Edit conflicts:** the site and fiber forms send the `revision` they loaded. If someone saved in between, the
  server refuses with 409, and the form shows the message to reload and try again.
- **Documents** have their own client, `src/api/outputs.ts`. It checks every response's shape and turns failures into
  `OutputsError`, so the Documents tab and the fiber page's LOA panel can show a failed generation's record.
- A few older screens still call `fetch` directly (the fiber page's network configuration and archiving, adding to
  the warehouse) and refresh their data by hand. New code uses a hook.
- Types: the screens' data shapes come from `shared/types.ts`, the same file the API's views build. A change to a
  shape changes the route's view, the type and the screen together.

## Tests

Vitest, next to the code (`*.test.ts`, `*.test.tsx`): the API clients and the components with logic of their own,
such as the patch matrix's request building and the Documents tab.
