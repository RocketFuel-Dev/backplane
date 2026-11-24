/**
 * Output view: everything one generated document needs, as plain data.
 *
 * backend/src/outputs/buildSiteOutputView.ts builds it from the model only; runbooks, configs and LOAs are rendered
 * from it and never read the database directly.
 *
 * Conventions: `null` means unknown or not recorded (never a placeholder like "TBD"), except where a field says
 * "as written". Strings are trimmed.
 * Changing a field's shape needs a bump of OUTPUT_VIEW_VERSION.
 */
export const OUTPUT_VIEW_VERSION = 5 as const;

/** A secret is never carried in the view; the renderer resolves it at generation time. */
export interface SecretRef {
  kind: 'secret';
  /** Stable key, e.g. "device-account:admin:password-hash" or "snmp-user:mon:auth". */
  key: string;
}

export interface SiteOutputView {
  version: typeof OUTPUT_VIEW_VERSION;
  source: {
    /** Canonical site id. */
    siteId: string;
  };
  organization: Organization;
  site: SiteDetails;
  facility: Facility;
  power: Power | null;
  /** The switch the document is for: the one chosen, else the site's switch. Null when no switch is recorded. */
  device: SwitchDevice | null;
  /** Every device placed at the site, the document's switch included (absent on views built before it existed). */
  devices?: SiteEquipment[];
  panels: Panel[];
  /** One per usable panel-to-switch path; every segment retains its own patch facts. */
  connections: Connection[];
  /** Active patches that cannot form a unique usable panel-to-switch path. */
  connectionDiagnostics: ConnectionDiagnostic[];
  /** Every circuit referenced by a connection or with an endpoint at this site. */
  circuits: Circuit[];
  management: Management;
  settings: DeviceSettings;
  /** Stock recorded at this site (for inventory sections). */
  inventory: InventoryLine[];
  /** The site's items as the inventory screen lists them (the runbooks' inventory sections print them).
   * Optional: absent on views built before it existed. */
  inventoryItems?: InventoryItem[];
}

/** A device placed at a site: a switch, media converter, server or other equipment. */
export interface SiteEquipment {
  deviceId: string;
  name: string;
  kind: 'switch' | 'converter' | 'server' | 'other';
  manufacturer: string | null;
  model: string | null;
  serial: string | null;
  /** "U30", or null when it isn't rack-mounted. */
  position: string | null;
  installed: boolean;
  /** Its ports in order; a converter's first faces the panel. */
  ports: string[];
}

export interface InventoryItem {
  /** The item's code, as the inventory screen lists it (its ID when it has none). */
  id: string;
  type: string | null;
  model: string | null;
  serialNumber: string | null;
  status: string | null;
  notes: string | null;
  assignedInterface: string | null;
  totalQuantity: number | null;      // cables
  availableQuantity: number | null;
  inUseQuantity: number | null;
}

export interface Organization {
  legalName: string | null;
  shortName: string | null;
  address: string | null;
  primaryContact: Contact | null;
  signatory: Contact | null;
  /** Who the runbooks name for questions. Set in Settings. */
  runbookContact?: string | null;
}

export interface Contact { name: string | null; title: string | null; phone: string | null; email: string | null }

export interface SiteDetails {
  name: string;
  /** Current mutable model code used by the UI and URLs; distinct from source.siteId. */
  code: string | null;
  displayName: string | null;
  location: string | null;
  rackLocation: string | null;
  rackDimensions: { height: string | null; width: string | null; depth: string | null } | null;  // free text
  deployedDate: string | null;  // YYYY-MM-DD
  status: string | null;
  template?: string | null;  // e.g. "backbone-100g"
  /** The panel's rack unit and, for custom port names, their order (the rack diagram). */
  patchPanel?: { rackUnit: string | null; customPorts: string[] | null } | null;
}

export interface Facility {
  provider: string | null;
  facilityId: string | null;
  address: string | null;
  cage: string | null;
  cabinet: string | null;
  demarcPanel: string | null;
}

export interface Power {
  circuitType: string | null;
  circuitSpecification: string | null;
  pduModel: string | null;
  outletType: string | null;
  pduRackPosition: string | null;
}

export interface SwitchDevice {
  deviceId: string;
  hostname: string;
  manufacturer: string | null;
  model: string | null;
  serial: string | null;
  /** Config generation is only supported for the Arista 7280CR3A-32S profile. */
  hardwareProfile: string | null;
  position: string | null;           // e.g. "U37"
  installed: boolean;
  osVersion: string | null;
  osImageUrl: string | null;
  unsupportedTransceiver: { vendorName: string | null; unlockCode: SecretRef } | null;  // null when disabled
}

export interface Panel { panelId: string; name: string; portLabels: string[] }

export type TopologyPatchEnd = {
  kind: 'panelPort';
  panel: { id: string; name: string };
  port: { id: string; label: string };
} | {
  kind: 'devicePort';
  device: { id: string; name: string };
  port: { id: string; label: string };
};

export interface ConnectionSegment {
  patchId: string;
  state: 'planned' | 'installed';
  inProgress: boolean;
  legacyStatus: string | null;       // the patch matrix's status: planned, in-progress or installed
  /** Canonical A/B are retained even though the path is oriented panel-to-switch. */
  a: TopologyPatchEnd;
  b: TopologyPatchEnd;
  connectorType: string | null;
  cableType: string | null;
  mediaType: string | null;
  latency: { nominalMs: number | null; toleranceMs: number | null } | null;
  assignedItems: { kind: 'asset' | 'bulkStock'; model: string | null; serial: string | null; quantity: number }[];
}

export interface Connection {
  /** Stable ID from the recorded panel port and ordered patch IDs. */
  id: string;
  panel: Extract<TopologyPatchEnd, { kind: 'panelPort' }>;
  terminal: Extract<TopologyPatchEnd, { kind: 'devicePort' }>;
  /** Installed only when every ordered segment is installed. */
  state: 'planned' | 'installed';
  segments: ConnectionSegment[];
  /** Recorded terminal interface label, else the terminal physical port's shared profile mapping. */
  switchInterface: string | null;
  circuitId: string | null;          // canonical circuit id
  connectionType: 'wave' | 'dia' | 'dzx' | 'management_oob' | null;
  description: string | null;
  ip: ConnectionIp | null;
}

export type ConnectionDiagnosticReason =
  | 'orphan' | 'disconnected' | 'branched' | 'duplicate' | 'unsupported-device'
  | 'conflicting-circuit' | 'duplicate-circuit' | 'conflicting-connection-type'
  | 'conflicting-details' | 'ambiguous-terminal-network';

export interface ConnectionDiagnostic {
  /** Stable candidate identity; never based on names or array positions. */
  id: string;
  patchIds: string[];
  /** Every explicit segment fact remains available even when the candidate is unusable. */
  segments: ConnectionSegment[];
  reasons: ConnectionDiagnosticReason[];
  /** Every exact panel annotation is retained; malformed candidates are never collapsed to one panel. */
  panels: { patchId: string; id: string; name: string; port: { id: string; label: string }; circuitId: string | null }[];
}

export interface ConnectionProjection {
  connections: Connection[];
  diagnostics: ConnectionDiagnostic[];
}

/** Candidate failures and required facts block only the explicitly selected connection output. */
export function connectionBlockers(
  projection: ConnectionProjection,
  selectedId: string,
  output: 'physical' | 'configuration' = 'physical',
): string[] {
  const diagnostic = projection.diagnostics.find(candidate => candidate.id === selectedId);
  if (diagnostic) return diagnostic.reasons;
  const connection = projection.connections.find(candidate => candidate.id === selectedId);
  if (!connection) return ['Selected connection is no longer available'];
  if (output === 'physical') return [];
  const blockers: string[] = [];
  if (connection.switchInterface === null) blockers.push('Switch interface is missing');
  if ((connection.connectionType === 'wave' || connection.connectionType === 'dia') && connection.ip?.address == null) {
    blockers.push('Terminal IP address is missing');
  }
  return blockers;
}

export interface ConnectionIp {
  address: string | null;            // CIDR; canonical network interface address
  remoteAddress: string | null;  // waves
  gateway: string | null;            // the default route's next hop
  provider: string | null;  // DIA
  providerCircuitId: string | null;  // DIA
  circuitName: string | null;  // waves
  accessControl: boolean | null;
  dnsServers: { ip: string; hostname: string | null }[];
  extraPrefixes: { prefix: string; nextHop: string | null; description: string | null; vlan: number | null }[];
}

export interface Circuit {
  circuitId: string;
  /** Current mutable model code used by the UI and URLs; distinct from circuitId and reference. */
  code: string | null;
  type: 'wave' | 'dia' | 'dzx';
  name: string;
  legacyType: string | null;         // as the screens name it: "management_oob" for a DIA used for out-of-band management
  reference: string | null;  // the ID people quote
  provider: string | null;
  providerReference: string | null;
  bandwidth: string | null;
  status: string | null;
  installedDate: string | null;
  ourRole: 'a_side' | 'z_side' | null;
  /** Far end of DIA/DZX: the external endpoint's name (editable in the app). */
  partner: { company: string | null; contact: Contact | null } ; // company: the far side's name
  endpoints: { slot: 'A' | 'Z'; ownership: 'owned' | 'external'; siteName: string | null; externalName: string | null }[];
  /** Our end at this site: location, datacenter and cable type as written, and the panel port it's delivered to. */
  localEnd?: { location: string | null; datacenter: string | null; port: string | null; cableType: string | null } | null;
}

export interface Management {
  type: 'inband' | 'oob' | 'unknown';  // out-of-band when the switch has it, else in-band; unknown without a switch
  routerIp: string | null;
  /** Out-of-band: Management1 in the MGMT VRF with its own default route. */
  oob: { interface: string; address: string | null; gateway: string | null; vrf: string } | null;
}

export interface DeviceSettings {
  /** Device login accounts; passwords are hashes, resolved at generation. */
  accounts: { username: string; role: string | null; privilegeLevel: number | null; description: string | null; password: SecretRef }[];
  /** null = section disabled (not emitted). */
  allowlist: { ip: string; description: string | null }[] | null;
  snmp: {
    groupName: string | null; viewName: string | null;
    users: { username: string; description: string | null; auth: SecretRef; priv: SecretRef }[];
    allowlist: string[];
  } | null;  // null when disabled
  syslog: { format: string | null; hosts: { hostname: string; port: number | null; protocol: string | null; description: string | null }[] } | null;
}

export interface InventoryLine {
  kind: 'asset' | 'bulkStock';
  type: string | null;               // e.g. "transceiver"
  model: string | null;
  serial: string | null;
  quantity: number;
  inUse: number;
  condition: string | null;
}

/** LOA rule: issue only when these are present; contact fields are optional. */
export function loaBlockers(view: SiteOutputView, circuitId: string): string[] {
  const circuit = view.circuits.find(c => c.circuitId === circuitId);
  const connection = view.connections.find(c => c.circuitId === circuitId);
  const panelCandidates = view.connectionDiagnostics
    .map(candidate => ({ candidate, panel: candidate.panels.find(panel => panel.circuitId === circuitId) }))
    .filter((item): item is { candidate: ConnectionDiagnostic; panel: ConnectionDiagnostic['panels'][number] } => item.panel !== undefined);
  const blockers: string[] = [];
  if (!circuit) return ['Circuit not at this site'];
  if (circuit.type !== 'dzx' || circuit.ourRole !== 'z_side') blockers.push('Only Z-side DZX circuits get an LOA');
  if (circuit.code === null) blockers.push('Customer fiber ID is missing');
  if (!circuit.partner.company) blockers.push('Partner company is missing');
  if (panelCandidates.some(({ candidate }) => candidate.reasons.includes('duplicate-circuit'))) blockers.push('Panel circuit identity is duplicated');
  if (panelCandidates.some(({ candidate }) => candidate.reasons.includes('conflicting-circuit'))) blockers.push('Panel circuit identity conflicts');
  if (!connection?.panel.port.label && !panelCandidates[0]?.panel.port.label) blockers.push('Panel port is missing (circuit not patched)');
  return blockers;
}
