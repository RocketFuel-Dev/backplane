import { useQuery, useMutation, useQueryClient, UseQueryResult, UseMutationResult } from '@tanstack/react-query'
import { apiClient } from './client'
import {
  SiteListItem,
  SiteDeploymentType,
  SiteDeploymentWithInventoryType,
  FiberListItem,
  FiberDeploymentType,
  PaginatedResponse,
  ConnectionSummary,
  CompanyInformationType,
  NetworkManagementType,
  UserAccountType,
  SNMPConfigType,
  SNMPv3UserType,
  SyslogHostType,
  InventoryItemType,
} from '../../../shared/types'
import { updateDIAConfig, validateDIAConfig } from './diaConfig'
import type { DIAConfigFormData } from '@/components/forms/DIAConfigurationSection'

// Query Keys
export const queryKeys = {
  sites: {
    all: ['sites'] as const,
    list: (params: any) => ['sites', 'list', params] as const,
    detail: (id: string) => ['sites', 'detail', id] as const,
    connections: (id: string) => ['sites', 'connections', id] as const,
    fibers: (id: string) => ['sites', 'fibers', id] as const,
    diaConfig: (id: string) => ['sites', 'dia-config', id] as const,
    inventory: (id: string) => ['sites', 'inventory', id] as const,
  },
  fibers: {
    all: ['fibers'] as const,
    list: (params: any) => ['fibers', 'list', params] as const,
    detail: (id: string) => ['fibers', 'detail', id] as const,
    sites: (id: string) => ['fibers', 'sites', id] as const,
    providers: ['fibers', 'providers'] as const,
    types: ['fibers', 'types'] as const,
    partner: (id: string) => ['fibers', 'partner', id] as const,
  },
  connections: {
    all: ['connections'] as const,
    types: ['connections', 'types'] as const,
    statuses: ['connections', 'statuses'] as const,
  },
  system: {
    status: ['system', 'status'] as const,
    config: ['system', 'config'] as const,
    templates: ['system', 'templates'] as const,
    validation: ['system', 'validation'] as const,
  },
  monitoring: {
    snmp: {
      config: ['monitoring', 'snmp', 'config'] as const,
      users: ['monitoring', 'snmp', 'users'] as const,
      whitelist: ['monitoring', 'snmp', 'whitelist'] as const,
    },
    syslog: {
      config: ['monitoring', 'syslog', 'config'] as const,
      hosts: ['monitoring', 'syslog', 'hosts'] as const,
    },
  },
  warehouse: {
    inventory: () => ['warehouse', 'inventory'] as const,
  },
}

// Sites Hooks
export const useSites = (params: any = {}) => {
  return useQuery({
    queryKey: queryKeys.sites.list(params),
    queryFn: async () => {
      const response = await apiClient.getWithParams<PaginatedResponse<SiteListItem>>('/sites', params)
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch sites')
      }
      return response.data!
    },
  })
}

export const useSite = (id: string) => {
  return useQuery({
    queryKey: queryKeys.sites.detail(id),
    queryFn: async () => {
      const response = await apiClient.get<SiteDeploymentWithInventoryType>(`/sites/${id}`)
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch site')
      }
      return response.data!
    },
    enabled: !!id,
  })
}

export const useSiteConnections = (id: string) => {
  return useQuery({
    queryKey: queryKeys.sites.connections(id),
    queryFn: async () => {
      const response = await apiClient.get<ConnectionSummary[]>(`/sites/${id}/connections`)
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch site connections')
      }
      return response.data!
    },
    enabled: !!id,
  })
}

export const useSiteFibers = (id: string) => {
  return useQuery({
    queryKey: queryKeys.sites.fibers(id),
    queryFn: async () => {
      const response = await apiClient.get<FiberDeploymentType[]>(`/sites/${id}/fibers`)
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch site fibers')
      }
      return response.data!
    },
    enabled: !!id,
  })
}

// Fibers Hooks
export const useFibers = (params: any = {}) => {
  return useQuery({
    queryKey: queryKeys.fibers.list(params),
    queryFn: async () => {
      const response = await apiClient.getWithParams<PaginatedResponse<FiberListItem>>('/fibers', params)
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch fibers')
      }
      return response.data!
    },
  })
}

export const useFiber = (id: string) => {
  return useQuery({
    queryKey: queryKeys.fibers.detail(id),
    queryFn: async () => {
      const response = await apiClient.get<FiberDeploymentType>(`/fibers/${id}`)
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch fiber')
      }
      return response.data!
    },
    enabled: !!id,
  })
}

export const useFiberProviders = () => {
  return useQuery({
    queryKey: queryKeys.fibers.providers,
    queryFn: async () => {
      const response = await apiClient.get<string[]>('/fibers/providers')
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch providers')
      }
      return response.data!
    },
  })
}

// Connections Hooks
export const useConnectionStatuses = () => {
  return useQuery({
    queryKey: queryKeys.connections.statuses,
    queryFn: async () => {
      const response = await apiClient.get<string[]>('/connections/statuses')
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch connection statuses')
      }
      return response.data!
    },
  })
}

export const useUpdateConnectionStatus = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({ 
      siteId, 
      interfaceName, 
      status,
      deviceId,
    }: { 
      siteId: string
      interfaceName: string
      status: string
      /** The device the interface is on, when the site has several. */
      deviceId?: string
    }) => {
      const response = await apiClient.patch(
        `/connections/${siteId}/${encodeURIComponent(interfaceName)}/status`,
        { status, deviceId }
      )
      if (!response.success) {
        throw new Error(response.error || 'Failed to update connection status')
      }
      return response.data!
    },
    onSuccess: (_data, variables) => {
      // Invalidate site detail to refresh patch matrix
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.detail(variables.siteId)
      })
      // Invalidate connections list
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.connections.all
      })
      // Invalidate site inventory to refresh after status change (may unassign inventory)
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.inventory(variables.siteId)
      })
    },
  })
}

// System Hooks
export const useSystemStatus = () => {
  return useQuery({
    queryKey: queryKeys.system.status,
    queryFn: async () => {
      const response = await apiClient.get<{
        status: string;
        version: string;
        // dataService.getSystemStats uses nested counts, unlike shared SystemStats.
        statistics: {
          sites: { total: number; byStatus: Record<string, number> };
          fibers: { total: number; byType: Record<string, number>; byProvider: Record<string, number> };
          lastUpdated: string;
          version: string;
        };
      }>('/system/status')
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch system status')
      }
      return response.data!
    },
    refetchInterval: 30000, // Refetch every 30 seconds
  })
}

// Mutation Hooks
export const useCreateSite = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async (siteData: Partial<SiteDeploymentType>) => {
      const response = await apiClient.post<SiteDeploymentType>('/sites', siteData)
      if (!response.success) {
        throw new Error(response.error || 'Failed to create site')
      }
      return response.data!
    },
    onSuccess: () => {
      // Invalidate sites queries
      queryClient.invalidateQueries({ queryKey: queryKeys.sites.all })
    },
  })
}

export const useUpdateSite = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({ id, siteData }: { id: string, siteData: Partial<SiteDeploymentWithInventoryType> }) => {
      // Use PATCH for partial updates with proper deep merge
      const response = await apiClient.patch<SiteDeploymentWithInventoryType>(`/sites/${id}`, siteData)
      if (!response.success) {
        throw new Error(response.error || 'Failed to update site')
      }
      return response.data!
    },
    onSuccess: (data, variables) => {
      // Update the specific site query immediately
      queryClient.setQueryData(queryKeys.sites.detail(variables.id), data)
      // Also invalidate to trigger refetch (ensures fresh data)
      queryClient.invalidateQueries({ queryKey: queryKeys.sites.detail(variables.id) })
      // Invalidate sites list
      queryClient.invalidateQueries({ queryKey: queryKeys.sites.all })
    },
  })
}

/** A site's devices (the Devices tab). Each action refreshes the site, its inventory and the warehouse. */
function useSiteDeviceMutation<V extends { siteId: string }>(send: (variables: V) => Promise<{ success: boolean; error?: string; data?: unknown }>, failure: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (variables: V) => {
      const response = await send(variables)
      if (!response.success) throw new Error(response.error || failure)
      return response.data
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.sites.detail(variables.siteId) })
      queryClient.invalidateQueries({ queryKey: queryKeys.sites.inventory(variables.siteId) })
      queryClient.invalidateQueries({ queryKey: queryKeys.sites.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.inventory() })
    },
  })
}

export const useAddDevice = () => useSiteDeviceMutation(({ siteId, device }: { siteId: string; device: Record<string, unknown> }) =>
  apiClient.post(`/sites/${siteId}/devices`, device), 'Failed to add the device')
export const useUpdateDevice = () => useSiteDeviceMutation(({ siteId, deviceId, device }: { siteId: string; deviceId: string; device: Record<string, unknown> }) =>
  apiClient.put(`/sites/${siteId}/devices/${deviceId}`, device), 'Failed to save the device')
export const useInstallDevice = () => useSiteDeviceMutation(({ siteId, deviceId }: { siteId: string; deviceId: string }) =>
  apiClient.post(`/sites/${siteId}/devices/${deviceId}/install`), 'Failed to install the device')
export const useRemoveDevice = () => useSiteDeviceMutation(({ siteId, deviceId }: { siteId: string; deviceId: string }) =>
  apiClient.delete(`/sites/${siteId}/devices/${deviceId}`), 'Failed to remove the device')

export const useCreateFiber = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async (fiberData: Partial<FiberDeploymentType>) => {
      const response = await apiClient.post<FiberDeploymentType>('/fibers', fiberData)
      if (!response.success) {
        throw new Error(response.error || 'Failed to create fiber')
      }
      return response.data!
    },
    onSuccess: () => {
      // Invalidate fibers queries
      queryClient.invalidateQueries({ queryKey: queryKeys.fibers.all })
      // Also invalidate sites queries since fiber connections might have changed
      queryClient.invalidateQueries({ queryKey: queryKeys.sites.all })
    },
  })
}

export const useUpdateFiber = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({ id, fiberData }: { id: string, fiberData: Partial<FiberDeploymentType> }) => {
      const response = await apiClient.put<FiberDeploymentType>(`/fibers/${id}`, fiberData)
      if (!response.success) {
        throw new Error(response.error || 'Failed to update fiber')
      }
      return response.data!
    },
    onSuccess: (data, variables) => {
      // Update the specific fiber query
      queryClient.setQueryData(queryKeys.fibers.detail(variables.id), data)
      // Invalidate fibers list
      queryClient.invalidateQueries({ queryKey: queryKeys.fibers.all })
      // Also invalidate sites queries
      queryClient.invalidateQueries({ queryKey: queryKeys.sites.all })
    },
  })
}

// Power Management Hooks
export const useSiteInventory = (siteId: string) => {
  return useQuery({
    queryKey: queryKeys.sites.inventory(siteId),
    queryFn: async () => {
      const response = await apiClient.get<Record<string, InventoryItemType>>(`/sites/${siteId}/inventory`)
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch site inventory')
      }
      // Convert the object of items to an array for easier consumption
      return Object.values(response.data!)
    },
    enabled: !!siteId,
  })
}

// DIA Configuration Hooks
export const useUpdateDIAConfig = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({ 
      siteId, 
      connectionId, 
      config 
    }: { 
      siteId: string
      connectionId: string
      config: Omit<DIAConfigFormData, 'connectionId'>
    }) => {
      return await updateDIAConfig(siteId, connectionId, config)
    },
    onSuccess: (_data, variables) => {
      // Invalidate DIA config for this site
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.diaConfig(variables.siteId)
      })
      // Also invalidate the site detail to refresh patch matrix
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.detail(variables.siteId)
      })
    },
  })
}

export const useValidateDIAConfig = () => {
  return useMutation({
    mutationFn: async ({ 
      siteId, 
      config 
    }: { 
      siteId: string
      config: Partial<DIAConfigFormData>
    }) => {
      return await validateDIAConfig(siteId, config)
    },
  })
}

// =================================================================================
// Settings API Hooks
// =================================================================================

// Company Information
export const useCompanyInformation = (): UseQueryResult<CompanyInformationType, Error> => {
  return useQuery({
    queryKey: ['companyInformation'],
    queryFn: () => apiClient.get<CompanyInformationType>('/settings/company-information').then(res => res.data!),
  });
};

export const useUpdateCompanyInformation = (): UseMutationResult<CompanyInformationType, Error, CompanyInformationType> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CompanyInformationType) => apiClient.put<CompanyInformationType>('/settings/company-information', data).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['companyInformation'] });
    },
  });
};

// Network Management
export const useNetworkManagement = (): UseQueryResult<NetworkManagementType, Error> => {
  return useQuery({
    queryKey: ['networkManagement'],
    queryFn: () => apiClient.get<NetworkManagementType>('/settings/network-management').then(res => res.data!),
  });
};

type IncludedSections = { allowlist: boolean; snmp: boolean; syslog: boolean };

/** Which settings sections generated configs include. */
export const useIncludedSections = (): UseQueryResult<IncludedSections, Error> => {
  return useQuery({
    queryKey: ['networkManagement'],
    queryFn: () => apiClient.get<NetworkManagementType>('/settings/network-management').then(res => res.data!),
    select: data => data.included ?? { allowlist: false, snmp: false, syslog: false },
  });
};

export const useSetIncludedSection = (): UseMutationResult<IncludedSections, Error, Partial<IncludedSections>> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<IncludedSections>) => apiClient.put<IncludedSections>('/settings/network-management/included', data).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['networkManagement'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.config });
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.syslog.config });
    },
  });
};

export const useAddWhitelistedIp = (): UseMutationResult<{ ip: string; description: string }, Error, { ip: string; description: string }> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { ip: string; description: string }) => apiClient.post<{ ip: string; description: string }>('/settings/network-management/whitelist', data).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['networkManagement'] });
    },
  });
};

export const useDeleteWhitelistedIp = (): UseMutationResult<void, Error, number> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (index: number) => apiClient.delete<void>(`/settings/network-management/whitelist/${index}`).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['networkManagement'] });
    },
  });
};


// =================================================================================
// Users API Hooks
// =================================================================================

export const useUsers = (): UseQueryResult<UserAccountType[], Error> => {
  return useQuery({
    queryKey: ['users'],
    queryFn: () => apiClient.get<UserAccountType[]>('/users').then(res => res.data!),
  });
};

export const useCreateUser = (): UseMutationResult<UserAccountType, Error, Partial<UserAccountType>> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<UserAccountType>) => apiClient.post<UserAccountType>('/users', data).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });
};

export const useUpdateUser = (): UseMutationResult<UserAccountType, Error, { index: number; data: Partial<UserAccountType> }> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ index, data }) => apiClient.put<UserAccountType>(`/users/${index}`, data).then(res => res.data!),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['user', variables.index] });
    },
  });
};

export const useDeleteUser = (): UseMutationResult<void, Error, number> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (index: number) => apiClient.delete<void>(`/users/${index}`).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });
};

export const useUpdateUserPassword = (): UseMutationResult<void, Error, { index: number; password: string; confirm_password?: string }> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ index, password, confirm_password }) => 
      apiClient.put<void>(`/users/${index}/password`, { password, confirm_password }).then(res => res.data!),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: ['user', variables.index] });
    },
  });
};


// =================================================================================
// SNMP Configuration Hooks
// =================================================================================

export const useSNMPConfig = (): UseQueryResult<SNMPConfigType, Error> => {
  return useQuery({
    queryKey: queryKeys.monitoring.snmp.config,
    queryFn: () => apiClient.get<SNMPConfigType>('/monitoring/snmp').then(res => res.data!),
  });
};

// SNMP Users Hooks
export const useSNMPUsers = (): UseQueryResult<SNMPv3UserType[], Error> => {
  return useQuery({
    queryKey: queryKeys.monitoring.snmp.users,
    queryFn: () => apiClient.get<SNMPv3UserType[]>('/monitoring/snmp/users').then(res => res.data!),
  });
};

export const useCreateSNMPUser = (): UseMutationResult<SNMPv3UserType[], Error, SNMPv3UserType> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: SNMPv3UserType) => apiClient.post<SNMPv3UserType[]>('/monitoring/snmp/users', data).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.users });
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.config });
    },
  });
};

export const useUpdateSNMPUser = (): UseMutationResult<SNMPv3UserType[], Error, { index: number; data: SNMPv3UserType }> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ index, data }) => apiClient.put<SNMPv3UserType[]>(`/monitoring/snmp/users/${index}`, data).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.users });
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.config });
    },
  });
};

export const useDeleteSNMPUser = (): UseMutationResult<SNMPv3UserType[], Error, number> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (index: number) => apiClient.delete<SNMPv3UserType[]>(`/monitoring/snmp/users/${index}`).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.users });
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.config });
    },
  });
};

// SNMP Whitelist Hooks
export const useAddSNMPWhitelistIP = (): UseMutationResult<{ ip: string; description: string }[], Error, { ip: string; description: string }> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { ip: string; description: string }) => 
      apiClient.post<{ ip: string; description: string }[]>('/monitoring/snmp/whitelist', data).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.config });
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.whitelist });
    },
  });
};

export const useDeleteSNMPWhitelistIP = (): UseMutationResult<{ ip: string; description: string }[], Error, number> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (index: number) => apiClient.delete<{ ip: string; description: string }[]>(`/monitoring/snmp/whitelist/${index}`).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.config });
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.snmp.whitelist });
    },
  });
};


// =================================================================================
// Syslog Configuration Hooks
// =================================================================================

// Syslog Hosts Hooks
export const useSyslogHosts = (): UseQueryResult<SyslogHostType[], Error> => {
  return useQuery({
    queryKey: queryKeys.monitoring.syslog.hosts,
    queryFn: () => apiClient.get<SyslogHostType[]>('/monitoring/syslog/hosts').then(res => res.data!),
  });
};

export const useCreateSyslogHost = (): UseMutationResult<SyslogHostType[], Error, SyslogHostType> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: SyslogHostType) => apiClient.post<SyslogHostType[]>('/monitoring/syslog/hosts', data).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.syslog.hosts });
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.syslog.config });
    },
  });
};

export const useUpdateSyslogHost = (): UseMutationResult<SyslogHostType[], Error, { index: number; data: SyslogHostType }> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ index, data }) => apiClient.put<SyslogHostType[]>(`/monitoring/syslog/hosts/${index}`, data).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.syslog.hosts });
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.syslog.config });
    },
  });
};

export const useDeleteSyslogHost = (): UseMutationResult<SyslogHostType[], Error, number> => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (index: number) => apiClient.delete<SyslogHostType[]>(`/monitoring/syslog/hosts/${index}`).then(res => res.data!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.syslog.hosts });
      queryClient.invalidateQueries({ queryKey: queryKeys.monitoring.syslog.config });
    },
  });
};

// Warehouse inventory hook
export const useWarehouseInventory = () => {
  return useQuery({
    queryKey: queryKeys.warehouse.inventory(),
    queryFn: async () => {
      const response = await apiClient.get<Record<string, InventoryItemType>>(`/warehouse/inventory`)
      if (!response.success) {
        throw new Error(response.error || 'Failed to fetch warehouse inventory')
      }
      // Convert object to array of inventory items
      return Object.values(response.data!)
    },
  })
}

// =================================================================================
// Port Assignment Mutation Hooks (Patch Matrix Operations)
// =================================================================================

export const useAssignPort = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({
      siteId,
      fiberId,
      patchPanelPort,
      switchInterface,
      connectorType,
      cableType,
      description,
      deviceId,
    }: {
      siteId: string
      fiberId: string
      patchPanelPort: string
      switchInterface: string
      connectorType: string
      cableType: string
      description?: string
      /** The device the interface is on; the site's switch if absent. */
      deviceId?: string
    }) => {
      const response = await apiClient.post(`/sites/${siteId}/ports/assign`, {
        fiberId,
        patchPanelPort,
        switchInterface,
        deviceId,
        connectorType,
        cableType,
        description,
      })
      if (!response.success) {
        throw new Error(response.error || 'Failed to assign port')
      }
      return response.data!
    },
    onSuccess: (_data, variables) => {
      // Invalidate site detail to refresh patch matrix
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.detail(variables.siteId)
      })
      // Invalidate site fibers to update available fibers list
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.fibers(variables.siteId)
      })
      // Invalidate fiber detail if it's in cache
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.fibers.detail(variables.fiberId)
      })
      // Invalidate connections list
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.connections.all
      })
    },
  })
}

export const useDisconnectPort = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({
      siteId,
      fiberId,
      removeReference = false,
    }: {
      siteId: string
      fiberId: string
      removeReference?: boolean
    }) => {
      const url = `/sites/${siteId}/ports/${fiberId}/assign${removeReference ? '?removeReference=true' : ''}`
      const response = await apiClient.delete(url)
      if (!response.success) {
        throw new Error(response.error || 'Failed to disconnect port')
      }
      return response.data!
    },
    onSuccess: (_data, variables) => {
      // Invalidate site detail to refresh patch matrix
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.detail(variables.siteId)
      })
      // Invalidate site fibers to update fibers list
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.fibers(variables.siteId)
      })
      // Invalidate fiber detail
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.fibers.detail(variables.fiberId)
      })
      // Invalidate all fiber lists
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.fibers.all
      })
      // Invalidate connections list
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.connections.all
      })
    },
  })
}

export const useUpdateConnection = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({
      siteId,
      switchInterface,
      patchPanelPort,
      newSwitchInterface,
      connectorType,
      cableType,
      description,
      mediaType,
      deviceId,
      newDeviceId,
      viaDeviceId,
      panelConnectorType,
      panelCableType,
    }: {
      siteId: string
      switchInterface: string
      /** The device the connection's interface is on, and the one it moves to (with newSwitchInterface). */
      deviceId?: string
      newDeviceId?: string
      /** The media converter to run through ('' for none); left out, it stays as it is. */
      viaDeviceId?: string
      /** Through a converter, the panel side's connector and cable. */
      panelConnectorType?: string
      panelCableType?: string
      patchPanelPort?: string
      newSwitchInterface?: string
      connectorType?: string
      cableType?: string
      description?: string
      mediaType?: string
    }) => {
      const response = await apiClient.put(`/sites/${siteId}/connections/${encodeURIComponent(switchInterface)}`, {
        deviceId,
        newDeviceId,
        viaDeviceId,
        panelConnectorType,
        panelCableType,
        patchPanelPort,
        newSwitchInterface,
        connectorType,
        cableType,
        description,
        mediaType,
      })
      if (!response.success) {
        throw new Error(response.error || 'Failed to update connection')
      }
      return response.data!
    },
    onSuccess: (_data, variables) => {
      // Invalidate site detail to refresh patch matrix
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.detail(variables.siteId)
      })
      // Invalidate site fibers
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.fibers(variables.siteId)
      })
      // Invalidate connections list
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.connections.all
      })
    },
  })
}

// =================================================================================
// Inventory Management Mutation Hooks
// =================================================================================

export const useAssignInventory = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({
      siteId,
      connectionInterface,
      adapterItemId,
      transceiverItemId,
      cableItemId,
      deviceId,
      patchId,
    }: {
      siteId: string
      connectionInterface: string
      /** A composite connector's adapter ("QSA" of "QSA+SFP-10G-LR"), assigned with its transceiver. */
      adapterItemId?: string
      transceiverItemId?: string
      deviceId?: string
      /** Through a converter, the segment the items are for. */
      patchId?: string
      /** The cable stock chosen, as the site's inventory lists it ("stock:<id>"). */
      cableItemId?: string
    }) => {
      const response = await apiClient.post(`/sites/${siteId}/inventory/assign`, {
        connectionInterface,
        adapterItemId,
        transceiverItemId,
        cableItemId,
        deviceId,
        patchId,
      })
      if (!response.success) {
        throw new Error(response.error || 'Failed to assign inventory')
      }
      return response.data!
    },
    onSuccess: (_data, variables) => {
      // Invalidate site detail to refresh connections with inventory
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.detail(variables.siteId)
      })
      // Invalidate site inventory
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.inventory(variables.siteId)
      })
      // Invalidate warehouse inventory (quantities may have changed)
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.warehouse.inventory()
      })
    },
  })
}

export const useUnassignInventory = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({
      siteId,
      itemId,
    }: {
      siteId: string
      itemId: string
    }) => {
      const response = await apiClient.delete(`/sites/${siteId}/inventory/${itemId}/unassign`)
      if (!response.success) {
        throw new Error(response.error || 'Failed to unassign inventory')
      }
      return response.data!
    },
    onSuccess: (_data, variables) => {
      // Invalidate site detail
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.detail(variables.siteId)
      })
      // Invalidate site inventory
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.sites.inventory(variables.siteId)
      })
      // Invalidate warehouse inventory
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.warehouse.inventory()
      })
    },
  })
}

/** Moves an item (or a quantity of cables) to the warehouse or another site. */
export const useMoveInventory = () => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ siteId, itemId, to, quantity }: { siteId?: string; itemId: string; to: string; quantity?: number }) => {
      const endpoint = siteId ? `/sites/${siteId}/inventory/${encodeURIComponent(itemId)}/move` : `/warehouse/inventory/${encodeURIComponent(itemId)}/move`
      const response = await apiClient.post(endpoint, { to, quantity })
      if (!response.success) throw new Error(response.error || 'Failed to move inventory')
      return response.data
    },
    onSuccess: () => {
      // The item leaves one place and arrives at another.
      queryClient.invalidateQueries({ queryKey: queryKeys.sites.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.inventory() })
    },
  })
}

export const useUpdateInventoryStatus = () => {
  const queryClient = useQueryClient()
  
  return useMutation({
    mutationFn: async ({
      siteId,
      itemId,
      status,
    }: {
      siteId?: string  // Optional - if not provided, updates warehouse inventory
      itemId: string
      status: string
    }) => {
      // Use warehouse endpoint if no siteId provided
      const endpoint = siteId 
        ? `/sites/${siteId}/inventory/${itemId}/status`
        : `/warehouse/inventory/${itemId}/status`
        
      const response = await apiClient.patch(endpoint, {
        status,
      })
      if (!response.success) {
        throw new Error(response.error || 'Failed to update inventory status')
      }
      return response.data!
    },
    onSuccess: (_data, variables) => {
      if (variables.siteId) {
        // Invalidate site inventory
        queryClient.invalidateQueries({ 
          queryKey: queryKeys.sites.inventory(variables.siteId)
        })
        // Invalidate site detail
        queryClient.invalidateQueries({ 
          queryKey: queryKeys.sites.detail(variables.siteId)
        })
      }
      // Always invalidate warehouse inventory
      queryClient.invalidateQueries({ 
        queryKey: queryKeys.warehouse.inventory()
      })
    },
  })
}

// ============================================================================
// OOB Management Hooks
// ============================================================================

/**
 * Update OOB management IP configuration
 */
export const useUpdateOOBConfig = () => {
  return useMutation({
    mutationFn: async ({ siteId, config }: { siteId: string; config: any }) => {
      const response = await apiClient.put(`/sites/${siteId}/oob-config`, config)
      if (!response.success) {
        throw new Error(response.error || 'Failed to update OOB configuration')
      }
      return response.data!
    },
  })
}
