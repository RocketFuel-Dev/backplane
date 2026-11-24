import { inCircuitOrder, type Model } from './model';
import { circuitType, interfaceName } from './sites';

/** The fiber shapes (shared/types.ts FiberDeployment, FiberListItem), built from the database. */

type Raw = Record<string, any>;
const s0 = (v: string | null | undefined) => v ?? '';

/** Each owned side of the circuit with the panel port it's handed off at and the switch interface it's patched to. */
function endpoints(m: Model, circuitId: string): Raw[] {
  return m.s.endpoints
    .filter(e => e.circuitId === circuitId && e.ownership === 'owned' && e.siteId)
    .sort((a, b) => a.slot.localeCompare(b.slot))
    .map(e => {
      const details = m.s.siteDetails.find(d => d.siteId === e.siteId);
      const handoff = m.s.handoffs.find(h => h.endpointId === e.id);
      const handoffPort = handoff ? m.s.ports.find(p => p.id === handoff.portIds[0]) : undefined;
      const patch = m.s.localPatches.find(p => p.endpointId === e.id && (p.state === 'installed' || p.state === 'planned'));
      const panelEnd = patch ? [patch.a, patch.b].find(x => x.kind === 'panelPort') : undefined;
      const deviceEnd = patch ? [patch.a, patch.b].find(x => x.kind === 'devicePort') : undefined;
      const port = handoffPort ?? m.s.ports.find(p => p.id === panelEnd?.portId);
      const connection = patch ? m.s.connectionDetails.find(d => d.patchId === patch.id) : undefined;
      // Imported ends keep the location, datacenter and cable type their fiber record gave; new ones follow the site.
      const end = m.endpoint.get(e.id);
      const endpoint: Raw = {
        site_id: m.siteCode.get(e.siteId!) ?? e.siteId,
        location: s0(end?.location ?? details?.location),
        datacenter: s0(end?.datacenter ?? details?.location),
      };
      if (port) endpoint.port = port.label;
      const cableType = end?.cableType ?? connection?.cableType;
      if (cableType) endpoint.cable_type = cableType;
      if (connection?.connectorType) endpoint.connector_type = connection.connectorType;
      if (deviceEnd) endpoint.interface = interfaceName(m, deviceEnd.portId);
      return endpoint;
    });
}

export function fiberDeployment(m: Model, circuitId: string): Raw {
  const c = m.s.circuits.find(x => x.id === circuitId)!;
  const d = m.s.circuitDetails.find(x => x.circuitId === circuitId) as Raw | undefined;
  const ends = m.s.endpoints.filter(e => e.circuitId === circuitId);
  const owned = ends.filter(e => e.ownership === 'owned');
  const external = ends.find(e => e.ownership === 'external');
  const contact = { name: s0(d?.partnerContactName), title: s0(d?.partnerContactTitle), phone: s0(d?.partnerContactPhone), email: s0(d?.partnerContactEmail) };
  const fiber: Raw = {
    id: m.circuitCode.get(circuitId),
    revision: c.revision,
    metadata: {
      name: c.name,
      type: circuitType(m, circuitId),
      provider: s0(d?.provider),
      bandwidth: s0(d?.bandwidth),
      status: d?.status ?? 'pending',
      installed_date: s0(d?.installedDate),
    },
    circuit: {
      circuit_id: s0(d?.reference),
      provider_reference: s0(d?.providerReference),
      diversity: s0(d?.diversity),
      protection: s0(d?.protection),
    },
    endpoints: endpoints(m, circuitId),
  };
  // DIA and DZX: one owned and one external side, the partner being the external side's name. Waves have two
  // owned sides; their partner company (the carrier's name) is kept with their details.
  fiber.connection_relationship = {
    our_role: owned.length === 1 && owned[0]!.slot === 'Z' ? 'z_side' : 'a_side',
    // A wave's partner (the carrier's company name) is kept with its details.
    partner_company: external ? s0(external.externalName) : s0(m.partnerCompany.get(circuitId)),
    partner_contact: contact,
  };
  if (m.archived.has(circuitId)) fiber.archived = true;
  return fiber;
}

export function fiberListItem(m: Model, circuitId: string): Raw {
  const f = fiberDeployment(m, circuitId);
  return {
    id: f.id,
    name: f.metadata.name,
    type: f.metadata.type,
    provider: f.metadata.provider,
    bandwidth: f.metadata.bandwidth,
    status: f.metadata.status,
    endpoints: f.endpoints.map((e: Raw) => e.site_id),
    lastModified: f.metadata.installed_date,
  };
}

export function activeCircuitIds(m: Model): string[] {
  return inCircuitOrder(m, m.s.circuits.filter(c => !m.archived.has(c.id)).map(c => c.id));
}
