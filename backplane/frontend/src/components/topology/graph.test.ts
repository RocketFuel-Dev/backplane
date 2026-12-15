import { describe, expect, it } from 'vitest'
import type { FiberListItem, SiteListItem } from '../../../../shared/types'
import { buildGraph, DEFAULT_FILTERS, filterOptions } from './graph'
import { geographicLayout, hierarchicalLayout, siteLonLat } from './layout'

const site = (id: string, location: string, status = 'active'): SiteListItem =>
  ({ id, name: `${id} DZD`, location, status, connectionCount: 0, lastModified: '' }) as SiteListItem
const fiber = (id: string, type: string, endpoints: string[], extra: Partial<FiberListItem> = {}): FiberListItem =>
  ({ id, name: id, type, provider: 'Zayo', bandwidth: '100G', status: 'active', endpoints, lastModified: '', ...extra }) as FiberListItem

const sites = [site('NYC-XY1', 'DC One'), site('LON-XY2', 'DC Two', 'pending'), site('AMS-XY3', '')]
const fibers = [
  fiber('W1', 'wave', ['NYC-XY1', 'LON-XY2']),
  fiber('D1', 'dia', ['NYC-XY1'], { provider: 'Cogent' }),
  fiber('X1', 'dzx', ['LON-XY2'], { status: 'pending', provider: '' }),
  fiber('O1', 'management_oob', ['AMS-XY3'], { provider: 'other' }),
]
const ids = (g: ReturnType<typeof buildGraph>) => g.connections.map(c => c.id).sort()

describe('buildGraph', () => {
  it('draws every connection type, management included', () => {
    const g = buildGraph(sites, fibers, DEFAULT_FILTERS)
    expect(ids(g)).toEqual(['D1', 'O1', 'W1', 'X1'])
    expect(g.nodes.filter(n => n.type === 'connectionEndpoint').map(n => n.data.type).sort()).toEqual(['dia', 'dzx', 'management_oob'])
    // Every edge carries its connection, so clicking one opens it.
    expect(g.edges.every(e => e.data?.id)).toBe(true)
  })

  it('filters connections by status without hiding sites', () => {
    const g = buildGraph(sites, fibers, { ...DEFAULT_FILTERS, statuses: ['pending'] })
    expect(ids(g)).toEqual(['X1'])
    expect(g.nodes.filter(n => n.type === 'siteNode')).toHaveLength(3)
  })

  it('filters by type and provider, blank provider included', () => {
    expect(ids(buildGraph(sites, fibers, { ...DEFAULT_FILTERS, types: ['wave', 'dia'] }))).toEqual(['D1', 'W1'])
    expect(ids(buildGraph(sites, fibers, { ...DEFAULT_FILTERS, providers: ['', 'Cogent'] }))).toEqual(['D1', 'X1'])
  })

  it('with providers ticked, shows only the sites their connections reach', () => {
    const siteIds = (providers: string[]) => buildGraph(sites, fibers, { ...DEFAULT_FILTERS, providers })
      .nodes.filter(n => n.type === 'siteNode').map(n => n.id).sort()
    expect(siteIds([''])).toEqual(['LON-XY2'])
    expect(siteIds(['Zayo'])).toEqual(['LON-XY2', 'NYC-XY1']) // the wave's two ends
    expect(siteIds(['Nobody'])).toEqual([])
    // A wave whose far end is left out by the location filter isn't drawn, so it doesn't keep its near site.
    expect(buildGraph(sites, fibers, { ...DEFAULT_FILTERS, providers: ['Zayo'], locations: ['DC One'] }).nodes).toEqual([])
  })

  it('shows only the sites at the ticked locations, and the connections drawable between them', () => {
    const g = buildGraph(sites, fibers, { ...DEFAULT_FILTERS, locations: ['DC One', ''] })
    expect(g.nodes.filter(n => n.type === 'siteNode').map(n => n.id).sort()).toEqual(['AMS-XY3', 'NYC-XY1'])
    expect(ids(g)).toEqual(['D1', 'O1'])
  })
})

describe('filterOptions', () => {
  it('lists every provider and location with counts, blanks last and labelled', () => {
    const many = Array.from({ length: 12 }, (_, i) => fiber(`F${i}`, 'dzx', ['NYC-XY1'], { provider: `P${String(i).padStart(2, '0')}` }))
    const { providers, locations } = filterOptions(sites, [...many, ...fibers])
    expect(providers).toHaveLength(16)
    expect(providers.find(p => p.value === 'Zayo')?.count).toBe(1)
    expect(providers.at(-1)).toEqual({ value: '', label: 'No provider', count: 1 })
    expect(locations.map(l => l.label)).toEqual(['DC One', 'DC Two', 'No location'])
  })
})

describe('layouts', () => {
  const many = Array.from({ length: 8 }, (_, i) => fiber(`X${i}`, 'dzx', ['NYC-XY1']))
  const graph = buildGraph(sites, [...fibers, ...many], DEFAULT_FILTERS)

  it("don't stack a site's endpoints on one spot", () => {
    for (const nodes of [hierarchicalLayout(graph.nodes), geographicLayout(graph.nodes)]) {
      const spots = nodes.map(n => `${Math.round(n.position.x)},${Math.round(n.position.y)}`)
      expect(new Set(spots).size).toBe(nodes.length)
    }
  })

  it('places sites by their metro code or city', () => {
    expect(siteLonLat({ id: 'NYC-XY1', location: 'DC One' })).toEqual([-74.0, 40.7])
    expect(siteLonLat({ id: 'site-1', name: 'Rack', location: 'Somewhere in Frankfurt' })).toEqual([8.7, 50.1])
    expect(siteLonLat({ id: 'DEMO-A', location: 'Demo DC' })).toBeUndefined()
    const at = Object.fromEntries(geographicLayout(graph.nodes).filter(n => n.type === 'siteNode').map(n => [n.id, n.position]))
    expect(at['NYC-XY1'].x).toBeLessThan(at['LON-XY2'].x) // west of London
    expect(at['LON-XY2'].x).toBeLessThan(at['AMS-XY3'].x)
  })
})
