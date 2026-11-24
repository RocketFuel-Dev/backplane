import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { NetworkFacts, childrenOf, factsOf, networkInputs } from './network-inputs';
import { parseInput } from './input';
import type { Tx } from './store';
import { hnRequire, hnFailure } from './hardware-store';
import { parseCIDR, parseIP, addressKey } from './network-ip';
import { readFacts } from './network-read';
import { compare } from './hardware-definitions';

/** A switch's network setup (route scope, interfaces and addresses, routes, management paths) for a new device. */
export function createNetworkContext({ db }: Tx, input: z.input<typeof networkInputs.create>): string {
  const p = parseInput(networkInputs.create, input);
  return new NetworkGraph(db).save(null, p.deviceId, factsOf(p));
}

/** Replaces a network setup's facts. Children keep their identity by ID; a removed child's ID can't come back. */
export function updateNetworkContext({ db }: Tx, input: z.input<typeof networkInputs.update>): void {
  const p = parseInput(networkInputs.update, input);
  new NetworkGraph(db).save(hnRequire(db, 'network_contexts', p.contextId), null, factsOf(p));
}

class NetworkGraph {
  constructor(private db: DatabaseSync) {}
  save(current: Record<string, unknown> | null, newDeviceId: string | null, facts: NetworkFacts): string {
    const deviceId = current ? String(current.device_id) : newDeviceId!;
    hnRequire(this.db, 'devices', deviceId);
    for (const i of facts.interfaces) if (i.devicePortId !== null) hnRequire(this.db, 'device_ports', i.devicePortId);
    for (const path of facts.managementPaths)
      if (path.circuitId !== null) hnRequire(this.db, 'circuits', path.circuitId);
    // Relationships, then IP facts.
    const contextId = current ? String(current.id) : null;
    const ids = new Set(facts.interfaces.map((i) => i.id));
    for (const i of facts.interfaces)
      if (i.devicePortId !== null && hnRequire(this.db, 'device_ports', i.devicePortId).device_id !== deviceId)
        hnFailure('E');
    for (const r of facts.routes) if (r.egressInterfaceId !== null && !ids.has(r.egressInterfaceId)) hnFailure('E');
    for (const path of facts.managementPaths) if (path.interfaceIds.some((id) => !ids.has(id))) hnFailure('E');
    const proposed = childrenOf(facts);
    for (const child of proposed) {
      const identity = this.db.prepare('SELECT * FROM network_child_identities WHERE id=?').get(child.id);
      if (identity) {
        if (identity.context_id !== contextId || identity.kind !== child.kind || identity.retired_revision !== null)
          hnFailure('E');
        if (!this.db.prepare(`SELECT 1 FROM ${child.table} WHERE id=? AND context_id=?`).get(child.id, contextId!))
          throw new Error('Active identity lacks live row');
      }
    }
    // Provided facts only; no subnet, deployment, uniqueness or readiness policy.
    if ((facts.routeScope.kind === 'vrf') !== (facts.routeScope.vrfName !== null)) hnFailure('F');
    for (const i of facts.interfaces) {
      if ((i.kind === 'physical') !== (i.devicePortId !== null)) hnFailure('F');
      const addresses = new Set<string>();
      for (const a of i.addresses) {
        const parsed = parseCIDR(a.cidr, a.family);
        if (!parsed) hnFailure('F');
        const key = addressKey(parsed);
        if (addresses.has(key)) hnFailure('F');
        addresses.add(key);
      }
    }
    for (const r of facts.routes) {
      if (r.destination !== null && !parseCIDR(r.destination, r.family, true)) hnFailure('F');
      if (r.nextHop !== null && parseIP(r.nextHop)?.family !== r.family) hnFailure('F');
    }
    const before = contextId ? readFacts(this.db, contextId) : null;
    if (before && JSON.stringify(before) === JSON.stringify(facts)) return contextId!;
    const result = { entityId: contextId ?? randomUUID(), revision: current ? Number(current.revision) + 1 : 1 };
    const now = new Date().toISOString();
    if (current)
      this.db
        .prepare(
          'UPDATE network_contexts SET name=?,revision=?,route_scope_kind=?,vrf_name=?,notes=?,updated_at=? WHERE id=?',
        )
        .run(
          facts.name,
          result.revision,
          facts.routeScope.kind,
          facts.routeScope.vrfName,
          facts.notes,
          now,
          result.entityId,
        );
    else
      this.db
        .prepare(
          'INSERT INTO network_contexts(id,device_id,name,revision,route_scope_kind,vrf_name,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
        )
        .run(
          result.entityId,
          deviceId,
          facts.name,
          result.revision,
          facts.routeScope.kind,
          facts.routeScope.vrfName,
          facts.notes,
          now,
          now,
        );
    this.reconcile(result.entityId, result.revision, before, facts);
    if (JSON.stringify(readFacts(this.db, result.entityId)) !== JSON.stringify(facts))
      throw new Error('Network reconciliation mismatch');
    const active = this.db
      .prepare(
        'SELECT id,kind FROM network_child_identities WHERE context_id=? AND retired_revision IS NULL ORDER BY id',
      )
      .all(result.entityId)
      .map((r) => ({ id: String(r.id), kind: String(r.kind) }));
    if (
      JSON.stringify(active) !==
      JSON.stringify(proposed.map((c) => ({ id: c.id, kind: c.kind })).sort((a, b) => compare(a.id, b.id)))
    )
      throw new Error('Registry graph mismatch');
    return result.entityId;
  }
  private reconcile(contextId: string, revision: number, before: NetworkFacts | null, after: NetworkFacts) {
    let fired = false;
    const mutated = () => {
      if (!fired) {
        fired = true;
      }
    };
    const old = before ? childrenOf(before) : [];
    const next = childrenOf(after);
    const keep = new Set(next.map((c) => c.id));
    if (before) {
      for (const table of ['management_path_interfaces', 'network_addresses']) {
        const result = this.db.prepare(`DELETE FROM ${table} WHERE context_id=?`).run(contextId);
        if (result.changes) mutated();
      }
      const result = this.db
        .prepare(
          'UPDATE network_routes SET egress_interface_id=NULL WHERE context_id=? AND egress_interface_id IS NOT NULL',
        )
        .run(contextId);
      if (result.changes) mutated();
      // Routes and paths first; retained rows are updated later, never recreated.
      for (const kind of ['route', 'managementPath', 'interface'])
        for (const c of old.filter((c) => c.kind === kind && !keep.has(c.id))) {
          this.db.prepare(`DELETE FROM ${c.table} WHERE id=?`).run(c.id);
          mutated();
          this.db.prepare('UPDATE network_child_identities SET retired_revision=? WHERE id=?').run(revision, c.id);
        }
    }
    const oldIds = new Set(old.map((c) => c.id));
    for (const c of next)
      if (!oldIds.has(c.id)) {
        this.db
          .prepare(
            'INSERT INTO network_child_identities(id,context_id,kind,created_revision,retired_revision) VALUES(?,?,?,?,NULL)',
          )
          .run(c.id, contextId, c.kind, revision);
        mutated();
      }
    for (const i of after.interfaces) {
      if (oldIds.has(i.id))
        this.db
          .prepare('UPDATE network_interfaces SET label=?,kind=?,device_port_id=? WHERE id=?')
          .run(i.label, i.kind, i.devicePortId, i.id);
      else
        this.db
          .prepare('INSERT INTO network_interfaces(id,context_id,label,kind,device_port_id) VALUES(?,?,?,?,?)')
          .run(i.id, contextId, i.label, i.kind, i.devicePortId);
      mutated();
      i.addresses.forEach((a, ordinal) =>
        this.db
          .prepare('INSERT INTO network_addresses(context_id,interface_id,ordinal,family,cidr) VALUES(?,?,?,?,?)')
          .run(contextId, i.id, ordinal, a.family, a.cidr),
      );
    }
    for (const r of after.routes) {
      if (oldIds.has(r.id))
        this.db
          .prepare('UPDATE network_routes SET family=?,destination=?,next_hop=?,egress_interface_id=? WHERE id=?')
          .run(r.family, r.destination, r.nextHop, r.egressInterfaceId, r.id);
      else
        this.db
          .prepare(
            'INSERT INTO network_routes(id,context_id,family,destination,next_hop,egress_interface_id) VALUES(?,?,?,?,?,?)',
          )
          .run(r.id, contextId, r.family, r.destination, r.nextHop, r.egressInterfaceId);
      mutated();
    }
    for (const p of after.managementPaths) {
      if (oldIds.has(p.id))
        this.db
          .prepare('UPDATE management_paths SET name=?,intent=?,circuit_id=? WHERE id=?')
          .run(p.name, p.intent, p.circuitId, p.id);
      else
        this.db
          .prepare('INSERT INTO management_paths(id,context_id,name,intent,circuit_id) VALUES(?,?,?,?,?)')
          .run(p.id, contextId, p.name, p.intent, p.circuitId);
      mutated();
      for (const id of p.interfaceIds)
        this.db
          .prepare('INSERT INTO management_path_interfaces(path_id,context_id,interface_id) VALUES(?,?,?)')
          .run(p.id, contextId, id);
    }
    if (!fired) mutated();
  }
}
