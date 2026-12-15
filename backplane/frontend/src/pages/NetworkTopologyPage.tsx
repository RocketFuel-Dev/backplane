import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import ReactFlow, {
  Node,
  Edge,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  ConnectionMode,
  BackgroundVariant,
  ReactFlowProvider,
  useReactFlow,
} from 'reactflow'
import 'reactflow/dist/style.css'
import { useNavigate } from 'react-router-dom'

import { useSites, useFibers, useSite, useFiber } from '@/api/hooks'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { TopologyControls } from '@/components/topology/TopologyControls'
import SiteNode from '@/components/topology/SiteNode'
import FiberEdge, { FiberEdgeData } from '@/components/topology/FiberEdge'
import ConnectionEndpointNode, { ConnectionEndpointData } from '@/components/topology/ConnectionEndpointNode'
import { buildGraph, connectionCounts, DEFAULT_FILTERS, filterOptions, typeInfo, type TopologyFilters } from '@/components/topology/graph'
import { circleLayout, forceSimulation, geographicLayout, handleToward, hierarchicalLayout, withHandles } from '@/components/topology/layout'

import { Network, AlertCircle, Download, Maximize2, RefreshCw, ExternalLink, Server, MapPin, Zap, Activity } from 'lucide-react'
import { siteSwitch } from '../utils/devices'

// Main topology component - SIMPLIFIED ARCHITECTURE
function NetworkTopologyContent() {
  const { zoomIn, zoomOut, fitView } = useReactFlow()
  const navigate = useNavigate()
  
  // Define node and edge types (memoized to prevent warning)
  const nodeTypes = useMemo(() => ({
    siteNode: SiteNode,
    connectionEndpoint: ConnectionEndpointNode,
  }), [])
  
  const edgeTypes = useMemo(() => ({
    fiberEdge: FiberEdge,
  }), [])
  
  // Data fetching: every site and connection, not the lists' first page
  const { data: sitesData, isLoading: sitesLoading, error: sitesError, refetch: refetchSites } = useSites({ pageSize: 10000 })
  const { data: fibersData, isLoading: fibersLoading, error: fibersError, refetch: refetchFibers } = useFibers({ pageSize: 10000 })
  
  // State - SINGLE SOURCE OF TRUTH
  const [layout, setLayout] = useState<'force' | 'hierarchical' | 'geographic'>('force')
  const [filters, setFilters] = useState<TopologyFilters>(DEFAULT_FILTERS)
  
  // Modal state for detail dialogs
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null)
  const [selectedFiberId, setSelectedFiberId] = useState<string | null>(null)
  
  // Animation state for force-directed layout
  const simulationRef = useRef<any>(null)
  const animationFrameRef = useRef<number>()
  const timeoutRef = useRef<NodeJS.Timeout>()
  const isRunningRef = useRef<boolean>(false)
  const [forceRefresh, setForceRefresh] = useState(0) // Counter to force simulation restart
  
  // Fetch details for selected items (returns full structures with nested metadata)
  const { data: selectedSite } = useSite(selectedSiteId || '')
  const { data: selectedFiber } = useFiber(selectedFiberId || '')
  
  // Extract useful properties from nested structures
  const selectedSiteData = selectedSite && selectedSiteId ? {
    name: selectedSite.metadata.name,
    location: selectedSite.metadata.location,
    status: selectedSite.metadata.status,
    deviceModel: siteSwitch(selectedSite)?.model || 'Unknown',
    connectionCount: selectedSite.fiber_connections?.length || 0,
    routerIP: selectedSite.network?.router_ip || '',
    rackLocation: selectedSite.metadata.rack_location,
  } : null
  
  const selectedFiberData = selectedFiber && selectedFiberId ? {
    name: selectedFiber.metadata.name,
    type: selectedFiber.metadata.type,
    status: selectedFiber.metadata.status,
    provider: selectedFiber.metadata.provider,
    bandwidth: selectedFiber.metadata.bandwidth,
    endpoints: selectedFiber.endpoints || [],
    circuitId: selectedFiber.circuit?.circuit_id || '',
  } : null

  const sites = useMemo(() => sitesData?.items ?? [], [sitesData])
  const fibers = useMemo(() => fibersData?.items ?? [], [fibersData])
  const options = useMemo(() => filterOptions(sites, fibers), [sites, fibers])
  const counts = useMemo(() => connectionCounts(fibers), [fibers])

  // The filtered graph, laid out (the force layout starts on a circle and is animated below).
  const { nodes, edges, connections } = useMemo(() => {
    const graph = buildGraph(sites, fibers, filters)
    const laid = layout === 'hierarchical' ? hierarchicalLayout(graph.nodes)
      : layout === 'geographic' ? geographicLayout(graph.nodes)
      : circleLayout(graph.nodes)
    const at = new Map(laid.map(n => [n.id, n.position]))
    return { nodes: laid, edges: withHandles(graph.edges, id => at.get(id)), connections: graph.connections }
  }, [sites, fibers, filters, layout])

  // REACT FLOW STATE - Direct initialization
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState(nodes)
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState(edges)

  // CRITICAL: Update React Flow state when computed nodes/edges change (due to filters)
  useEffect(() => {
    setRfNodes(nodes)
    setRfEdges(edges)
  }, [nodes, edges, setRfNodes, setRfEdges])

  // FORCE-DIRECTED ANIMATION - Animate layout when in force mode (only on layout change)
  useEffect(() => {
    // Signal any previous loop to stop
    isRunningRef.current = false
    // Clean up previous simulation/animation/timeout
    if (simulationRef.current) {
      simulationRef.current.stop()
      simulationRef.current = null
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current)
      animationFrameRef.current = undefined
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = undefined
    }

    // Only start force simulation for force layout. It runs on this render's nodes: rfNodes are only set
    // from them by the effect above, so here they'd still be the previous ones.
    if (layout === 'force' && nodes.length > 0) {
      const simulation = forceSimulation(nodes, edges)
      simulationRef.current = simulation

      // Mark running
      isRunningRef.current = true

      // Animation loop
      const animate = () => {
        simulation.tick()

        // Get the actual simulation nodes (not our initial array)
        const simNodes = simulation.nodes()

        // Update React Flow nodes with new positions (skip nodes that are being dragged)
        setRfNodes(currentNodes =>
          currentNodes.map(node => {
            const d3Node: any = simNodes.find((n: any) => n.id === node.id)
            // Only update position if node is not being dragged (check fx/fy are null/undefined)
            if (d3Node && !d3Node.fx && !d3Node.fy) {
              return {
                ...node,
                position: { x: d3Node.x || 0, y: d3Node.y || 0 },
              }
            }
            return node
          })
        )

        // Update edges with dynamic handle positions
        setRfEdges(currentEdges => withHandles(currentEdges, id => {
          const n: any = simNodes.find((s: any) => s.id === id)
          return n ? { x: n.x || 0, y: n.y || 0 } : undefined
        }))

        // Continue animation if not settled AND not cancelled
        if (isRunningRef.current && simulation.alpha() > simulation.alphaMin()) {
          animationFrameRef.current = requestAnimationFrame(animate)
        } else {
          // Simulation settled naturally or was stopped
          simulation.stop()
          if (timeoutRef.current) {
            clearTimeout(timeoutRef.current)
            timeoutRef.current = undefined
          }
          animationFrameRef.current = undefined
          setTimeout(() => fitView(), 100)
        }
      }

      // Start animation
      animationFrameRef.current = requestAnimationFrame(animate)

      // 5-second timeout to force stop
      timeoutRef.current = setTimeout(() => {
        // Set flag to prevent next frame from being scheduled
        isRunningRef.current = false
        // Cancel any pending animation frame
        if (animationFrameRef.current) {
          cancelAnimationFrame(animationFrameRef.current)
          animationFrameRef.current = undefined
        }
        // Stop the simulation
        if (simulationRef.current) {
          simulationRef.current.stop()
        }
        timeoutRef.current = undefined
        setTimeout(() => fitView(), 100)
      }, 5000)

      // Cleanup
      return () => {
        isRunningRef.current = false
        if (animationFrameRef.current) {
          cancelAnimationFrame(animationFrameRef.current)
          animationFrameRef.current = undefined
        }
        if (simulationRef.current) {
          simulationRef.current.stop()
          simulationRef.current = null
        }
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current)
          timeoutRef.current = undefined
        }
      }
    } else if (nodes.length > 0) {
      // For static layouts, fit view after a brief delay
      const timer = setTimeout(() => fitView(), 100)
      return () => clearTimeout(timer)
    }
  }, [layout, nodes, edges, forceRefresh, setRfNodes, setRfEdges, fitView])

  // Handlers
  const handleRefresh = useCallback(() => {
    // Stop any running simulation
    if (simulationRef.current) {
      simulationRef.current.stop()
      simulationRef.current = null
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current)
      animationFrameRef.current = undefined
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = undefined
    }

    // Fetch fresh data
    refetchSites()
    refetchFibers()
    
    // Force simulation restart by incrementing counter
    setForceRefresh(prev => prev + 1)
  }, [refetchSites, refetchFibers])

  const handleExport = useCallback(() => {
    const svg = document.querySelector('.react-flow__renderer svg')
    if (svg) {
      const svgData = new XMLSerializer().serializeToString(svg)
      const blob = new Blob([svgData], { type: 'image/svg+xml' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'network-topology.svg'
      link.click()
      URL.revokeObjectURL(url)
    }
  }, [])

  // Node drag handlers - fix node position during drag so simulation doesn't fight back
  const handleNodeDragStart = useCallback((_event: React.MouseEvent, node: Node) => {
    if (simulationRef.current) {
      const d3Node = simulationRef.current.nodes().find((n: any) => n.id === node.id)
      if (d3Node) {
        // Fix the node position during drag
        d3Node.fx = node.position.x
        d3Node.fy = node.position.y
      }
    }
  }, [])

  const handleNodeDrag = useCallback((_event: React.MouseEvent, node: Node) => {
    if (simulationRef.current) {
      const d3Node = simulationRef.current.nodes().find((n: any) => n.id === node.id)
      if (d3Node) {
        // Update fixed position as user drags
        d3Node.fx = node.position.x
        d3Node.fy = node.position.y
        // Reheat simulation slightly to allow other nodes to adjust
        simulationRef.current.alpha(0.3).restart()
      }
    }

    // Update edge handles dynamically during drag (works even when simulation is stopped)
    setRfEdges(currentEdges =>
      currentEdges.map(edge => {
        // Check if this edge is connected to the dragged node
        if (edge.source === node.id || edge.target === node.id) {
          // Find both nodes (use current ReactFlow nodes, not simulation nodes)
          const sourceNode = edge.source === node.id ? node : rfNodes.find(n => n.id === edge.source)
          const targetNode = edge.target === node.id ? node : rfNodes.find(n => n.id === edge.target)

          if (sourceNode && targetNode) {
            const sourceHandle = handleToward(
              sourceNode.position.x,
              sourceNode.position.y,
              targetNode.position.x,
              targetNode.position.y
            )
            const targetHandle = handleToward(
              targetNode.position.x,
              targetNode.position.y,
              sourceNode.position.x,
              sourceNode.position.y
            )

            return {
              ...edge,
              sourceHandle,
              targetHandle,
            }
          }
        }

        return edge
      })
    )
  }, [rfNodes, setRfEdges])

  const handleNodeDragStop = useCallback((_event: React.MouseEvent, node: Node) => {
    if (simulationRef.current) {
      const d3Node = simulationRef.current.nodes().find((n: any) => n.id === node.id)
      if (d3Node) {
        // Unfix the node after drag
        d3Node.fx = null
        d3Node.fy = null
      }
    }
  }, [])

  // Click handlers - open modals instead of navigating directly
  const handleNodeClick = useCallback((_event: React.MouseEvent, node: Node) => {
    if (node.type === 'siteNode') {
      setSelectedSiteId(node.id)
    } else if (node.type === 'connectionEndpoint') {
      const data = node.data as ConnectionEndpointData
      setSelectedFiberId(data.id)
    }
  }, [])

  const handleEdgeClick = useCallback((_event: React.MouseEvent, edge: Edge) => {
    const data = edge.data as FiberEdgeData | undefined
    if (data?.id) {
      setSelectedFiberId(data.id)
    }
  }, [])

  const isLoading = sitesLoading || fibersLoading
  const siteCount = nodes.filter(n => n.type === 'siteNode').length
  const hasError = sitesError || fibersError

  if (hasError) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Network Topology</h1>
        <p className="text-muted-foreground">Visualize network connections and site relationships</p>
      </div>
      
        <Card className="border-destructive">
          <CardContent className="pt-6">
            <div className="flex items-center space-x-2">
              <AlertCircle className="h-5 w-5 text-destructive" />
              <p className="text-sm text-destructive">
                Failed to load network data: {sitesError?.message || fibersError?.message}
              </p>
            </div>
        </CardContent>
      </Card>
    </div>
  )
}

  // The window less the header (h-14 and its border) and the main area's padding (py-6), so the page doesn't scroll.
  return (
    <div className="flex h-[calc(100vh-6.5rem-1px)] bg-background">
      {/* Sidebar Controls */}
      <div className="w-80 border-r bg-background p-4 overflow-y-auto">
        <div className="space-y-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Network Topology</h1>
            <p className="text-sm text-muted-foreground">
              Interactive network visualization
            </p>
          </div>

          <TopologyControls
            filters={filters}
            onFiltersChange={setFilters}
            layout={layout}
            onLayoutChange={setLayout}
            onZoomIn={zoomIn}
            onZoomOut={zoomOut}
            onFitView={() => fitView()}
            onExport={handleExport}
            onRefresh={handleRefresh}
            providerOptions={options.providers}
            locationOptions={options.locations}
            typeCounts={counts.byType}
            statusCounts={counts.byStatus}
            totalNodes={siteCount}
            totalEdges={connections.length}
            isLoading={isLoading}
          />
        </div>
      </div>

      {/* Main Visualization Area */}
      <div className="flex-1 relative">
        {isLoading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/80">
            <div className="flex items-center space-x-2">
              <RefreshCw className="h-5 w-5 animate-spin" />
              <span>Loading network topology...</span>
            </div>
          </div>
        )}

        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={handleNodeClick}
          onEdgeClick={handleEdgeClick}
          onNodeDragStart={handleNodeDragStart}
          onNodeDrag={handleNodeDrag}
          onNodeDragStop={handleNodeDragStop}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          connectionMode={ConnectionMode.Loose}
          minZoom={0.05}
          fitView
          fitViewOptions={{
            padding: 0.1,
            includeHiddenNodes: false,
            duration: 200
          }}
          className="bg-background"
        >
          <Controls position="top-right" />
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
        </ReactFlow>

        {/* Floating Action Buttons */}
        <div className="absolute bottom-4 right-4 flex space-x-2">
          <Button size="sm" variant="outline" onClick={() => fitView()}>
            <Maximize2 className="h-4 w-4 mr-1" />
            Fit View
          </Button>
          <Button size="sm" variant="outline" onClick={handleExport}>
            <Download className="h-4 w-4 mr-1" />
            Export
          </Button>
        </div>

        {/* Network Statistics Overlay */}
        {!isLoading && (
          <Card className="absolute top-4 left-4 w-64">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center space-x-2">
                <Network className="h-4 w-4" />
                <span>Network Overview</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <p className="text-muted-foreground">Sites</p>
                  <p className="font-semibold">{siteCount}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Connections</p>
                  <p className="font-semibold">{connections.length}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Active Sites</p>
                  <p className="font-semibold text-green-600">
                    {nodes.filter(n => n.type === 'siteNode' && n.data?.status === 'active').length}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Active Connections</p>
                  <p className="font-semibold text-green-600">
                    {connections.filter(c => c.status === 'active').length}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Site Detail Modal */}
      <Dialog open={!!selectedSiteId} onOpenChange={(open) => !open && setSelectedSiteId(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Server className="h-5 w-5" />
              {selectedSiteData?.name || 'Site Details'}
            </DialogTitle>
          </DialogHeader>
          
          {selectedSiteData && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Location</label>
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-muted-foreground" />
                    <p className="text-sm">{selectedSiteData.location}</p>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Status</label>
                  <Badge className={
                    selectedSiteData.status === 'active' ? 'bg-green-100 text-green-700' :
                    selectedSiteData.status === 'pending' ? 'bg-yellow-100 text-yellow-700' :
                    selectedSiteData.status === 'maintenance' ? 'bg-orange-100 text-orange-700' :
                    'bg-gray-100 text-gray-700'
                  }>
                    {selectedSiteData.status}
                  </Badge>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Device Model</label>
                  <p className="text-sm">{selectedSiteData.deviceModel}</p>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Connections</label>
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-muted-foreground" />
                    <p className="text-sm">{selectedSiteData.connectionCount} active</p>
                  </div>
                </div>
              </div>
              
              {selectedSiteData.routerIP && (
                <div className="pt-4 border-t">
                  <label className="text-sm font-medium text-muted-foreground">Router IP</label>
                  <p className="text-sm font-mono mt-1">{selectedSiteData.routerIP}</p>
                </div>
              )}

              {selectedSiteData.rackLocation && (
                <div className="pt-4 border-t">
                  <label className="text-sm font-medium text-muted-foreground">Rack Location</label>
                  <p className="text-sm mt-1">{selectedSiteData.rackLocation}</p>
                </div>
              )}
            </div>
          )}
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedSiteId(null)}>
              Close
            </Button>
            <Button onClick={() => {
              setSelectedSiteId(null)
              navigate(`/sites/${selectedSiteId}`)
            }}>
              <ExternalLink className="h-4 w-4 mr-2" />
              View Full Details
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Fiber Detail Modal */}
      <Dialog open={!!selectedFiberId} onOpenChange={(open) => !open && setSelectedFiberId(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="h-5 w-5" />
              {selectedFiberData?.name || 'Fiber Details'}
            </DialogTitle>
          </DialogHeader>
          
          {selectedFiberData && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Type</label>
                  <Badge className={typeInfo(selectedFiberData.type)?.badge ?? 'bg-gray-100 text-gray-700'}>
                    {typeInfo(selectedFiberData.type)?.label ?? selectedFiberData.type}
                  </Badge>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Status</label>
                  <Badge className={
                    selectedFiberData.status === 'active' ? 'bg-green-100 text-green-700' :
                    selectedFiberData.status === 'pending' ? 'bg-yellow-100 text-yellow-700' :
                    selectedFiberData.status === 'maintenance' ? 'bg-orange-100 text-orange-700' :
                    'bg-gray-100 text-gray-700'
                  }>
                    {selectedFiberData.status}
                  </Badge>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Provider</label>
                  <p className="text-sm">{selectedFiberData.provider}</p>
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-muted-foreground">Bandwidth</label>
                  <p className="text-sm font-semibold">{selectedFiberData.bandwidth}</p>
                </div>
              </div>
              
              {selectedFiberData.endpoints && selectedFiberData.endpoints.length > 0 && (
                <div className="pt-4 border-t">
                  <label className="text-sm font-medium text-muted-foreground">Endpoints</label>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {selectedFiberData.endpoints.map((endpoint: any, idx: number) => (
                      <Badge key={idx} variant="outline">
                        {typeof endpoint === 'string' ? endpoint : endpoint.site_id}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {selectedFiberData.circuitId && (
                <div className="pt-4 border-t">
                  <label className="text-sm font-medium text-muted-foreground">Circuit ID</label>
                  <p className="text-sm font-mono mt-1">{selectedFiberData.circuitId}</p>
                </div>
              )}
            </div>
          )}
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedFiberId(null)}>
              Close
            </Button>
            <Button onClick={() => {
              setSelectedFiberId(null)
              navigate(`/fibers/${selectedFiberId}`)
            }}>
              <ExternalLink className="h-4 w-4 mr-2" />
              View Full Details
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Wrapper component with ReactFlowProvider
export function NetworkTopologyPage() {
  return (
    <ReactFlowProvider>
      <NetworkTopologyContent />
    </ReactFlowProvider>
  )
}