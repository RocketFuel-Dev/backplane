import { z } from 'zod';
import { SITE_STATUSES, CONNECTION_STATUSES, CONNECTION_TYPES, FIBER_TYPES } from './constants';

// Inventory and Shipment enums
const INVENTORY_ITEM_TYPES = ['transceiver', 'cable', 'switch', 'device', 'adapter'] as const;
const INVENTORY_STATUSES = ['available', 'in-use', 'reserved', 'damaged', 'retired'] as const;
const SHIPMENT_STATUSES = ['planned', 'packed', 'in-transit', 'delivered', 'cancelled'] as const;
const SHIPMENT_SOURCE_TYPES = ['warehouse', 'external_vendor'] as const;

// Base types (the shapes the screens send) - using centralized constants
export const SiteStatus = z.enum(SITE_STATUSES as any);
export const ConnectionStatus = z.enum(CONNECTION_STATUSES as any);
export const ConnectionType = z.enum(CONNECTION_TYPES as any);
export const FiberType = z.enum(FIBER_TYPES as any);
export const ManagementType = z.enum(['inband_single_ip', 'inband_vrf_loopback', 'oob_dedicated']);

// Rack dimensions schema
export const RackDimensions = z.object({
  height: z.string(),
  depth: z.string(),
  width: z.string(),
});

// Patch panel info schema
export const PatchPanelInfo = z.object({
  max_ports: z.number(),
  rack_unit: z.union([z.string(), z.number()]),
  
  // A port_range directly on the patch panel (older sites have it)
  // Some sites have port_range directly on patch_panel
  port_range: z.string().optional(),
  
  // Port naming configuration (optional - defaults to "Port X" format)
  port_naming: z.object({
    strategy: z.enum(['standard', 'range', 'prefix', 'custom', 'pair']),
    
    // For 'range' strategy (e.g., "X001-X012")
    port_range: z.string().optional(),
    
    // For 'prefix' strategy (e.g., "PP" + zero-padded numbers)
    port_prefix: z.string().optional(),
    port_format: z.enum(['numeric', 'zero-padded', 'alphanumeric']).optional(),
    port_padding: z.number().optional(),
    
    // For 'custom' strategy (manually defined list)
    custom_ports: z.array(z.string()).optional(),
    
    // For 'pair' strategy (duplex naming like "Port 1 (X01/X02)")
    pair_range: z.string().optional(), // e.g., "X01-X12"
    pair_label_format: z.enum(['port_number', 'custom']).optional(), // "Port 1" or custom label
    pair_custom_label: z.string().optional(), // e.g., "Fiber" for "Fiber 1 (X01/X02)"
  }).optional(),
  
  // Additional metadata
  panel_location: z.string().optional(), // e.g., "U46"
  connector_type: z.string().optional(), // e.g., "LC/PC"
});

// Unsupported transceiver unlock schema
export const UnsupportedTransceiver = z.object({
  enabled: z.boolean(),
  vendor_name: z.string(),
  unlock_code: z.string(),
});

// Device info schema
export const DeviceInfo = z.object({
  hostname: z.string(),
  serial: z.string(),
  model: z.string().optional(), // Can be unknown during initial site creation
  os_version: z.string(),
  eos_image_url: z.string().optional(), // Can be unknown during initial site creation
  rack_unit: z.string(),
  unsupported_transceiver: UnsupportedTransceiver.optional(),
});

// DNS server schema
export const DnsServer = z.object({
  ip: z.string(),
  hostname: z.string(),
});

// Extra prefix schema
export const ExtraPrefix = z.object({
  prefix: z.string(),
  next_hop: z.string(),
  description: z.string(),
  vlan: z.number(),
});

// IP configuration schema
export const IpConfig = z.object({
  ip_address: z.string(),
  gateway: z.string().optional(),
  remote_ip: z.string().optional(),
  circuit_name: z.string().optional(),
  provider: z.string().optional(),
  circuit_id: z.string().optional(),
  access_control: z.boolean().optional(),
  dns_servers: z.array(DnsServer).optional(),
  extra_prefixes: z.array(ExtraPrefix).optional(),
});

// WAVE Network Configuration schema for point-to-point connections
export const WAVEEndpointConfig = z.object({
  ip_address: z.string(), // e.g., "10.10.10.1/31"
  interface: z.string(), // e.g., "Ethernet1/1"
  description: z.string().optional(), // e.g., "ASH-NYC Backbone"
});

export const WAVENetworkConfig = z.object({
  // Point-to-point IP configuration
  local_endpoint: WAVEEndpointConfig,
  remote_endpoint: WAVEEndpointConfig.extend({
    remote_site: z.string(), // e.g., "ABC-XY1"
  }),
  subnet_mask: z.number().min(30).max(31), // /30 or /31 for point-to-point
  circuit_name: z.string(), // e.g., "ASH_NYC_Backbone"
  
  // Optional BGP configuration
  bgp_config: z.object({
    local_as: z.number(),
    remote_as: z.number(),
    neighbor_ip: z.string(),
    authentication: z.string().optional(),
  }).optional(),
  
  // Optional monitoring configuration
  monitoring: z.object({
    ping_target: z.string(),
    expected_rtt: z.number(), // in milliseconds
    monitoring_enabled: z.boolean(),
  }).optional(),
});

// Connection schema
export const Connection = z.object({
  patch_panel_port: z.string(),
  switch_interface: z.string(),
  connector_type: z.string(),
  cable_type: z.string(),
  fiber_ref: z.string(),
  connection_type: ConnectionType,
  status: ConnectionStatus.optional(), // Installation status: planned, installed, in-progress, decommissioned
  description: z.string(),
  media_type: z.string().optional(), // e.g., "Single-Mode Fiber"
  fiber_count: z.number().positive().optional(),
  ip_config: IpConfig.optional(),
  breakout_notes: z.string().optional(),

  // NEW: Inventory assignment (optional, added when inventory is assigned)
  assigned_inventory: z.object({
    // Adapter (for composite optics like QSA+SFP-10G-LR)
    adapter_id: z.string().optional(), // References specific adapter item
    
    // Transceiver (for all optics, standalone or part of composite)
    transceiver_id: z.string().optional(), // References specific transceiver item
    
    // Cable (unchanged)
    cable_model: z.string().optional(), // References cable model (not specific item)
  }).optional(),

  // Latency monitoring thresholds (for wave/backbone connections)
  latency_nominal_ms: z.number().positive().optional(),    // Expected baseline RTT in ms
  latency_tolerance_ms: z.number().positive().optional(),  // Acceptable deviation from nominal in ms
});

// Patch matrix schema
export const PatchMatrix = z.object({
  description: z.string(),
  connections: z.array(Connection),
});

// Management config schema
export const ManagementConfig = z.object({
  type: ManagementType,
  vrf_name: z.string().optional(),
  loopback_ip: z.string().optional(),
  // OOB management fields
  oob_ip: z.string().optional(), // Management interface IP (e.g., "192.168.1.10/24")
  oob_gateway: z.string().optional(), // Management interface gateway
  oob_interface: z.string().optional(), // Management interface name (e.g., "Management1")
});

// Network config schema. Management belongs to each device (SiteDevice.management); the router IP is the site's.
export const NetworkConfig = z.object({
  router_ip: z.string(),
  management: ManagementConfig.optional(),
});

// A device at a site (the Devices tab): the device fields, plus what tells several apart
export const DeviceKind = z.enum(['switch', 'converter', 'server', 'other']);
export const SiteDevice = DeviceInfo.extend({
  id: z.string(),
  kind: DeviceKind,
  status: z.enum(['planned', 'installed']),
  // A device's own ports; a profiled switch (the 32S) has none listed, its ports follow its model
  ports: z.array(z.object({ id: z.string(), label: z.string() })).optional(),
  // Not for converters
  management: ManagementConfig.optional(),
});

// Facility info schema
export const FacilityInfo = z.object({
  provider: z.string(),
  facility_id: z.string(),
  address: z.string(),
  cage_info: z.object({
    cage_number: z.string(),
    cabinet_number: z.string(),
    demarc_panel: z.string(),
  }),
});

// Power management schema
export const PowerCircuit = z.object({
  specification: z.string(), // e.g., "208V 20A"
  type: z.enum(['single', 'redundant']),
});

export const PDUInfo = z.object({
  model_description: z.string(),
  outlet_type: z.string(), // Allow any outlet type string (C13, C19, L6-20, L6-30, custom, etc.)
  rack_position: z.string().optional(),
});

export const PowerManagement = z.object({
  power_circuit: PowerCircuit,
  pdu: PDUInfo,
});

// Partner relationship schema
export const PartnerContact = z.object({
  name: z.string(),
  title: z.string(),
  phone: z.string(),
  email: z.string(),
});

export const ConnectionRelationship = z.object({
  our_role: z.enum(['a_side', 'z_side']),
  partner_company: z.string(),
  partner_contact: PartnerContact.optional(),
});

// Company information schema
export const CompanyContact = z.object({
  name: z.string(),
  title: z.string(),
  phone: z.string(),
  email: z.string(),
});

// Letterhead branding the first app's company form had. Nothing reads it: the LOA logo is set with
// BACKPLANE_LOA_LOGO (backend/src/outputs/loaLogo.ts).
export const CompanyBranding = z.object({
  logo_path: z.string().optional(),
  logo_height_mm: z.number().optional(),
  accent_color: z.string().optional(),
  tagline: z.string().optional(),
});

export const CompanyInformation = z.object({
  legal_name: z.string(),
  short_name: z.string(),
  contact: z.object({
    primary: CompanyContact,
    authorized_signatory: CompanyContact,
  }),
  business_address: z.string(),
  runbook_contact: z.string().optional(),   // who the runbooks name for questions
  website: z.string().optional(),
  branding: CompanyBranding.optional(),
  loa_defaults: z.object({
    validity_days: z.number().optional(),
  }).optional(),
});

// Site metadata schema
export const SiteMetadata = z.object({
  name: z.string(),
  site_name: z.string(),
  location: z.string(),
  rack_location: z.string(),
  rack_dimensions: RackDimensions,
  patch_panel: PatchPanelInfo,
  deployed_date: z.string(),
  status: SiteStatus,
  template: z.string(),
});

// Site deployment schema
export const SiteDeployment = z.object({
  id: z.string(),
  metadata: SiteMetadata,
  devices: z.array(SiteDevice),
  facility: FacilityInfo.optional(),
  power_management: PowerManagement.optional(),
  patch_matrix: PatchMatrix,
  network: NetworkConfig,
  fiber_connections: z.array(z.string()),
});

// Fiber endpoint schema
export const FiberEndpoint = z.object({
  site_id: z.string(),
  location: z.string(),
  datacenter: z.string(),
  port: z.string().optional(), // Made optional for patch matrix assignment
  cable_type: z.string().optional(),
  connector_type: z.string().optional(),
  interface: z.string().optional(), // Made optional for patch matrix assignment
});

// Circuit info schema
export const CircuitInfo = z.object({
  circuit_id: z.string(),
  provider_reference: z.string(),
  diversity: z.string(),
  protection: z.string(),
});

// Fiber metadata schema
export const FiberMetadata = z.object({
  name: z.string(),
  type: FiberType,
  provider: z.string(),
  bandwidth: z.string(),
  status: SiteStatus,
  installed_date: z.string(),
});

// Fiber deployment schema
export const FiberDeployment = z.object({
  id: z.string(),
  metadata: FiberMetadata,
  circuit: CircuitInfo,
  connection_relationship: ConnectionRelationship.optional(),
  endpoints: z.array(FiberEndpoint),
  company_information: CompanyInformation.optional(),
  wave_network_config: WAVENetworkConfig.optional(), // WAVE/backbone network configuration
});

// SNMPv3 User schema
export const SNMPv3User = z.object({
  username: z.string().min(1),
  auth_password: z.string().min(8),  // Plaintext, hashed on-device with engineID
  priv_password: z.string().min(8),  // Plaintext, hashed on-device with engineID
  description: z.string().optional(),
});

// SNMP Configuration schema
export const SNMPConfig = z.object({
  enabled: z.boolean().default(true),
  users: z.array(SNMPv3User).default([]),
  view_name: z.string().default('MONITOR'),
  group_name: z.string().default('NMS'),
  whitelisted_ips: z.array(z.object({
    ip: z.string(),
    description: z.string(),
  })).default([]),  // IPs allowed to query SNMP
});

// Syslog Host schema
export const SyslogHost = z.object({
  hostname: z.string().min(1),
  port: z.number().min(1).max(65535).default(514),
  protocol: z.enum(['tcp', 'udp']).default('udp'),
  description: z.string().optional(),
});

// Syslog Configuration schema
export const SyslogConfig = z.object({
  enabled: z.boolean().default(true),
  format: z.enum(['rfc5424', 'rfc3164']).default('rfc5424'),
  hosts: z.array(SyslogHost).default([]),
});

// Network management schema
export const NetworkManagement = z.object({
  whitelisted_ips: z.array(z.object({
    ip: z.string(),
    description: z.string(),
  })),
  telemetry: z.object({
    placeholder_field: z.boolean(),
  }),
  snmp: SNMPConfig.optional(),
  syslog: SyslogConfig.optional(),
  /** Which sections generated configs include. */
  included: z.object({ allowlist: z.boolean(), snmp: z.boolean(), syslog: z.boolean() }).optional(),
});

// User account schema
export const UserAccount = z.object({
  username: z.string(),
  privilege_level: z.number(),
  role: z.enum(['network-admin', 'operator', 'read-only']),
  description: z.string(),
  password: z.string().optional(), // Legacy field, deprecated - use password_encrypted
  password_encrypted: z.string().optional(), // SHA-512 or AES-128 encrypted password
  password_encryption_type: z.enum(['sha512', 'aes128']).optional(), // Encryption method used
  password_encryption_version: z.string().optional(), // For future algorithm updates
});

// User management schema
export const UserManagement = z.object({
  authentication_method: z.string(),
  accounts: z.array(UserAccount),
});

// Inventory Item Schema
export const InventoryItem = z.object({
  id: z.string(),
  type: z.enum(INVENTORY_ITEM_TYPES),

  // Hardware specifications
  model: z.string(),
  manufacturer: z.string().optional(),
  part_number: z.string().optional(),

  // For transceivers
  transceiver_specs: z.object({
    form_factor: z.string(),
    speed: z.string(),
    reach: z.string(),
    wavelength: z.string().optional(),
  }).optional(),

  // For cables
  cable_specs: z.object({
    connector_type: z.string(),
    cable_type: z.string(),
    length: z.string().optional(),
    fiber_count: z.number().optional(),
  }).optional(),

  // For switches/devices
  device_specs: z.object({
    hostname: z.string().optional(),
    os_version: z.string().optional(),
    port_count: z.number().optional(),
    rack_unit: z.string().optional(),
  }).optional(),

  // For adapters (QSA, MMIC, etc.)
  adapter_specs: z.object({
    adapter_type: z.string(), // "QSA", "QSA28", "MMIC"
    input_form_factor: z.string(), // "QSFP-100G-LR4", "QSFP28-100G-LR"
    output_form_factor: z.string(), // "SFP-10G-LR", "SFP28-25G-SR"
  }).optional(),

  // Quantity tracking (for bulk items like cables)
  total_quantity: z.number().nonnegative().optional(), // Total quantity in inventory (can be 0 when depleted)
  available_quantity: z.number().nonnegative().optional(), // Available quantity
  in_use_quantity: z.number().nonnegative().optional(), // Quantity currently in use

  // Individual item tracking (for transceivers and specific items)
  serial_number: z.string().optional(),

  // Status (for individual items)
  status: z.enum(INVENTORY_STATUSES).optional(),

  // Connection assignment (if in-use or reserved, only for site inventory)
  assigned_to: z.object({
    connection_interface: z.string(),
    assigned_date: z.string(),
  }).optional(),

  // Shipment tracking
  received_via_shipment_id: z.string().optional(),
  received_date: z.string().optional(),

  // Metadata
  notes: z.string().optional(),
  warranty_expiry: z.string().optional(),
});

// Enhanced Site Deployment Schema (with inventory)
export const SiteDeploymentWithInventory = SiteDeployment.extend({
  inventory: z.object({
    items: z.record(z.string(), InventoryItem),
  }).optional(),
});

// Warehouse Inventory Structure
export const WarehouseInventoryData = z.object({
  items: z.record(z.string(), InventoryItem),
  reorder_levels: z.record(z.string(), z.object({
    minimum_quantity: z.number(),
    reorder_quantity: z.number(),
  })),
});

// Shipment Schema
export const Shipment = z.object({
  id: z.string(),
  source: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('warehouse'),
      id: z.string().optional(),
      name: z.string().optional(),
    }),
    z.object({
      type: z.literal('external_vendor'),
      vendor_name: z.string(),
      id: z.string().optional(),
      name: z.string().optional(),
    }),
  ]),
  destination: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('warehouse'),
    }),
    z.object({
      type: z.literal('site'),
      site_id: z.string(),
      site_name: z.string().optional(),
      facility_address: z.string().optional(),
    }),
  ]),
  status: z.enum(SHIPMENT_STATUSES),
  items: z.array(z.object({
    item_type: z.enum(INVENTORY_ITEM_TYPES),
    model: z.string(),
    quantity: z.number(),
    serial_numbers: z.array(z.string()).optional(),
    // NEW: Track specific warehouse inventory items for itemized tracking
    warehouse_item_ids: z.array(z.string()).optional(),
    purpose: z.enum(['installation', 'spare', 'replacement']).optional(),
    for_connections: z.array(z.string()).optional(),
    notes: z.string().optional(),
  })),
  tracking_number: z.string().optional(),
  carrier: z.string().optional(),
  created_date: z.string(),
  planned_ship_date: z.string().optional(),
  actual_ship_date: z.string().optional(),
  expected_delivery_date: z.string().optional(),
  estimated_delivery_date: z.string().optional(),
  actual_delivery_date: z.string().optional(),
  related_site_deployment: z.string().optional(),
  related_connections: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

// Complete deployments database schema
export const DeploymentsDatabase = z.object({
  version: z.string(),
  last_updated: z.string(),
  company_information: CompanyInformation.optional(),
  network_management: NetworkManagement,
  user_management: UserManagement,
  site_deployments: z.record(z.string(), SiteDeploymentWithInventory),
  fiber_deployments: z.record(z.string(), FiberDeployment),

  // NEW: Warehouse inventory (root-level object)
  warehouse_inventory: WarehouseInventoryData.optional(),

  // NEW: Shipments (root-level object)
  shipments: z.record(z.string(), Shipment).optional(),
});

// Type exports for TypeScript
export type SiteStatusType = z.infer<typeof SiteStatus>;
export type ConnectionStatusType = z.infer<typeof ConnectionStatus>;
export type ConnectionTypeType = z.infer<typeof ConnectionType>;
export type FiberTypeType = z.infer<typeof FiberType>;
export type ManagementTypeType = z.infer<typeof ManagementType>;
export type RackDimensionsType = z.infer<typeof RackDimensions>;
export type PatchPanelInfoType = z.infer<typeof PatchPanelInfo>;
export type UnsupportedTransceiverType = z.infer<typeof UnsupportedTransceiver>;
export type DeviceInfoType = z.infer<typeof DeviceInfo>;
export type SiteDeviceType = z.infer<typeof SiteDevice>;
export type DnsServerType = z.infer<typeof DnsServer>;
export type ExtraPrefixType = z.infer<typeof ExtraPrefix>;
export type IpConfigType = z.infer<typeof IpConfig>;
export type WAVEEndpointConfigType = z.infer<typeof WAVEEndpointConfig>;
export type WAVENetworkConfigType = z.infer<typeof WAVENetworkConfig>;
export type ConnectionType = z.infer<typeof Connection>;
export type PatchMatrixType = z.infer<typeof PatchMatrix>;
export type ManagementConfigType = z.infer<typeof ManagementConfig>;
export type NetworkConfigType = z.infer<typeof NetworkConfig>;
export type SiteMetadataType = z.infer<typeof SiteMetadata>;
export type SiteDeploymentType = z.infer<typeof SiteDeployment>;
export type FiberEndpointType = z.infer<typeof FiberEndpoint>;
export type CircuitInfoType = z.infer<typeof CircuitInfo>;
export type FiberMetadataType = z.infer<typeof FiberMetadata>;
export type FiberDeploymentType = z.infer<typeof FiberDeployment>;
export type NetworkManagementType = z.infer<typeof NetworkManagement>;
export type SNMPv3UserType = z.infer<typeof SNMPv3User>;
export type SNMPConfigType = z.infer<typeof SNMPConfig>;
export type SyslogHostType = z.infer<typeof SyslogHost>;
export type SyslogConfigType = z.infer<typeof SyslogConfig>;
export type UserAccountType = z.infer<typeof UserAccount>;
export type UserManagementType = z.infer<typeof UserManagement>;
export type DeploymentsDatabaseType = z.infer<typeof DeploymentsDatabase>;
export type CompanyInformationType = z.infer<typeof CompanyInformation>;

// API Response types
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface PaginatedResponse<T = unknown> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  stats?: Record<string, any>; // Optional aggregated statistics
}

// Site list item for dashboard
export interface SiteListItem {
  id: string;
  name: string;
  location: string;
  status: SiteStatusType;
  deviceModel?: string;
  connectionCount: number;
  lastModified: string;
}

// Fiber list item for dashboard
export interface FiberListItem {
  id: string;
  name: string;
  type: FiberTypeType;
  provider: string;
  bandwidth: string;
  status: SiteStatusType;
  endpoints: string[];
  lastModified: string;
}

// Connection summary for site detail
export interface ConnectionSummary {
  id: string;
  siteId: string;
  type: ConnectionTypeType;
  interface: string;
  status: ConnectionStatusType;
  fiberReference?: string;
  description: string;
  connector_type?: string;
  cable_type?: string;
  assigned_inventory?: {
    adapter_id?: string; // References specific adapter item (for composite optics)
    transceiver_id?: string; // References specific transceiver item
    cable_model?: string; // References cable model (not specific item)
  };
}

// Network topology node
export interface NetworkNode {
  id: string;
  name: string;
  type: 'site' | 'external';
  location: string;
  status: SiteStatusType;
  x?: number;
  y?: number;
}

// Network topology edge
export interface NetworkEdge {
  id: string;
  source: string;
  target: string;
  type: ConnectionTypeType;
  bandwidth: string;
  status: SiteStatusType;
  label?: string;
}

// Form validation errors
export interface ValidationErrors {
  [key: string]: string[] | ValidationErrors;
}

// Runbook generation types
export type RunbookScope = 
  | 'installation-full'
  | 'rack-and-stack' 
  | 'rack-and-dia' 
  | 'patching' 
  | 'configuration' 
  | 'verification' 
  | 'physical-only' 
  | 'network-only'
  | 'installation-custom'
  | 'staging-full'
  | 'staging-minimal'
  | 'staging-config-only'
  | 'staging-with-shipment'
  | 'staging-eos-update'
  | 'staging-custom';

export interface RunbookRequest {
  siteId: string;
  template: 'staging' | 'installation';
  formats: Array<'pdf' | 'html' | 'markdown' | 'txt'>;
  // Scope options (defaults to -full if not provided)
  scope?: RunbookScope;
  sections?: string[];
  connections?: string[];
  shipments?: string[];
  showContext?: boolean;
}

export interface RunbookGeneration {
  id: string;
  siteId: string;
  siteName: string;
  template: 'staging' | 'installation' | 'partial';
  formats: Array<'pdf' | 'html' | 'markdown' | 'txt'>;
  status: 'pending' | 'generating' | 'completed' | 'failed';
  createdAt: string;
  completedAt?: string;
  error?: string;
  files: Array<{
    format: 'pdf' | 'html' | 'markdown' | 'txt';
    filename: string;
    url: string;
    size?: number;
  }>;
  // Partial runbook metadata
  scope?: RunbookScope;
  scopeDescription?: string;
  connectionCount?: number;
}

export interface RunbookHistory {
  generations: RunbookGeneration[];
  totalCount: number;
}

// Filter options for search/filtering
export interface FilterOptions {
  sites: {
    statuses: string[];
    locations: string[];
    deviceModels: string[];
    templates: string[];
  };
  fibers: {
    types: string[];
    providers: string[];
    statuses: string[];
    bandwidths: string[];
  };
}

export interface SystemStats {
  totalSites: number;
  totalFibers: number;
  activeSites: number;
  pendingSites: number;
  activeConnections: number;
  lastUpdated: string;
  healthStatus: 'healthy' | 'warning' | 'error';
}

// Search and filtering types
export interface SiteSearchParams {
  q?: string;
  status?: SiteStatusType[];
  location?: string[];
  template?: string[];
  page?: number;
  limit?: number;
  sortBy?: 'name' | 'location' | 'status' | 'deployed_date';
  sortOrder?: 'asc' | 'desc';
}

export interface FiberSearchParams {
  q?: string;
  type?: FiberTypeType[];
  provider?: string[];
  status?: SiteStatusType[];
  bandwidth?: string[];
  page?: number;
  limit?: number;
  sortBy?: 'name' | 'provider' | 'bandwidth' | 'status' | 'installed_date';
  sortOrder?: 'asc' | 'desc';
}

// LOA (Letter of Authorization) types
export interface LOAGeneration {
  loaId: string;
  fiberId: string;
  issueDate: string;
  expiryDate: string;
  status: 'pending' | 'generating' | 'completed' | 'failed';
  downloadUrl?: string;
  errorMessage?: string;
  createdAt: string;
}

export interface LOARequest {
  fiberId: string;
  specialInstructions?: string;
}

export interface LOAHistory {
  loas: LOAGeneration[];
  totalCount: number;
}

// Power management types
export interface PowerManagementUpdate {
  power_circuit: {
    specification: string;
    type: 'single' | 'redundant';
  };
  pdu: {
    model_description: string;
    outlet_type: string; // Free form - can be C13, C19, C13 & C19, L6-20, etc.
    rack_position?: string;
  };
}

// Partner relationship types
export interface PartnerRelationshipUpdate {
  our_role: 'a_side' | 'z_side';
  partner_company: string;
  partner_contact?: {
    name: string;
    title: string;
    phone: string;
    email: string;
  };
}

// Network validation types
export interface NetworkValidationError {
  type: 'ip_conflict' | 'subnet_invalid' | 'bgp_as_conflict' | 'missing_remote_config' | 'invalid_format';
  message: string;
  field: string;
  suggestions?: string[];
}

export interface NetworkValidationWarning {
  type: 'suboptimal_subnet' | 'missing_monitoring' | 'asymmetric_config';
  message: string;
}

export interface NetworkValidationRecommendation {
  type: 'ip_suggestion' | 'subnet_optimization' | 'bgp_best_practice';
  message: string;
  action: string;
}

export interface NetworkValidationResponse {
  valid: boolean;
  errors: NetworkValidationError[];
  warnings: NetworkValidationWarning[];
  recommendations: NetworkValidationRecommendation[];
}

// Inventory and Shipment Types
export type InventoryItemTypeUnion = typeof INVENTORY_ITEM_TYPES[number];
export type InventoryStatusType = typeof INVENTORY_STATUSES[number];
export type ShipmentStatusType = typeof SHIPMENT_STATUSES[number];
export type ShipmentSourceType = typeof SHIPMENT_SOURCE_TYPES[number];

// Bill of Materials (BoM) Generation Record
export const BomGenerationRecord = z.object({
  id: z.string(),
  siteId: z.string(),
  siteName: z.string(),
  selectedConnections: z.array(z.string()),
  sparePolicy: z.object({
    transceiversPerType: z.number(),
    cablesPerType: z.number(),
  }),
  status: z.enum(['generating', 'completed', 'failed']),
  files: z.array(z.object({
    format: z.enum(['xlsx', 'csv', 'pdf']),
    filename: z.string(),
    url: z.string(),
    size: z.number(),
  })),
  summary: z.object({
    totalItemTypes: z.number(),
    totalQuantityNeeded: z.number(),
    warehouseAvailable: z.number(),
    needsExternalPurchase: z.boolean(),
  }).optional(),
  shipmentGenerated: z.boolean().optional(),
  shipmentId: z.string().optional(),
  createdAt: z.string(),
  completedAt: z.string().optional(),
  generatedBy: z.string().optional(),
  error: z.string().optional(),
  notes: z.string().optional(),
});

// Bill of Materials History
export const BomHistory = z.object({
  generations: z.array(BomGenerationRecord),
  totalCount: z.number(),
});

// Site Inventory Ledger (Computed View)
export const SiteInventoryLedger = z.object({
  site_id: z.string(),
  site_name: z.string(),
  last_updated: z.string(),
  inventory_summary: z.array(z.object({
    item_type: z.enum(INVENTORY_ITEM_TYPES),
    model: z.string(),
    total_quantity: z.number(),
    available_quantity: z.number(),
    in_use_quantity: z.number(),
    reserved_quantity: z.number(),
    damaged_quantity: z.number(),
    in_use_details: z.array(z.object({
      item_id: z.string(),
      serial_number: z.string().optional(),
      connection_interface: z.string(),
      connection_description: z.string(),
    })).optional(),
  })),
});

// Warehouse Inventory Ledger (Computed View)
export const WarehouseInventoryLedger = z.object({
  inventory_summary: z.array(z.object({
    model: z.string(),
    total_quantity: z.number(),
    available_quantity: z.number(),
    allocated_quantity: z.number(),
    minimum_quantity: z.number(),
    needs_reorder: z.boolean(),
    reorder_quantity: z.number(),
  })),
});

// Enhanced Connection Schema (with inventory assignment)
export const ConnectionWithInventory = Connection.extend({
  assigned_inventory: z.object({
    adapter_id: z.string().optional(), // References specific adapter item (for composite optics)
    transceiver_id: z.string().optional(), // References specific transceiver item
    cable_model: z.string().optional(), // References cable model (not specific item)
  }).optional(),
});

// ============================================================================
// Type exports for TypeScript
// ============================================================================

// Existing inventory types
export type InventoryItemType = z.infer<typeof InventoryItem>;
export type ShipmentType = z.infer<typeof Shipment>;
export type BomGenerationRecordType = z.infer<typeof BomGenerationRecord>;
export type BomHistoryType = z.infer<typeof BomHistory>;
export type SiteInventoryLedgerType = z.infer<typeof SiteInventoryLedger>;
export type WarehouseInventoryDataType = z.infer<typeof WarehouseInventoryData>;
export type WarehouseInventoryLedgerType = z.infer<typeof WarehouseInventoryLedger>;
export type ConnectionWithInventoryType = z.infer<typeof ConnectionWithInventory>;
export type SiteDeploymentWithInventoryType = z.infer<typeof SiteDeploymentWithInventory>;

