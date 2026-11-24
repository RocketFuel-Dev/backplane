import { z } from "zod";
import { hnId, hnRev } from "./hardware-inputs";
import { hnRead } from "./hardware-network-read-schema";
import { DatabaseSync, SQLInputValue } from "node:sqlite";
import {
  NetworkFacts,
  networkFactsSchema,
  childIdSchema,
  utcTimestampSchema,
} from "./network-inputs";
import { networkWarnings } from "./network-warnings";
/** Reconstruct explicit DTOs in wire order, preserving address ordinals and raw spelling. */
export function readFacts(db: DatabaseSync, contextId: string): NetworkFacts {
  const c = db
    .prepare("SELECT * FROM network_contexts WHERE id=?")
    .get(contextId)!;
  const rows = (table: string) =>
    db
      .prepare(`SELECT * FROM ${table} WHERE context_id=? ORDER BY id`)
      .all(contextId);
  const nullable = (v: SQLInputValue) =>
    v === null ? null : z.string().parse(v);
  const facts: NetworkFacts = {
    name: z.string().parse(c.name),
    routeScope: {
      kind: c.route_scope_kind as NetworkFacts["routeScope"]["kind"],
      vrfName: nullable(c.vrf_name!),
    },
    interfaces: rows("network_interfaces").map((r) => ({
      id: hnId.parse(r.id),
      label: z.string().parse(r.label),
      kind: r.kind as NetworkFacts["interfaces"][number]["kind"],
      devicePortId: nullable(r.device_port_id!),
      addresses: db
        .prepare(
          "SELECT * FROM network_addresses WHERE interface_id=? ORDER BY ordinal",
        )
        .all(hnId.parse(r.id))
        .map((a) => ({
          family: a.family as "ipv4" | "ipv6",
          cidr: z.string().parse(a.cidr),
        })),
    })),
    routes: rows("network_routes").map((r) => ({
      id: hnId.parse(r.id),
      family: r.family as "ipv4" | "ipv6",
      destination: nullable(r.destination!),
      nextHop: nullable(r.next_hop!),
      egressInterfaceId: nullable(r.egress_interface_id!),
    })),
    managementPaths: rows("management_paths").map((r) => ({
      id: hnId.parse(r.id),
      name: z.string().parse(r.name),
      intent: r.intent as "oob" | "inband" | "unknown",
      interfaceIds: db
        .prepare(
          "SELECT interface_id FROM management_path_interfaces WHERE path_id=? ORDER BY interface_id",
        )
        .all(hnId.parse(r.id))
        .map((i) => z.string().parse(i.interface_id)),
      circuitId: nullable(r.circuit_id!),
    })),
    notes: nullable(c.notes!),
  };
  // Validation may not silently repair persisted facts.
  if (JSON.stringify(networkFactsSchema.parse(facts)) !== JSON.stringify(facts))
    throw new Error("Noncanonical stored network facts");
  return facts;
}
export function networkSnapshot(db: DatabaseSync) {
  const rows = db.prepare("SELECT * FROM network_contexts ORDER BY id").all();
  const networkContexts = rows.map((r) => ({
    id: hnId.parse(r.id),
    deviceId: hnId.parse(r.device_id),
    revision: hnRev.parse(r.revision),
    ...readFacts(db, hnId.parse(r.id)),
    createdAt: utcTimestampSchema.parse(r.created_at),
    updatedAt: utcTimestampSchema.parse(r.updated_at),
  }));
  const networkChildIdentities = db
    .prepare("SELECT * FROM network_child_identities ORDER BY id")
    .all()
    .map((r) => ({
      id: childIdSchema.parse(r.id),
      contextId: hnId.parse(r.context_id),
      kind: r.kind as "interface" | "route" | "managementPath",
      createdRevision: hnRev.parse(r.created_revision),
      retiredRevision:
        r.retired_revision === null ? null : hnRev.parse(r.retired_revision),
    }));
  return z
    .object({
      networkContexts: hnRead.networkContexts,
      networkChildIdentities: hnRead.networkChildIdentities,
      networkWarnings: hnRead.networkWarnings,
    })
    .strict()
    .parse({
      networkContexts,
      networkChildIdentities,
      networkWarnings: networkWarnings(networkContexts),
    });
}
