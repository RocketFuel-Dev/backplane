/**
 * IP Address and Network Validation Utilities
 * Provides comprehensive validation for DIA IP configurations
 */

export interface IPValidationResult {
  valid: boolean;
  errors: Array<{ field: string; message: string }>;
  warnings: Array<{ field: string; message: string }>;
}

export interface ExtraPrefix {
  prefix: string;
  next_hop: string;
  description: string;
  vlan: number;
}

export interface DNSServer {
  ip: string;
  hostname: string;
}

/**
 * Validate IPv4 address format
 */
export function isValidIPv4(ip: string): boolean {
  const ipRegex = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  const match = ip.match(ipRegex);
  
  if (!match) return false;
  
  const octets = match.slice(1, 5).map(Number);
  return octets.every(octet => octet >= 0 && octet <= 255);
}

/**
 * Validate CIDR notation
 */
export function isValidCIDR(cidr: string): boolean {
  const [ip, prefix, extra] = cidr.split('/');
  
  if (!ip || !prefix || extra !== undefined || !/^\d{1,2}$/.test(prefix)) return false;
  
  const prefixNum = parseInt(prefix, 10);
  if (isNaN(prefixNum) || prefixNum < 1 || prefixNum > 32) return false;
  
  return isValidIPv4(ip);
}

/**
 * Check if gateway is in the same subnet as IP address
 */
export function isGatewayInSubnet(ipWithCidr: string, gateway: string): boolean {
  try {
    const [ip, cidr] = ipWithCidr.split('/');
    if (!ip || !cidr || !isValidCIDR(ipWithCidr) || !isValidIPv4(gateway)) {
      return false;
    }
    const cidrNum = Number(cidr);
    
    const ipParts = ip.split('.').map(Number);
    const gwParts = gateway.split('.').map(Number);
    
    const mask = 0xFFFFFFFF << (32 - cidrNum);
    const ipNum = ipParts.reduce((value, octet) => (value << 8) | octet, 0);
    const gwNum = gwParts.reduce((value, octet) => (value << 8) | octet, 0);
    
    return (ipNum & mask) === (gwNum & mask);
  } catch (error) {
    return false;
  }
}

/**
 * Validate VLAN ID range and uniqueness
 */
export function validateVlanIds(extraPrefixes: ExtraPrefix[]): Array<{ field: string; message: string }> {
  const errors: Array<{ field: string; message: string }> = [];
  const usedVlans = new Set<number>();
  
  extraPrefixes.forEach((prefix, index) => {
    if (typeof prefix.vlan !== 'number' || prefix.vlan < 1 || prefix.vlan > 4094) {
      errors.push({
        field: `extraPrefixes[${index}].vlan`,
        message: 'VLAN ID must be between 1 and 4094'
      });
    } else if (usedVlans.has(prefix.vlan)) {
      errors.push({
        field: `extraPrefixes[${index}].vlan`,
        message: 'VLAN ID must be unique within the site'
      });
    } else {
      usedVlans.add(prefix.vlan);
    }
  });
  
  return errors;
}

// Circuit ID validation removed - providers use varied formats
// No validation needed, accept any string format

/**
 * Comprehensive DIA configuration validation
 */
export function validateDIAConfiguration(config: {
  ipAddress?: string;
  gateway?: string;
  provider?: string;
  circuitId?: string;
  dnsServers?: DNSServer[];
  extraPrefixes?: ExtraPrefix[];
}): IPValidationResult {
  const errors: Array<{ field: string; message: string }> = [];
  const warnings: Array<{ field: string; message: string }> = [];
  
  // Validate IP address and gateway
  if (config.ipAddress && config.gateway) {
    if (!isValidCIDR(config.ipAddress)) {
      errors.push({ field: 'ipAddress', message: 'Invalid IP address or CIDR notation' });
    } else if (!isValidIPv4(config.gateway)) {
      errors.push({ field: 'gateway', message: 'Invalid IPv4 gateway format' });
    } else if (!isGatewayInSubnet(config.ipAddress, config.gateway)) {
      errors.push({ field: 'gateway', message: 'Gateway must be in the same subnet as IP address' });
    }
  }
  
  // Validate DNS servers
  if (config.dnsServers) {
    config.dnsServers.forEach((dns, index) => {
      if (!dns.ip || !dns.hostname) {
        errors.push({
          field: `dnsServers[${index}]`,
          message: 'DNS server must have both IP and hostname'
        });
      } else if (!isValidIPv4(dns.ip)) {
        errors.push({
          field: `dnsServers[${index}].ip`,
          message: 'Invalid DNS server IP address'
        });
      }
    });
  }
  
  // Validate extra prefixes
  if (config.extraPrefixes) {
    // Validate VLAN IDs
    const vlanErrors = validateVlanIds(config.extraPrefixes);
    errors.push(...vlanErrors);
    
    // Validate prefix formats
    config.extraPrefixes.forEach((prefix, index) => {
      if (!prefix.prefix || !prefix.next_hop) {
        errors.push({
          field: `extraPrefixes[${index}]`,
          message: 'Prefix and next_hop are required'
        });
      } else {
        if (!isValidCIDR(prefix.prefix)) {
          errors.push({
            field: `extraPrefixes[${index}].prefix`,
            message: 'Invalid prefix format (must include CIDR notation)'
          });
        }
        
        if (!isValidIPv4(prefix.next_hop)) {
          errors.push({
            field: `extraPrefixes[${index}].next_hop`,
            message: 'Invalid next hop IP address'
          });
        }
      }
    });
  }
  
  // Circuit ID validation removed - accept any provider format
  
  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

// DNS server suggestions moved to shared/constants.ts
// Provider-specific DNS servers removed - use DEFAULT_DNS_SERVERS from constants
