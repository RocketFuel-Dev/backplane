/**
 * API functions for DIA Configuration Management
 */

import { ApiResponse } from '../../../shared/types'
import { DIAConfigFormData, DIAConnection } from '@/components/forms/DIAConfigurationSection'

export interface DIAConfigResponse {
  siteId: string
  siteName: string
  diaConnections: DIAConnection[]
  hasDiaConnections: boolean
}

export interface DIAValidationResponse {
  valid: boolean
  errors: Array<{ field: string; message: string }>
  warnings: Array<{ field: string; message: string }>
}

export interface DIASuggestionsResponse {
  provider: string
  suggestions: {
    dnsServers: Array<{ ip: string; hostname: string }>
    circuitIdFormat: string
    accessControl: boolean
    commonSubnets: string[]
    availableVlans: number[]
    existingConfigurations: number
    commonProviders: string[]
  }
  statistics: {
    totalDiaConnections: number
    providersInUse: string[]
    usedVlanCount: number
  }
}

/**
 * Get DIA configuration for a site
 */
export async function getDIAConfig(siteId: string): Promise<DIAConfigResponse> {
  const response = await fetch(`/api/sites/${siteId}/dia-config`)
  
  if (!response.ok) {
    throw new Error(`Failed to get DIA configuration: ${response.statusText}`)
  }
  
  const data: ApiResponse<DIAConfigResponse> = await response.json()
  
  if (!data.success || data.data == null) {
    throw new Error(data.message || 'Failed to get DIA configuration')
  }
  
  return data.data
}

/**
 * Update DIA configuration for a site connection
 */
export async function updateDIAConfig(
  siteId: string, 
  connectionId: string, 
  ipConfig: Omit<DIAConfigFormData, 'connectionId'>
): Promise<DIAConfigFormData> {
  const response = await fetch(`/api/sites/${siteId}/dia-config`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      connectionId,
      ipConfig,
    }),
  })
  
  if (!response.ok) {
    throw new Error(`Failed to update DIA configuration: ${response.statusText}`)
  }
  
  const data: ApiResponse<{ connectionId: string; ipConfig: any }> = await response.json()
  
  if (!data.success || data.data == null) {
    throw new Error(data.message || 'Failed to update DIA configuration')
  }
  
  return {
    connectionId: data.data.connectionId,
    ...data.data.ipConfig,
  }
}

/**
 * Validate DIA configuration
 */
export async function validateDIAConfig(
  siteId: string,
  config: Partial<DIAConfigFormData>
): Promise<DIAValidationResponse> {
  const response = await fetch(`/api/sites/${siteId}/dia-config/validate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ipAddress: config.ip_address,
      gateway: config.gateway,
      provider: config.provider,
      circuitId: config.circuit_id,
      accessControl: config.access_control,
      dnsServers: config.dns_servers,
      extraPrefixes: config.extra_prefixes,
    }),
  })
  
  if (!response.ok) {
    throw new Error(`Failed to validate DIA configuration: ${response.statusText}`)
  }
  
  const data: ApiResponse<DIAValidationResponse> = await response.json()
  
  if (!data.success || data.data == null) {
    throw new Error(data.message || 'Failed to validate DIA configuration')
  }
  
  return data.data
}

/**
 * Get DIA configuration suggestions
 */
export async function getDIASuggestions(
  siteId: string,
  provider?: string
): Promise<DIASuggestionsResponse> {
  const queryParams = new URLSearchParams()
  if (provider) {
    queryParams.append('provider', provider)
  }
  
  const url = `/api/sites/${siteId}/dia-config/suggestions${queryParams.toString() ? '?' + queryParams.toString() : ''}`
  
  const response = await fetch(url)
  
  if (!response.ok) {
    throw new Error(`Failed to get DIA suggestions: ${response.statusText}`)
  }
  
  const data: ApiResponse<DIASuggestionsResponse> = await response.json()
  
  if (!data.success || data.data == null) {
    throw new Error(data.message || 'Failed to get DIA suggestions')
  }
  
  return data.data
}
