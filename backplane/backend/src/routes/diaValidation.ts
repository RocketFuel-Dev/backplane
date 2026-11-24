import express from 'express';
import type { CanonicalStore } from '../canonical/store';
import { asyncHandler } from '../middleware/errorHandlers';
import { validateDIAConfigValidation } from '../middleware/validation';
import { loadModel } from '../views/model';
import { requireSite } from './sites';

/** DIA settings check (the legacy app's, unchanged apart from reading the site from the database). */
export function createDiaValidationRoute(store: CanonicalStore): express.Router {
  const router = express.Router();
  router.post('/:id/dia-config/validate', validateDIAConfigValidation, asyncHandler(async (req: any, res: any) => {
  const { ipAddress, gateway, extraPrefixes, dnsServers } = req.body;
  requireSite(loadModel(store), req.params.id);

  const errors: Array<{ field: string; message: string }> = [];
  const warnings: Array<{ field: string; message: string }> = [];
  
  // Validate IP address and gateway
  if (ipAddress && gateway) {
    try {
      const [ip, cidr] = ipAddress.split('/');
      const cidrNum = parseInt(cidr);
      
      if (!ip || !cidr || isNaN(cidrNum) || cidrNum < 1 || cidrNum > 32) {
        errors.push({ field: 'ipAddress', message: 'Invalid IP address or CIDR notation' });
      } else {
        // Check if gateway is in the same subnet
        const ipParts = ip.split('.').map(Number);
        const gwParts = gateway.split('.').map(Number);
        
        if (ipParts.length !== 4 || gwParts.length !== 4 ||
            ipParts.some((p: number) => p < 0 || p > 255) || gwParts.some((p: number) => p < 0 || p > 255)) {
          errors.push({ field: 'ipAddress', message: 'Invalid IPv4 address format' });
          errors.push({ field: 'gateway', message: 'Invalid IPv4 gateway format' });
        } else {
          // Basic subnet check (simplified)
          const mask = 0xFFFFFFFF << (32 - cidrNum);
          const ipNum = (ipParts[0] << 24) | (ipParts[1] << 16) | (ipParts[2] << 8) | ipParts[3];
          const gwNum = (gwParts[0] << 24) | (gwParts[1] << 16) | (gwParts[2] << 8) | gwParts[3];
          
          if ((ipNum & mask) !== (gwNum & mask)) {
            errors.push({ field: 'gateway', message: 'Gateway must be in the same subnet as IP address' });
          }
        }
      }
    } catch (error) {
      errors.push({ field: 'ipAddress', message: 'Error validating IP address format' });
    }
  }
  
  // Validate extra prefixes
  if (extraPrefixes && Array.isArray(extraPrefixes)) {
    const usedVlans = new Set<number>();
    
    extraPrefixes.forEach((prefix: any, index: number) => {
      if (!prefix.prefix || !prefix.next_hop || typeof prefix.vlan !== 'number') {
        errors.push({ 
          field: `extraPrefixes[${index}]`, 
          message: 'Prefix, next_hop, and vlan are required' 
        });
      } else {
        // Check VLAN ID range
        if (prefix.vlan < 1 || prefix.vlan > 4094) {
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
        
        // Validate prefix format
        if (!prefix.prefix.includes('/')) {
          errors.push({ 
            field: `extraPrefixes[${index}].prefix`, 
            message: 'Prefix must include CIDR notation (e.g., 192.168.1.0/24)' 
          });
        }
      }
    });
  }
  
  // Validate DNS servers
  if (dnsServers && Array.isArray(dnsServers)) {
    dnsServers.forEach((dns: any, index: number) => {
      if (!dns.ip || !dns.hostname) {
        errors.push({ 
          field: `dnsServers[${index}]`, 
          message: 'DNS server must have both IP and hostname' 
        });
      } else {
        // Basic IP validation for DNS
        const ipParts = dns.ip.split('.').map(Number);
        if (ipParts.length !== 4 || ipParts.some((p: number) => p < 0 || p > 255)) {
          errors.push({ 
            field: `dnsServers[${index}].ip`, 
            message: 'Invalid DNS server IP address' 
          });
        }
      }
    });
  }
  
  // Circuit ID validation removed - accept any provider format
  
  const response = {
    success: true,
    data: {
      valid: errors.length === 0,
      errors,
      warnings,
    },
    message: errors.length === 0 ? 'Configuration is valid' : `Found ${errors.length} validation error(s)`,
  };
  
  res.json(response);
}));
  return router;
}
