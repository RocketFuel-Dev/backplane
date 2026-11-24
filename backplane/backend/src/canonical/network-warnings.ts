import { NetworkFacts } from './network-inputs';
import { compare } from './hardware-definitions';
const messages = {
  CONFIGURATION_NOT_SUPPORTED:
    'Network facts are recorded only; configuration generation and operational validation are unavailable.',
  CONTEXT_SCOPE_UNKNOWN: 'Routing scope is unknown; no default table or VRF is inferred.',
  CONTEXT_BINDING_INCOMPLETE: 'No interface is recorded for this context.',
  INTERFACE_BINDING_UNRESOLVED: 'Interface binding is unresolved; no physical or logical interface is inferred.',
  MANAGEMENT_PATH_UNBOUND: 'Management path has no recorded interface binding.',
  MANAGEMENT_INTENT_UNKNOWN: 'Management path intent is unknown; OOB or in-band behavior is not inferred.',
  ROUTE_INCOMPLETE: 'Route destination or forwarding reference is incomplete; no route is inferred.',
  SHARED_PHYSICAL_INTERFACE:
    'A physical port is recorded in multiple contexts; valid production sharing is not established.',
  DUPLICATE_RECORDED_SCOPE:
    'Multiple contexts on this device record the same known routing scope; merging or independent routing is not inferred.',
};
export function networkWarnings(contexts: (NetworkFacts & { id: string; deviceId: string })[]) {
  const warnings: { code: string; contextId: string; relatedIds: string[]; message: string }[] = [];
  const add = (code: keyof typeof messages, contextId: string, related: string[] = []) =>
    warnings.push({ code, contextId, relatedIds: [...new Set(related)].sort(compare), message: messages[code] });
  const ports = new Map<string, Set<string>>();
  for (const c of contexts)
    for (const i of c.interfaces)
      if (i.devicePortId !== null) {
        const ids = ports.get(i.devicePortId) ?? new Set<string>();
        ids.add(c.id);
        ports.set(i.devicePortId, ids);
      }
  for (const c of contexts) {
    add('CONFIGURATION_NOT_SUPPORTED', c.id);
    if (c.routeScope.kind === 'unknown') add('CONTEXT_SCOPE_UNKNOWN', c.id);
    if (!c.interfaces.length) add('CONTEXT_BINDING_INCOMPLETE', c.id);
    for (const i of c.interfaces) if (i.kind === 'unresolved') add('INTERFACE_BINDING_UNRESOLVED', c.id, [i.id]);
    for (const p of c.managementPaths) {
      if (!p.interfaceIds.length) add('MANAGEMENT_PATH_UNBOUND', c.id, [p.id]);
      if (p.intent === 'unknown') add('MANAGEMENT_INTENT_UNKNOWN', c.id, [p.id]);
    }
    for (const r of c.routes)
      if (r.destination === null || (r.nextHop === null && r.egressInterfaceId === null))
        add('ROUTE_INCOMPLETE', c.id, [r.id]);
    for (const [port, ids] of ports)
      if (ids.size > 1 && ids.has(c.id)) add('SHARED_PHYSICAL_INTERFACE', c.id, [port, ...ids]);
    if (c.routeScope.kind !== 'unknown') {
      const matched = contexts
        .filter(
          (other) =>
            other.deviceId === c.deviceId &&
            other.routeScope.kind === c.routeScope.kind &&
            other.routeScope.vrfName === c.routeScope.vrfName,
        )
        .map((other) => other.id);
      if (matched.length > 1) add('DUPLICATE_RECORDED_SCOPE', c.id, matched);
    }
  }
  const arrayCompare = (a: string[], b: string[]) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const order = compare(a[i]!, b[i]!);
      if (order) return order;
    }
    return a.length - b.length;
  };
  return warnings.sort(
    (a, b) => compare(a.contextId, b.contextId) || compare(a.code, b.code) || arrayCompare(a.relatedIds, b.relatedIds),
  );
}
