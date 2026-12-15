import type { Edge, Node } from 'reactflow'
import type { FiberListItem, SiteListItem } from '../../../../shared/types'
import type { SiteNodeData } from './SiteNode'
import type { FiberEdgeData } from './FiberEdge'
import type { ConnectionEndpointData } from './ConnectionEndpointNode'

export type ConnectionType = 'dia' | 'wave' | 'dzx' | 'management_oob'
export type ConnectionStatus = 'active' | 'pending' | 'maintenance' | 'decommissioned'

export const CONNECTION_TYPES: { value: ConnectionType; label: string; description: string; color: string; badge: string }[] = [
  { value: 'dia', label: 'DIA', description: 'Internet Access', color: '#2563eb', badge: 'bg-blue-100 text-blue-700 border-blue-200' },
  { value: 'wave', label: 'WAVE', description: 'Point-to-Point', color: '#16a34a', badge: 'bg-green-100 text-green-700 border-green-200' },
  { value: 'dzx', label: 'DZX', description: 'Cross-Connect', color: '#9333ea', badge: 'bg-purple-100 text-purple-700 border-purple-200' },
  { value: 'management_oob', label: 'OOB', description: 'Management', color: '#6b7280', badge: 'bg-gray-100 text-gray-700 border-gray-200' },
]

export const CONNECTION_STATUSES: { value: ConnectionStatus; label: string; dot: string }[] = [
  { value: 'active', label: 'Active', dot: 'bg-green-500' },
  { value: 'pending', label: 'Pending', dot: 'bg-yellow-500' },
  { value: 'maintenance', label: 'Maintenance', dot: 'bg-orange-500' },
  { value: 'decommissioned', label: 'Decommissioned', dot: 'bg-gray-500' },
]

export const typeInfo = (type: string) => CONNECTION_TYPES.find(t => t.value === type)

/**
 * What the topology shows. Types, statuses and providers apply to connections; sites are shown unless the
 * location filter leaves them out or, with providers ticked, none of the connections drawn reach them.
 * An empty providers or locations list means all of them.
 */
export interface TopologyFilters {
  types: ConnectionType[]
  statuses: ConnectionStatus[]
  providers: string[]
  locations: string[]
}

export const DEFAULT_FILTERS: TopologyFilters = {
  types: CONNECTION_TYPES.map(t => t.value),
  statuses: ['active', 'pending', 'maintenance'],
  providers: [],
  locations: [],
}

export interface FilterOption {
  value: string
  label: string
  count: number
}

/** The provider and location options, each with how many connections or sites have it. Blank values get a label. */
export function filterOptions(sites: SiteListItem[], fibers: FiberListItem[]) {
  const options = (values: string[], blank: string): FilterOption[] => {
    const counts = new Map<string, number>()
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
    return [...counts].map(([value, count]) => ({ value, label: value || blank, count }))
      .sort((a, b) => (a.value === '' ? 1 : b.value === '' ? -1 : a.label.localeCompare(b.label)))
  }
  return {
    providers: options(fibers.map(f => f.provider ?? ''), 'No provider'),
    locations: options(sites.map(s => s.location ?? ''), 'No location'),
  }
}

/** How many connections there are of each type and status, for the filter labels. */
export function connectionCounts(fibers: FiberListItem[]) {
  const byType: Record<string, number> = {}
  const byStatus: Record<string, number> = {}
  for (const f of fibers) {
    byType[f.type] = (byType[f.type] ?? 0) + 1
    byStatus[f.status] = (byStatus[f.status] ?? 0) + 1
  }
  return { byType, byStatus }
}

export const endpointNodeId = (fiberId: string, index: number) => `endpoint-${fiberId}-${index}`

/**
 * The nodes and edges for the filtered network, unpositioned. A wave is an edge between the sites it joins;
 * a connection with one end (DIA, DZX, OOB) gets an endpoint node beside its site.
 */
export function buildGraph(sites: SiteListItem[], fibers: FiberListItem[], filters: TopologyFilters) {
  const siteNodes: Node<SiteNodeData>[] = sites
    .filter(site => filters.locations.length === 0 || filters.locations.includes(site.location ?? ''))
    .map(site => ({
      id: site.id,
      type: 'siteNode',
      position: { x: 0, y: 0 },
      data: {
        id: site.id,
        name: site.name,
        location: site.location,
        status: site.status as SiteNodeData['status'],
        deviceModel: site.deviceModel,
        connectionCount: site.connectionCount,
      },
    }))
  const siteById = new Map(siteNodes.map(n => [n.id, n]))

  const shown = fibers.filter(fiber =>
    filters.types.includes(fiber.type as ConnectionType)
    && filters.statuses.includes(fiber.status as ConnectionStatus)
    && (filters.providers.length === 0 || filters.providers.includes(fiber.provider ?? '')))

  const endpointNodes: Node<ConnectionEndpointData>[] = []
  const edges: Edge<FiberEdgeData>[] = []
  const drawn = new Set<string>()
  for (const fiber of shown) {
    const data: FiberEdgeData = {
      id: fiber.id,
      name: fiber.name,
      type: fiber.type as ConnectionType,
      provider: fiber.provider,
      bandwidth: fiber.bandwidth,
      status: fiber.status as ConnectionStatus,
    }
    const ends = fiber.endpoints ?? []
    if (fiber.type === 'wave') {
      for (let i = 0; i < ends.length; i++) {
        for (let j = i + 1; j < ends.length; j++) {
          if (!siteById.has(ends[i]) || !siteById.has(ends[j])) continue
          edges.push({ id: `${fiber.id}-${i}-${j}`, type: 'fiberEdge', source: ends[i], target: ends[j], data })
          drawn.add(fiber.id)
        }
      }
      continue
    }
    ends.forEach((siteId, index) => {
      const site = siteById.get(siteId)
      if (!site) return
      const id = endpointNodeId(fiber.id, index)
      endpointNodes.push({
        id,
        type: 'connectionEndpoint',
        position: { x: 0, y: 0 },
        data: {
          id: fiber.id,
          type: fiber.type as ConnectionEndpointData['type'],
          name: fiber.name,
          description: fiber.name || `${fiber.bandwidth} ${typeInfo(fiber.type)?.label ?? fiber.type}`,
          provider: fiber.provider,
          bandwidth: fiber.bandwidth,
          status: fiber.status as ConnectionStatus,
          connectedSiteId: siteId,
          connectedSiteName: site.data.name,
        },
      })
      edges.push({
        id: `${fiber.id}-site-to-endpoint-${index}`,
        type: 'default',
        source: siteId,
        target: id,
        data,
        style: {
          stroke: typeInfo(fiber.type)?.color ?? '#6b7280',
          strokeWidth: 2,
          strokeDasharray: fiber.status === 'active' ? 'none' : '5,5',
        },
        animated: fiber.status === 'active',
      })
      drawn.add(fiber.id)
    })
  }

  // With providers ticked, only the sites their connections reach.
  const reached = new Set(edges.flatMap(e => [e.source, e.target]))
  const sitesShown = filters.providers.length > 0 ? siteNodes.filter(n => reached.has(n.id)) : siteNodes

  return {
    nodes: [...sitesShown, ...endpointNodes] as Node[],
    edges: edges as Edge[],
    /** Connections drawn (a wave is one however many sites it joins). */
    connections: [...drawn].map(id => shown.find(f => f.id === id)!),
  }
}
