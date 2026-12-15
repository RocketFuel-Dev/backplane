import type { Edge, Node } from 'reactflow'
import * as d3 from 'd3'
import type { ConnectionEndpointData } from './ConnectionEndpointNode'

// Rendered sizes, roughly: positions are top-left corners.
const SITE = { w: 200, h: 120 }
const ENDPOINT = { w: 220, h: 140 }

/** Which side of a node an edge leaves from, toward the other node (handle IDs of the node components). */
export const handleToward = (fromX: number, fromY: number, toX: number, toY: number): string => {
  const angle = Math.atan2(toY - fromY, toX - fromX) * (180 / Math.PI)
  if (angle >= -45 && angle < 45) return 'right'
  if (angle >= 45 && angle < 135) return 'bottom'
  if (angle >= 135 || angle < -135) return 'left'
  return 'top'
}

/** The edges with source and target handles facing each other for the given positions. */
export function withHandles(edges: Edge[], position: (id: string) => { x: number; y: number } | undefined): Edge[] {
  return edges.map(edge => {
    const s = position(edge.source)
    const t = position(edge.target)
    if (!s || !t) return edge
    return { ...edge, sourceHandle: handleToward(s.x, s.y, t.x, t.y), targetHandle: handleToward(t.x, t.y, s.x, s.y) }
  })
}

/** Starting positions on an ellipse, for the force layout. */
export function circleLayout(nodes: Node[]): Node[] {
  return nodes.map((node, index) => ({
    ...node,
    position: {
      x: 500 + Math.cos((index / nodes.length) * 2 * Math.PI) * 250,
      y: 350 + Math.sin((index / nodes.length) * 2 * Math.PI) * 200,
    },
  }))
}

/** Radius of the ring of endpoint nodes around a site with n of them. */
const ringRadius = (n: number) => Math.max(260, (n * (ENDPOINT.w + 20)) / (2 * Math.PI))

const endpointsBySite = (nodes: Node[]) => {
  const bySite = new Map<string, Node[]>()
  for (const n of nodes) {
    if (n.type !== 'connectionEndpoint') continue
    const siteId = (n.data as ConnectionEndpointData).connectedSiteId
    bySite.set(siteId, [...(bySite.get(siteId) ?? []), n])
  }
  return bySite
}

/** Places each site's endpoint nodes on a ring around it, so they don't sit on top of each other. */
function withEndpointsAround(sites: Node[], nodes: Node[]): Node[] {
  const bySite = endpointsBySite(nodes)
  const placed = sites.flatMap(site => {
    const ends = bySite.get(site.id) ?? []
    const cx = site.position.x + SITE.w / 2
    const cy = site.position.y + SITE.h / 2
    const r = ringRadius(ends.length)
    return [site, ...ends.map((end, i) => {
      const a = -Math.PI / 2 + (i / ends.length) * 2 * Math.PI
      return { ...end, position: { x: cx + Math.cos(a) * r - ENDPOINT.w / 2, y: cy + Math.sin(a) * r - ENDPOINT.h / 2 } }
    })]
  })
  return placed
}

/** Space a site with its ring of endpoints takes. */
const clusterRadius = (endpoints: number) => (endpoints ? ringRadius(endpoints) + ENDPOINT.w / 2 : SITE.w / 2) + 40

/** Sites in a grid, each with its endpoints around it. */
export function hierarchicalLayout(nodes: Node[]): Node[] {
  const sites = nodes.filter(n => n.type === 'siteNode')
  const bySite = endpointsBySite(nodes)
  const spacing = Math.max(900, ...sites.map(s => 2 * clusterRadius(bySite.get(s.id)?.length ?? 0)))
  const columns = 3
  return withEndpointsAround(sites.map((site, i) => ({
    ...site,
    position: { x: (i % columns) * spacing + 150, y: Math.floor(i / columns) * spacing + 150 },
  })), nodes)
}

// Metros by the code sites are named with (NYC in NYC-XY1, "LON XY2 DZD") or by city name: [longitude, latitude].
const METROS: { codes: string[]; names: string[]; lonLat: [number, number] }[] = [
  { codes: ['NYC', 'NY', 'EWR'], names: ['New York', 'Secaucus', 'Newark'], lonLat: [-74.0, 40.7] },
  { codes: ['ASH', 'IAD', 'WAS', 'DC'], names: ['Ashburn', 'Washington'], lonLat: [-77.5, 39.0] },
  { codes: ['CHI', 'ORD'], names: ['Chicago'], lonLat: [-87.6, 41.9] },
  { codes: ['DAL', 'DFW'], names: ['Dallas'], lonLat: [-96.8, 32.8] },
  { codes: ['ATL'], names: ['Atlanta'], lonLat: [-84.4, 33.7] },
  { codes: ['MIA'], names: ['Miami'], lonLat: [-80.2, 25.8] },
  { codes: ['DEN'], names: ['Denver'], lonLat: [-105.0, 39.7] },
  { codes: ['TOR', 'YYZ'], names: ['Toronto'], lonLat: [-79.4, 43.7] },
  { codes: ['LAX', 'LA'], names: ['Los Angeles'], lonLat: [-118.2, 34.1] },
  { codes: ['SJC', 'SV'], names: ['San Jose', 'Silicon Valley'], lonLat: [-121.9, 37.3] },
  { codes: ['SFO'], names: ['San Francisco'], lonLat: [-122.4, 37.8] },
  { codes: ['SEA'], names: ['Seattle'], lonLat: [-122.3, 47.6] },
  { codes: ['SAO', 'GRU'], names: ['São Paulo', 'Sao Paulo'], lonLat: [-46.6, -23.5] },
  { codes: ['LON', 'LHR', 'LD'], names: ['London', 'Slough'], lonLat: [-0.1, 51.5] },
  { codes: ['DUB'], names: ['Dublin'], lonLat: [-6.3, 53.3] },
  { codes: ['AMS', 'AM'], names: ['Amsterdam'], lonLat: [4.9, 52.4] },
  { codes: ['FRA', 'FR'], names: ['Frankfurt'], lonLat: [8.7, 50.1] },
  { codes: ['PAR', 'PA', 'CDG'], names: ['Paris'], lonLat: [2.35, 48.9] },
  { codes: ['MRS'], names: ['Marseille'], lonLat: [5.4, 43.3] },
  { codes: ['MAD'], names: ['Madrid'], lonLat: [-3.7, 40.4] },
  { codes: ['MIL', 'MXP'], names: ['Milan'], lonLat: [9.2, 45.5] },
  { codes: ['ZRH', 'ZH'], names: ['Zurich'], lonLat: [8.5, 47.4] },
  { codes: ['STO', 'ARN'], names: ['Stockholm'], lonLat: [18.1, 59.3] },
  { codes: ['WAW'], names: ['Warsaw'], lonLat: [21.0, 52.2] },
  { codes: ['JNB'], names: ['Johannesburg'], lonLat: [28.0, -26.2] },
  { codes: ['BOM', 'MUM'], names: ['Mumbai'], lonLat: [72.9, 19.1] },
  { codes: ['SIN', 'SG'], names: ['Singapore'], lonLat: [103.8, 1.35] },
  { codes: ['HKG', 'HK'], names: ['Hong Kong'], lonLat: [114.2, 22.3] },
  { codes: ['TYO', 'TY', 'NRT'], names: ['Tokyo'], lonLat: [139.7, 35.7] },
  { codes: ['SYD', 'SY'], names: ['Sydney'], lonLat: [151.2, -33.9] },
]

/** The metro of a site from its code, name or location; undefined when none matches. */
export function siteLonLat(site: { id: string; name?: string; location?: string }): [number, number] | undefined {
  const text = [site.id, site.name, site.location].filter(Boolean).join(' ')
  const tokens = new Set(text.toUpperCase().split(/[^A-Z]+/).filter(Boolean))
  // The site code's first part (NYC in NYC-XY1) wins over anything else in the text.
  const first = site.id.toUpperCase().split(/[^A-Z]+/).find(Boolean)
  const byCode = (code?: string) => code ? METROS.find(m => m.codes.includes(code)) : undefined
  const metro = byCode(first)
    ?? METROS.find(m => m.names.some(n => text.toLowerCase().includes(n.toLowerCase())))
    ?? METROS.find(m => m.codes.some(c => c.length >= 3 && tokens.has(c)))
  return metro?.lonLat
}

/**
 * Sites placed by where their metro is (a plain longitude/latitude grid), pushed apart just enough for their
 * endpoints to fit; sites with no known metro go in a row underneath.
 */
export function geographicLayout(nodes: Node[]): Node[] {
  const sites = nodes.filter(n => n.type === 'siteNode')
  if (sites.length === 0) return nodes
  const bySite = endpointsBySite(nodes)
  const SCALE = 25 // px per degree
  const known = sites.map(s => ({ site: s, lonLat: siteLonLat({ id: s.id, name: s.data?.name, location: s.data?.location }) }))
  const placed = known.filter(k => k.lonLat).map(k => ({ ...k, x: (k.lonLat![0] + 180) * SCALE, y: (90 - k.lonLat![1]) * SCALE }))
  const bottom = placed.length ? Math.max(...placed.map(p => p.y)) + 900 : 0
  const left = placed.length ? Math.min(...placed.map(p => p.x)) : 0
  const unknown = known.filter(k => !k.lonLat).map((k, i) => ({ ...k, x: left + i * 900, y: bottom }))

  const sim = [...placed, ...unknown].map((p, i) => ({
    id: p.site.id, tx: p.x, ty: p.y, x: p.x + i * 0.01, y: p.y, r: clusterRadius(bySite.get(p.site.id)?.length ?? 0),
  }))
  const simulation = d3.forceSimulation(sim)
    .force('x', d3.forceX<typeof sim[number]>(d => d.tx).strength(0.2))
    .force('y', d3.forceY<typeof sim[number]>(d => d.ty).strength(0.2))
    .force('collide', d3.forceCollide<typeof sim[number]>(d => d.r).strength(1).iterations(3))
    .stop()
  simulation.tick(300)

  const at = new Map(sim.map(d => [d.id, d]))
  return withEndpointsAround(sites.map(site => {
    const d = at.get(site.id)!
    return { ...site, position: { x: d.x - SITE.w / 2, y: d.y - SITE.h / 2 } }
  }), nodes)
}

/** A d3 force simulation over the nodes and edges, for the animated force layout. */
export function forceSimulation(nodes: Node[], edges: Edge[]) {
  const simNodes = nodes.map(node => ({ id: node.id, type: node.type, x: node.position.x, y: node.position.y }))
  const typeOf = new Map(simNodes.map(n => [n.id, n.type]))
  const isEndpoint = (id: string) => typeOf.get(id) === 'connectionEndpoint'
  return d3.forceSimulation(simNodes as any)
    .force('link', d3.forceLink(edges.map(e => ({ source: e.source, target: e.target })))
      .id((d: any) => d.id)
      .distance((d: any) => (isEndpoint(d.source.id) || isEndpoint(d.target.id) ? 120 : 250))
      .strength(0.3))
    .force('charge', d3.forceManyBody().strength((d: any) => (d.type === 'connectionEndpoint' ? -500 : -1000)))
    .force('center', d3.forceCenter(500, 350).strength(0.05))
    .force('collision', d3.forceCollide().radius((d: any) => (d.type === 'connectionEndpoint' ? 70 : 120)).strength(0.8))
    .velocityDecay(0.4)
    .alpha(1)
    .alphaDecay(0.02)
    .alphaMin(0.001)
}
