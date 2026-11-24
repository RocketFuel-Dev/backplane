import { Request, Response, NextFunction } from 'express';
import { z, ZodSchema } from 'zod';
import { AppError } from './errorHandlers';
import { Connection } from '../../../shared/types';

/**
 * Request validation middleware
 * Validates content-type and basic request structure
 */
export const requestValidation = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  // Skip validation for GET requests and health check
  if (req.method === 'GET' || req.path === '/health' || req.path === '/') {
    return next();
  }
  
  // Validate content-type for POST/PUT requests
  if (['POST', 'PUT'].includes(req.method)) {
    const contentType = req.headers['content-type'];
    if (!contentType || !contentType.includes('application/json')) {
      throw new AppError('Content-Type must be application/json', 415);
    }
  }
  
  next();
};

/**
 * Schema validation middleware factory
 */
export const validateSchema = (schema: {
  body?: ZodSchema;
  params?: ZodSchema;
  query?: ZodSchema;
}) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      // Validate request body
      if (schema.body && req.body) {
        req.body = schema.body.parse(req.body);
      }
      
      // Validate request params
      if (schema.params) {
        req.params = schema.params.parse(req.params) as Request['params'];
      }
      
      // Validate query parameters
      if (schema.query) {
        req.query = schema.query.parse(req.query) as Request['query'];
      }
      
      next();
    } catch (error) {
      next(error);
    }
  };
};

// Define individual schemas separately to avoid circular references
const facilitySchema = z.object({
  provider: z.string().min(1, 'Provider is required'),
  facility_id: z.string().min(1, 'Facility ID is required'),
  address: z.string().min(1, 'Address is required'),
  cage_info: z.object({
    cage_number: z.string().min(1, 'Cage number is required'),
    cabinet_number: z.string().min(1, 'Cabinet number is required'),
    demarc_panel: z.string().min(1, 'Demarc panel is required'),
  }),
});

const powerManagementSchema = z.object({
  power_circuit: z.object({
    specification: z.string().min(1, 'Power specification is required'),
    type: z.enum(['single', 'redundant']),
  }),
  pdu: z.object({
    model_description: z.string().min(1, 'PDU model description is required'),
    outlet_type: z.string(), // Free form - allows C13, C19, C13 & C19, L6-20, L6-30, TBD, etc.
    rack_position: z.string().optional(),
  }),
});

const partnerRelationshipSchema = z.object({
  our_role: z.enum(['a_side', 'z_side']),
  partner_company: z.string().optional(), // Made optional
  partner_contact: z.object({
    name: z.string().optional(),
    title: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().email('Must be a valid email').optional().or(z.literal('')),
  }).optional(),
});

const patchMatrixConnectionSchema = z.object({
  patch_panel_port: z.string().min(1, 'Patch panel port is required'),
  switch_interface: z.string().min(1, 'Switch interface is required'),
  connector_type: z.string().min(1, 'Connector type is required'), // e.g., "QSFP-100G-LR4", "QSA+SFP-10G-LR"
  cable_type: z.string().min(1, 'Cable type is required'), // e.g., "LC/LC", "SC/PC"
  fiber_ref: z.string().min(1, 'Fiber reference is required'),
  connection_type: z.enum(['dia', 'wave', 'backbone', 'dzx', 'management_oob']),
  description: z.string().min(1, 'Description is required'),
  media_type: z.string().optional(), // e.g., "Single-Mode Fiber"
  fiber_count: z.number().positive().optional(),
  ip_config: z.object({
    ip_address: z.string(),
    gateway: z.string().optional(),
    remote_ip: z.string().optional(),
    circuit_name: z.string().optional(),
    provider: z.string().optional(),
    circuit_id: z.string().optional(),
    access_control: z.boolean().optional(),
    dns_servers: z.array(z.object({
      ip: z.string(),
      hostname: z.string(),
    })).optional(),
    extra_prefixes: z.array(z.object({
      prefix: z.string(),
      next_hop: z.string(),
      description: z.string(),
      vlan: z.number(),
    })).optional(),
  }).optional(),
  breakout_notes: z.string().optional(),
});

// Common validation schemas
export const commonSchemas = {
  // ID parameter validation
  idParam: z.object({
    id: z.string().min(1, 'ID is required'),
  }),
  
  // Pagination query validation
  paginationQuery: z.object({
    page: z.string().optional().transform(val => val ? parseInt(val, 10) : 1),
    pageSize: z.string().optional().transform(val => val ? parseInt(val, 10) : 50),
    sort: z.string().optional(),
    order: z.enum(['asc', 'desc']).optional().default('asc'),
  }),
  
  // Search query validation
  searchQuery: z.object({
    q: z.string().optional(),
    status: z.enum(['pending', 'active', 'maintenance', 'decommissioned']).optional(),
    location: z.string().optional(),
    provider: z.string().optional(),
    type: z.enum(['dia', 'wave', 'dzx', 'management_oob']).optional(),
    deviceModel: z.string().optional(),
  }),

  // Reference the pre-defined schemas
  facility: facilitySchema,
  powerManagement: powerManagementSchema,
  partnerRelationship: partnerRelationshipSchema,
  patchMatrixConnection: patchMatrixConnectionSchema,

  // Site creation/update validation
  siteBody: z.object({
    metadata: z.object({
      name: z.string().min(1, 'Name is required'),
      site_name: z.string().min(1, 'Site name is required'),
      location: z.string().min(1, 'Location is required'),
      rack_location: z.string().min(1, 'Rack location is required'),
      rack_dimensions: z.object({
        height: z.string(),
        depth: z.string(),
        width: z.string(),
      }),
      patch_panel: z.object({
        max_ports: z.number().positive(),
        rack_unit: z.union([z.string(), z.number()]),
        // Legacy port_range field
        port_range: z.string().optional(),
        // Port naming configuration
        port_naming: z.object({
          strategy: z.enum(['standard', 'range', 'prefix', 'custom', 'pair']),
          port_range: z.string().optional(),
          port_prefix: z.string().optional(),
          port_format: z.enum(['numeric', 'zero-padded', 'alphanumeric']).optional(),
          port_padding: z.number().optional(),
          custom_ports: z.array(z.string()).optional(),
          pair_range: z.string().optional(),
          pair_label_format: z.enum(['port_number', 'custom']).optional(),
          pair_custom_label: z.string().optional(),
        }).optional(),
        // Additional metadata
        panel_location: z.string().optional(),
        connector_type: z.string().optional(),
      }),
      deployed_date: z.string(),
      status: z.enum(['pending', 'active', 'maintenance', 'decommissioned']),
      template: z.string().min(1, 'Template is required'),
    }),
    device: z.object({
      hostname: z.string().min(1, 'Hostname is required'),
      serial: z.string(),
      model: z.string().optional(), // Can be unknown during initial site creation
      os_version: z.string(),
      eos_image_url: z.string().url().or(z.literal('')).optional(), // Can be unknown during initial site creation - accepts valid URL or empty string
      rack_unit: z.string(),
    }),
    facility: facilitySchema.optional(),
    power_management: powerManagementSchema.optional(),
    // IMPORTANT: patch_matrix is optional to allow PATCH operations that only update metadata
    // without affecting connection data. Backend merge logic preserves existing patch_matrix.
    patch_matrix: z.object({
      description: z.string(),
      connections: z.array(patchMatrixConnectionSchema),
    }).optional(),
    network: z.object({
      router_ip: z.string(), // Allow any string including "TBD" placeholders
      management: z.object({
        type: z.enum(['inband_single_ip', 'inband_vrf_loopback', 'oob_dedicated']),
        vrf_name: z.string().optional(),
        loopback_ip: z.string().optional(),
        oob_ip: z.string().optional(),
        oob_gateway: z.string().optional(),
        oob_interface: z.string().optional(),
      }),
    }).optional(),
    // IMPORTANT: fiber_connections is optional to allow PATCH operations that only update metadata.
    // Backend merge logic preserves existing fiber_connections.
    fiber_connections: z.array(z.string()).optional(),
  }),
  
  // Fiber creation/update validation
  fiberBody: z.object({
    metadata: z.object({
      name: z.string().min(1, 'Name is required'),
      type: z.enum(['dia', 'wave', 'dzx', 'management_oob']),
      provider: z.string().min(1, 'Provider is required'),
      bandwidth: z.string().min(1, 'Bandwidth is required'),
      status: z.enum(['pending', 'active', 'maintenance', 'decommissioned']),
      installed_date: z.string(),
    }),
    circuit: z.object({
      circuit_id: z.string().min(1, 'Circuit ID is required'),
      provider_reference: z.string().min(1, 'Provider reference is required'),
      diversity: z.string(),
      protection: z.string(),
    }),
    connection_relationship: partnerRelationshipSchema,
    endpoints: z.array(z.object({
      site_id: z.string().min(1, 'Site ID is required'),
      location: z.string().min(1, 'Location is required'),
      datacenter: z.string().min(1, 'Datacenter is required'),
      port: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val), // Made optional for patch matrix assignment
      cable_type: z.string().optional(),
      connector_type: z.string().optional(),
      interface: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val), // Made optional for patch matrix assignment
    })).min(1, 'At least one endpoint is required'),
    company_information: z.object({
      legal_name: z.string(),
      short_name: z.string(),
      contact: z.object({
        primary: z.object({
          name: z.string(),
          title: z.string(),
          phone: z.string(),
          email: z.string(),
        }),
        authorized_signatory: z.object({
          name: z.string(),
          title: z.string(),
          phone: z.string(),
          email: z.string(),
        }),
      }),
      business_address: z.string(),
    }).optional(),
  }),
};

/**
 * Validate ID parameter
 */
export const validateId = validateSchema({
  params: commonSchemas.idParam,
});

/**
 * Validate pagination query
 */
export const validatePagination = validateSchema({
  query: commonSchemas.paginationQuery,
});

/**
 * Validate search query
 */
export const validateSearch = validateSchema({
  query: commonSchemas.searchQuery.merge(commonSchemas.paginationQuery),
});

/**
 * Validate site creation/update
 */
export const validateSite = validateSchema({
  params: commonSchemas.idParam,
  body: commonSchemas.siteBody,
});

/**
 * Validate site creation
 */
export const validateSiteCreation = validateSchema({
  body: commonSchemas.siteBody,
});

/**
 * Fiber update schema (allows empty endpoints for deletion scenarios)
 */
const fiberUpdateBody = z.object({
  metadata: z.object({
    name: z.string().min(1, 'Name is required'),
    type: z.enum(['backbone', 'wave', 'dia', 'dzx', 'management_oob'], {
      error: issue => (issue.input === undefined ? 'Type is required' : 'Invalid fiber type'),
    }),
    provider: z.string().min(1, 'Provider is required'),
    bandwidth: z.string().min(1, 'Bandwidth is required'),
    status: z.enum(['pending', 'installed', 'active', 'decommissioned']),
    installed_date: z.string().optional(),
  }),
  circuit: z.object({
    circuit_id: z.string().min(1, 'Circuit ID is required'),
    provider_reference: z.string().min(1, 'Provider reference is required'),
    diversity: z.string(),
    protection: z.string(),
  }),
  connection_relationship: partnerRelationshipSchema,
  endpoints: z.array(z.object({
    site_id: z.string().min(1, 'Site ID is required'),
    location: z.string().min(1, 'Location is required'),
    datacenter: z.string().min(1, 'Datacenter is required'),
    port: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val),
    cable_type: z.string().optional(),
    connector_type: z.string().optional(),
    interface: z.string().optional().or(z.literal('')).transform(val => val === '' ? undefined : val),
  })).min(0), // Allow empty endpoints for updates
  company_information: z.object({
    legal_name: z.string(),
    short_name: z.string(),
    contact: z.object({
      primary: z.object({
        name: z.string(),
        title: z.string(),
        phone: z.string(),
        email: z.string(),
      }),
      authorized_signatory: z.object({
        name: z.string(),
        title: z.string(),
        phone: z.string(),
        email: z.string(),
      }),
    }),
    business_address: z.string(),
    // Letterhead / LOA settings - kept so an update does not strip them
    website: z.string().optional(),
    branding: z.object({
      logo_path: z.string().optional(),
      logo_height_mm: z.number().optional(),
      accent_color: z.string().optional(),
      tagline: z.string().optional(),
    }).optional(),
    loa_defaults: z.object({
      validity_days: z.number().optional(),
    }).optional(),
  }).optional(),
}).partial();

/**
 * Validate fiber creation/update
 */
export const validateFiber = validateSchema({
  params: commonSchemas.idParam,
  body: fiberUpdateBody,
});

/**
 * Validate fiber creation
 */
export const validateFiberCreation = validateSchema({
  body: commonSchemas.fiberBody,
});

/**
 * Validate bulk operations
 */
export const validateBulkOperation = validateSchema({
  body: z.object({
    ids: z.array(z.string()).min(1, 'At least one ID is required'),
    operation: z.enum(['delete', 'archive', 'activate']),
  }),
});

/**
 * LOA generation validation
 */
export const validateLOAGeneration = validateSchema({
  body: z.object({
    fiberId: z.string().min(1, 'Fiber ID is required'),
    specialInstructions: z.string().optional(),
  }),
});

/**
 * Partner relationship update validation
 */
export const validatePartnerUpdate = validateSchema({
  params: commonSchemas.idParam,
  body: partnerRelationshipSchema,
});

/**
 * Power management update validation
 */
export const validatePowerUpdate = validateSchema({
  params: commonSchemas.idParam,
  body: powerManagementSchema,
});

/**
 * Patch matrix update validation
 */
export const validatePatchMatrixUpdate = validateSchema({
  params: commonSchemas.idParam,
  body: z.object({
    // Reuse the domain contract rather than stripping fields before replacement.
    connections: z.array(Connection.extend({
      cable_type: z.string().default('LC/LC'),
    })),
  }),
});

/**
 * DIA configuration update validation
 */
export const validateDIAConfigUpdate = validateSchema({
  params: commonSchemas.idParam,
  body: z.object({
    connectionId: z.string().min(1, 'Connection ID is required'),
    ipConfig: z.object({
      ip_address: z.string().min(1, 'IP address is required'),
      gateway: z.string().min(1, 'Gateway is required'),
      provider: z.string().min(1, 'Provider is required'),
      circuit_id: z.string().min(1, 'Circuit ID is required'),
      access_control: z.boolean().default(true),
      dns_servers: z.array(z.object({
        ip: z.string().min(1, 'DNS server IP is required'),
        hostname: z.string().min(1, 'DNS server hostname is required'),
      })).optional().default([]),
      extra_prefixes: z.array(z.object({
        prefix: z.string().min(1, 'Prefix is required'),
        next_hop: z.string().min(1, 'Next hop is required'),
        description: z.string().min(1, 'Description is required'),
        vlan: z.number().int().min(1).max(4094, 'VLAN ID must be between 1 and 4094'),
      })).optional().default([]),
    }),
  }),
});

/**
 * DIA configuration validation request validation
 */
export const validateDIAConfigValidation = validateSchema({
  params: commonSchemas.idParam,
  body: z.object({
    ipAddress: z.string().optional(),
    gateway: z.string().optional(),
    provider: z.string().optional(),
    circuitId: z.string().optional(),
    accessControl: z.boolean().optional(),
    dnsServers: z.array(z.object({
      ip: z.string(),
      hostname: z.string(),
    })).optional(),
    extraPrefixes: z.array(z.object({
      prefix: z.string(),
      next_hop: z.string(),
      description: z.string().optional(),
      vlan: z.number().int(),
    })).optional(),
  }),
});
