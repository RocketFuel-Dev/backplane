/**
 * Centralized Constants and Configuration
 * 
 * This file contains all shared constants, enums, and configuration values
 * used across the BackPlane application (frontend and backend).
 * 
 * Following AAA Practice:
 * - Avoid: Eliminate duplication by centralizing constants
 * - Abbreviate: Keep names concise but clear
 * - Abstract: Group related constants for reusability
 */

// ============================================================================
// Network Provider Constants
// ============================================================================

/**
 * Common network service providers
 * Used in DIA connections, OOB management, and fiber deployments
 */
export const NETWORK_PROVIDERS = [
  'Zayo',
  'Arelion',
  'Aqua Comms',
  'Cogent',
  'Level3',
  'GTT',
  'Lumen',
  'Hurricane Electric',
  'Momentum',
  'Colt',
  'Equinix',
  'EUNetworks',
  'Other',
] as const;

export type NetworkProvider = typeof NETWORK_PROVIDERS[number];

/**
 * Provider options formatted for UI select components
 */
export const PROVIDER_OPTIONS = [
  { value: '', label: 'Select Provider...' },
  ...NETWORK_PROVIDERS.map(provider => ({ 
    value: provider, 
    label: provider 
  }))
];

// ============================================================================
// DNS Server Defaults
// ============================================================================

export interface DNSServer {
  ip: string;
  hostname: string;
}

/**
 * Common public DNS servers
 * Used as fallback/default options
 */
export const DEFAULT_DNS_SERVERS: DNSServer[] = [
  { ip: '8.8.8.8', hostname: 'dns.google' },
  { ip: '8.8.4.4', hostname: 'dns.google' },
  { ip: '1.1.1.1', hostname: 'cloudflare-dns.com' },
  { ip: '1.0.0.1', hostname: 'cloudflare-dns.com' },
];

// ============================================================================
// Device & Hardware Constants
// ============================================================================

/**
 * Supported network device models
 */
export const DEVICE_MODELS = [
  'Arista 7280CR3A-32S',
  'Arista 7280CR3A-32P',
  'Juniper QFX5200-32C',
  'Cisco Nexus 3172PQ',
] as const;

export type DeviceModel = typeof DEVICE_MODELS[number];

/**
 * Device hardware profiles
 * Defines port counts and interface naming conventions per device model
 */
export interface DeviceProfile {
  model: DeviceModel;
  portCount: number;
  interfaceFormat: (portNum: number) => string;
  description: string;
}

export const DEVICE_PROFILES: Record<string, DeviceProfile> = {
  'Arista 7280CR3A-32S': {
    model: 'Arista 7280CR3A-32S',
    portCount: 32,
    interfaceFormat: (portNum: number) => `Ethernet ${portNum}/1`,
    description: '32-port 100G QSFP switch',
  },
  'Arista 7280CR3A-32P': {
    model: 'Arista 7280CR3A-32P',
    portCount: 32,
    interfaceFormat: (portNum: number) => `Ethernet ${portNum}/1`,
    description: '32-port 100G QSFP switch with PoE',
  },
  'Juniper QFX5200-32C': {
    model: 'Juniper QFX5200-32C',
    portCount: 32,
    interfaceFormat: (portNum: number) => `et-0/0/${portNum - 1}`,
    description: '32-port 100G QSFP28 switch',
  },
  'Cisco Nexus 3172PQ': {
    model: 'Cisco Nexus 3172PQ',
    portCount: 72,
    interfaceFormat: (portNum: number) => `Ethernet1/${portNum}`,
    description: '48x10G + 6x40G switch',
  },
} as const;

/**
 * Generate switch interface names for a device
 * Supports partial model name matching (e.g., "7280CR3A-32S" matches "Arista 7280CR3A-32S")
 */
export function generateSwitchInterfaces(deviceModel: string): string[] {
  // Try exact match first
  let profile: DeviceProfile | undefined = DEVICE_PROFILES[deviceModel];
  
  // If not found, try to find by partial match
  if (!profile) {
    const partialMatch = Object.keys(DEVICE_PROFILES).find(key => 
      key.includes(deviceModel) || deviceModel.includes(key.split(' ').pop() || '')
    );
    if (partialMatch) {
      profile = DEVICE_PROFILES[partialMatch];
    } else {
      // Fallback to default Arista switch
      console.warn(`Unknown device model: ${deviceModel}, falling back to Arista 7280CR3A-32S`);
      profile = DEVICE_PROFILES['Arista 7280CR3A-32S'];
    }
  }
  
  return Array.from({ length: profile!.portCount }, (_, i) => 
    profile!.interfaceFormat(i + 1)
  );
}

/**
 * Site deployment statuses
 */
export const SITE_STATUSES = [
  'pending',
  'active', 
  'maintenance',
  'decommissioned',
] as const;

export type SiteStatus = typeof SITE_STATUSES[number];

/**
 * Connection statuses for patch matrix
 * Tracks installation/deployment state of individual connections
 */
export const CONNECTION_STATUSES = [
  'planned',
  'installed',
  'in-progress',
  'decommissioned',
] as const;

export type ConnectionStatus = typeof CONNECTION_STATUSES[number];

/**
 * Connection types for patch matrix
 */
export const CONNECTION_TYPES = [
  'dia',
  'wave',
  'backbone',
  'dzx',
  'management_oob',
] as const;

export type ConnectionType = typeof CONNECTION_TYPES[number];

/**
 * Fiber deployment types
 */
export const FIBER_TYPES = [
  'dia',
  'wave',
  'dzx',
  'management_oob',
] as const;

export type FiberType = typeof FIBER_TYPES[number];

/**
 * Management configuration types
 */
export const MANAGEMENT_TYPES = [
  { value: 'inband_single_ip', label: 'Inband Single IP' },
  { value: 'inband_vrf_loopback', label: 'Inband VRF Loopback' },
  { value: 'oob_dedicated', label: 'Out-of-Band Dedicated' },
] as const;

// ============================================================================
// Fiber Optic Hardware Constants
// ============================================================================

/**
 * Connector types for fiber optic connections
 * Used in patch matrix assignments and endpoint configurations
 */
export const CONNECTOR_TYPES = [
  { value: 'QSFP-100G-LR4', label: 'QSFP-100G-LR4' },
  { value: 'QSFP-100G-LR', label: 'QSFP-100G-LR' },
  { value: 'QSFP-100G-ERL4', label: 'QSFP-100G-ERL4' },
  { value: 'QSA+SFP-10G-LR', label: 'QSA+SFP-10G-LR' },
  { value: 'SFP-1G-LX', label: 'SFP-1G-LX' },
  { value: 'QSFP-40G-LR4', label: 'QSFP-40G-LR4' },
  { value: 'RJ45-100BASE-TX', label: 'RJ45-100BASE-TX (Copper Management)' },
] as const;

export type ConnectorType = typeof CONNECTOR_TYPES[number]['value'];

/**
 * Cable types for fiber optic connections
 * Defines physical connector configurations
 */
export const CABLE_TYPES = [
  { value: 'LC/LC', label: 'LC/LC (Duplex Lucent)' },
  { value: 'LC/UPC', label: 'LC/UPC (Ultra Physical Contact)' },
  { value: 'LC/APC', label: 'LC/APC (Angled Physical Contact)' },
  { value: 'SC/UPC', label: 'SC/UPC (Subscriber UPC)' },
  { value: 'SC/APC', label: 'SC/APC (Subscriber APC)' },
  { value: 'MPO-12', label: 'MPO-12 (Multi-fiber 12-strand)' },
  { value: 'MPO-24', label: 'MPO-24 (Multi-fiber 24-strand)' },
  { value: 'Cat6', label: 'Cat6 (Copper UTP)' },
  { value: 'Cat6a', label: 'Cat6a (Copper UTP)' },
] as const;

export type CableType = typeof CABLE_TYPES[number]['value'];

// ============================================================================
// Network Configuration Constants
// ============================================================================

/**
 * Valid VLAN ID range
 */
export const VLAN_RANGE = {
  MIN: 1,
  MAX: 4094,
} as const;

/**
 * Default VLAN starting point for auto-assignment
 */
export const DEFAULT_VLAN_START = 100;

/**
 * Common interface names
 */
export const MANAGEMENT_INTERFACES = [
  'Management1',
  'Management0',
  'em0',
  'fxp0',
] as const;

// ============================================================================
// PDU & Power Constants
// ============================================================================

/**
 * PDU outlet types
 */
export const PDU_OUTLET_TYPES = [
  'C13',
  'C19',
  'C13 & C19', // Mixed outlet types
  'L6-20',
  'L6-30',
  'Type G',
  'TBD'
] as const;

export type PDUOutletType = typeof PDU_OUTLET_TYPES[number];

/**
 * Power circuit types
 */
export const POWER_CIRCUIT_TYPES = [
  'single',
  'redundant',
] as const;

export type PowerCircuitType = typeof POWER_CIRCUIT_TYPES[number];

// ============================================================================
// Inventory & Shipment Constants
// ============================================================================

/**
 * Inventory item types
 */
export const INVENTORY_ITEM_TYPES = [
  'transceiver',
  'cable',
  'switch',
  'device',
  'adapter', // QSA, MMIC, etc.
] as const;

export type InventoryItemType = typeof INVENTORY_ITEM_TYPES[number];

/**
 * Adapter types for composite optics
 */
export const ADAPTER_TYPES = [
  { value: 'MAM1Q00A-QSA', label: 'QSA (QSFP-to-SFP Adapter)' },
  { value: 'QSA', label: 'QSA (QSFP-to-SFP Adapter)' },
  { value: 'QSA28', label: 'QSA28 (QSFP28-to-SFP28 Adapter)' },
  { value: 'MMIC', label: 'MMIC (Multi-Mode to Single-Mode Converter)' },
] as const;

/**
 * Composite optics configurations
 * Maps connector_type to its component requirements
 */
export const COMPOSITE_OPTICS_CONFIGS: Record<string, {
  label: string;
  components: Array<{
    type: 'adapter' | 'transceiver';
    model: string;
    quantity: number;
  }>;
}> = {
  'QSA+SFP-10G-LR': {
    label: 'QSA + SFP-10G-LR',
    components: [
      { type: 'adapter', model: 'MAM1Q00A-QSA', quantity: 1 },
      { type: 'transceiver', model: 'SFP-10G-LR', quantity: 1 }
    ]
  },
  'QSA+SFP-10G-SR': {
    label: 'QSA + SFP-10G-SR',
    components: [
      { type: 'adapter', model: 'MAM1Q00A-QSA', quantity: 1 },
      { type: 'transceiver', model: 'SFP-10G-SR', quantity: 1 }
    ]
  },
  'QSA+SFP-1G-LX': {
    label: 'QSA + SFP-1G-LX',
    components: [
      { type: 'adapter', model: 'MAM1Q00A-QSA', quantity: 1 },
      { type: 'transceiver', model: 'SFP-1G-LX', quantity: 1 }
    ]
  }
};

/**
 * Helper to check if a connector type is composite
 */
export function isCompositeConnector(connectorType: string): boolean {
  return connectorType in COMPOSITE_OPTICS_CONFIGS;
}

/**
 * Helper to get component requirements for a connector type
 */
export function getCompositeComponents(connectorType: string) {
  return COMPOSITE_OPTICS_CONFIGS[connectorType]?.components || [];
}

/**
 * Inventory item status values
 */
export const INVENTORY_STATUSES = [
  'available',
  'in-use',
  'reserved',
  'damaged',
  'retired',
] as const;

export type InventoryStatusType = typeof INVENTORY_STATUSES[number];

/**
 * Shipment status values
 */
export const SHIPMENT_STATUSES = [
  'planned',
  'packed',
  'in-transit',
  'delivered',
  'cancelled',
] as const;

export type ShipmentStatusType = typeof SHIPMENT_STATUSES[number];

/**
 * Shipment source types
 */
export const SHIPMENT_SOURCE_TYPES = [
  'warehouse',
  'external_vendor',
] as const;

export type ShipmentSourceType = typeof SHIPMENT_SOURCE_TYPES[number];

// NOTE: Reuse CONNECTOR_TYPES and CABLE_TYPES from above for inventory SSOT

/**
 * Common manufacturers
 */
export const TRANSCEIVER_MANUFACTURERS = [
  'Finisar',
  'Arista',
  'Juniper',
  'Cisco',
  'HPE',
  'Dell',
  'Other',
] as const;

export const CABLE_MANUFACTURERS = [
  'Corning',
  'Prysmian',
  'Panduit',
  'Belden',
  'CommScope',
  'Other',
] as const;

/**
 * Shipment carriers
 */
export const SHIPMENT_CARRIERS = [
  'FedEx',
  'UPS',
  'DHL',
  'USPS',
  'Other',
] as const;

export type ShipmentCarrier = typeof SHIPMENT_CARRIERS[number];

/**
 * Default spare policy values
 */
export const DEFAULT_SPARE_POLICY = {
  transceiversPerType: 1,
  cablesPerType: 2,
} as const;

/**
 * Inventory status display configuration
 */
export const INVENTORY_STATUS_CONFIG = {
  available: { label: 'Available', color: 'green', icon: 'check-circle' },
  'in-use': { label: 'In Use', color: 'blue', icon: 'tool' },
  reserved: { label: 'Reserved', color: 'orange', icon: 'clock' },
  damaged: { label: 'Damaged', color: 'red', icon: 'alert-triangle' },
  retired: { label: 'Retired', color: 'gray', icon: 'archive' },
} as const;

/**
 * Shipment status display configuration
 */
export const SHIPMENT_STATUS_CONFIG = {
  planned: { label: 'Planned', color: 'gray', icon: 'calendar' },
  packed: { label: 'Packed', color: 'blue', icon: 'package' },
  'in-transit': { label: 'In Transit', color: 'orange', icon: 'truck' },
  delivered: { label: 'Delivered', color: 'green', icon: 'check-circle' },
  cancelled: { label: 'Cancelled', color: 'red', icon: 'x-circle' },
} as const;

/**
 * Item purpose options for shipments
 */
export const ITEM_PURPOSES = [
  'installation',
  'spare',
  'replacement',
] as const;

export type ItemPurpose = typeof ITEM_PURPOSES[number];
