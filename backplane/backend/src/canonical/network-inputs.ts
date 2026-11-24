import { z } from 'zod';
import { hnId, hnName } from './hardware-inputs';
import { compare } from './hardware-definitions';
const child = z.string().regex(/^net-child:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
export const childIdSchema = child;
export const utcTimestampSchema = z.string().datetime();
const ascii = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[\x01-\x7f]+$/);
const byId = <T extends { id: string }>(rows: T[]) => rows.sort((a, b) => compare(a.id, b.id));
const fields = {
  name: hnName,
  routeScope: z.object({ kind: z.enum(['unknown', 'default', 'vrf']), vrfName: hnName.nullable() }).strict(),
  interfaces: z
    .array(
      z
        .object({
          id: child,
          label: hnName,
          kind: z.enum(['physical', 'logical', 'unresolved']),
          devicePortId: hnId.nullable(),
          addresses: z.array(z.object({ family: z.enum(['ipv4', 'ipv6']), cidr: ascii(68) }).strict()).max(256),
        })
        .strict(),
    )
    .max(256)
    .transform(byId),
  routes: z
    .array(
      z
        .object({
          id: child,
          family: z.enum(['ipv4', 'ipv6']),
          destination: ascii(68).nullable(),
          nextHop: ascii(64).nullable(),
          egressInterfaceId: child.nullable(),
        })
        .strict(),
    )
    .max(256)
    .transform(byId),
  managementPaths: z
    .array(
      z
        .object({
          id: child,
          name: hnName,
          intent: z.enum(['oob', 'inband', 'unknown']),
          interfaceIds: z
            .array(child)
            .max(256)
            .refine((x) => new Set(x).size === x.length)
            .transform((x) => x.sort(compare)),
          circuitId: hnId.nullable(),
        })
        .strict(),
    )
    .max(256)
    .transform(byId),
  notes: z
    .string()
    .max(1000)
    .refine((s) => !s.includes('\0') && !/[\uD800-\uDFFF]/u.test(s))
    .nullable(),
};
export const networkFactsSchema = z.object(fields).strict();
export type NetworkFacts = z.infer<typeof networkFactsSchema>;
const unique = (p: NetworkFacts) => {
  const ids = [...p.interfaces, ...p.routes, ...p.managementPaths].map((x) => x.id);
  return new Set(ids).size === ids.length;
};
/** Inputs of the network setup functions: the complete facts, for a device or an existing setup. */
export const networkInputs = {
  create: z.object({ deviceId: hnId, ...fields }).strict().refine(unique),
  update: z.object({ contextId: hnId, ...fields }).strict().refine(unique),
};
export const factsOf = (p: NetworkFacts): NetworkFacts => ({
  name: p.name,
  routeScope: p.routeScope,
  interfaces: p.interfaces,
  routes: p.routes,
  managementPaths: p.managementPaths,
  notes: p.notes,
});
export const childrenOf = (p: NetworkFacts) => [
  ...p.interfaces.map((x) => ({ id: x.id, kind: 'interface' as const, table: 'network_interfaces' as const })),
  ...p.routes.map((x) => ({ id: x.id, kind: 'route' as const, table: 'network_routes' as const })),
  ...p.managementPaths.map((x) => ({ id: x.id, kind: 'managementPath' as const, table: 'management_paths' as const })),
];
