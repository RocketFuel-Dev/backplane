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
import { TopologyControls, TopologyFilters } from '@/components/topology/TopologyControls'
import SiteNode, { SiteNodeData } from '@/components/topology/SiteNode'
import FiberEdge, { FiberEdgeData } from '@/components/topology/FiberEdge'
import ConnectionEndpointNode, { ConnectionEndpointData } from '@/components/topology/ConnectionEndpointNode'

import { Network, AlertCircle, Download, Maximize2, RefreshCw, ExternalLink, Server, MapPin, Zap, Activity } from 'lucide-react'
import * as d3 from 'd3'
import { siteSwitch } from '../utils/devices'

// Helper function to calculate optimal handle position based on relative positions
const getOptimalHandlePosition = (sourceX: number, sourceY: number, targetX: number, targetY: number): string => {
  const dx = targetX - sourceX
  const dy = targetY - sourceY
  
  // Calculate angle in degrees
  const angle = Math.atan2(dy, dx) * (180 / Math.PI)
  
  // Determine which side based on angle - return string IDs that match node handle IDs
  if (angle >= -45 && angle < 45) return 'right'
  if (angle >= 45 && angle < 135) return 'bottom'
  if (angle >= 135 || angle < -135) return 'left'
  return 'top'
}

// Improved layout algorithms with better spacing - returns simulation for animation
const createForceSimulation = (nodes: Node[], edges: Edge[]) => {
  if (nodes.length === 0) return null
  
  // Create D3-compatible data structures with controlled initial distribution
  const d3Nodes = nodes.map((node, index) => ({
    id: node.id,
    type: node.type,
    // Spread nodes in a circle initially for better starting positions
    x: node.position?.x || 500 + Math.cos((index / nodes.length) * 2 * Math.PI) * 250,
    y: node.position?.y || 350 + Math.sin((index / nodes.length) * 2 * Math.PI) * 200,
  }))
  
  const d3Edges = edges.map(edge => ({
    source: edge.source,
    target: edge.target,
  }))
  
  // Create D3 force simulation with balanced forces for stable convergence
  const simulation = d3.forceSimulation(d3Nodes as any)
    .force('link', d3.forceLink(d3Edges as any)
      .id((d: any) => d.id)
      .distance((d: any) => {
        // Adjust distance based on node types
        const sourceNode = d3Nodes.find(n => n.id === d.source.id)
        const targetNode = d3Nodes.find(n => n.id === d.target.id)
        if (sourceNode?.type === 'connectionEndpoint' || targetNode?.type === 'connectionEndpoint') {
          return 120
        }
        return 250
      })
      .strength(0.3) // Reduced link strength for more stability
    )
    .force('charge', d3.forceManyBody().strength((d: any) => {
      // Balanced repulsion to prevent clustering without excessive spread
      if (d.type === 'connectionEndpoint') {
        return -500
      }
      return -1000
    }))
    .force('center', d3.forceCenter(500, 350).strength(0.05)) // Weak centering to prevent rotation
    .force('collision', d3.forceCollide()
      .radius((d: any) => {
        // Collision radius to prevent overlap while staying compact
        if (d.type === 'connectionEndpoint') {
          return 70
        }
        return 120
      })
      .strength(0.8) // Strong collision to prevent overlap
    )
    .velocityDecay(0.4) // Increased friction to dampen oscillations (default is 0.4)
    .alpha(1) // Start with full energy
    .alphaDecay(0.02) // Faster decay for quicker settling (was 0.01)
    .alphaMin(0.001) // Lower threshold before stopping (default 0.001)
  
  return { simulation, d3Nodes }
}


const applyHierarchicalLayout = (nodes: Node[]): Node[] => {
  if (nodes.length === 0) return nodes
  
  const siteNodes = nodes.filter(n => n.type === 'siteNode')
  const connectionNodes = nodes.filter(n => n.type === 'connectionEndpoint')
  
  // Increased spacing between nodes
  const HORIZONTAL_SPACING = 900
  const VERTICAL_SPACING = 900
  const COLUMNS = 3
  
  const positionedSiteNodes = siteNodes.map((node, index) => ({
    ...node,
    position: { 
      x: (index % COLUMNS) * HORIZONTAL_SPACING + 150, 
      y: Math.floor(index / COLUMNS) * VERTICAL_SPACING + 150 
    }
  }))

  const positionedConnectionNodes = connectionNodes.map((connectionNode, index) => {
    const connectedSiteId = (connectionNode.data as ConnectionEndpointData).connectedSiteId
    const connectedSite = positionedSiteNodes.find(siteNode => siteNode.id === connectedSiteId)
    
    if (connectedSite) {
      return {
        ...connectionNode,
        position: {
          x: connectedSite.position.x + 250,
          y: connectedSite.position.y + 80,
        },
      }
    }
    
    return {
      ...connectionNode,
      position: { x: 600 + index * 100, y: 300 },
    }
  })

  return [...positionedSiteNodes, ...positionedConnectionNodes]
}

const applyGeographicLayout = (nodes: Node[]): Node[] => {
  if (nodes.length === 0) return nodes
  
  // Approximate geographic coordinates scaled to canvas (US-centric with EU on left)
  const locationCoordinates: Record<string, { x: number, y: number }> = {
    // US East Coast
    'New York': { x: 900, y: 300 },
    'Ashburn': { x: 880, y: 350 },
    
    // US Central
    'Dallas': { x: 650, y: 450 },
    
    // Europe
    'London': { x: 250, y: 200 },
    'Amsterdam': { x: 350, y: 180 },
  }

  const siteNodes = nodes.filter(n => n.type === 'siteNode')
  const connectionNodes = nodes.filter(n => n.type === 'connectionEndpoint')

  const positionedSiteNodes = siteNodes.map(node => {
    const location = (node.data as SiteNodeData).location
    // Try exact match first, then fuzzy match
    let coords = locationCoordinates[location]
    if (!coords) {
      // Fuzzy match for location names
      const matchedKey = Object.keys(locationCoordinates).find(key => 
        location.includes(key) || key.includes(location)
      )
      coords = matchedKey ? locationCoordinates[matchedKey] : { 
        x: 500 + Math.random() * 400, 
        y: 300 + Math.random() * 300 
      }
    }
    return { ...node, position: coords }
  })

  const positionedConnectionNodes = connectionNodes.map(connectionNode => {
    const connectedSiteId = (connectionNode.data as ConnectionEndpointData).connectedSiteId
    const connectedSite = positionedSiteNodes.find(siteNode => siteNode.id === connectedSiteId)
    
    if (connectedSite) {
      return {
        ...connectionNode,
        position: {
          x: connectedSite.position.x + 200,
          y: connectedSite.position.y + 60,
        },
      }
    }
    
    return {
      ...connectionNode,
      position: { x: Math.random() * 1000, y: Math.random() * 700 },
    }
  })

  return [...positionedSiteNodes, ...positionedConnectionNodes]
}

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
  
  // Data fetching
  const { data: sitesData, isLoading: sitesLoading, error: sitesError, refetch: refetchSites } = useSites({})
  const { data: fibersData, isLoading: fibersLoading, error: fibersError, refetch: refetchFibers } = useFibers({})
  
  // State - SINGLE SOURCE OF TRUTH
  const [layout, setLayout] = useState<'force' | 'hierarchical' | 'geographic'>('force')
  const [filters, setFilters] = useState<TopologyFilters>({
    showDia: true,
    showWave: true,
    showDzx: true,
    showActive: true,
    showPending: true,
    showMaintenance: true,
    showDecommissioned: false,
    providers: [],
    locations: [],
  })
  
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

  // CORE COMPUTATION - Single comprehensive useMemo
  const { nodes, edges, availableProviders, availableLocations } = useMemo(() => {
    // Early return if data not ready
    const sites = sitesData?.items || []
    const fibers = fibersData?.items || []
    
    if (sites.length === 0 && fibers.length === 0) {
      return { 
        nodes: [], 
        edges: [], 
        availableProviders: [], 
        availableLocations: [] 
      }
    }

    // 1. Create site nodes
    const siteNodes: Node<SiteNodeData>[] = sites
      .filter(site => {
        if (!filters.showActive && site.status === 'active') return false
        if (!filters.showPending && site.status === 'pending') return false
        if (!filters.showMaintenance && site.status === 'maintenance') return false
        if (!filters.showDecommissioned && site.status === 'decommissioned') return false
        if (filters.locations.length > 0 && !filters.locations.includes(site.location)) return false
        return true
      })
      .map(site => ({
        id: site.id,
        type: 'siteNode',
        position: { x: 0, y: 0 }, // Will be positioned by layout
        data: {
          id: site.id,
          name: site.name,
          location: site.location,
          status: site.status as any,
          deviceModel: site.deviceModel,
          connectionCount: site.connectionCount,
        },
      }))

    // 2. Create connection endpoint nodes
    const connectionEndpointNodes: Node<ConnectionEndpointData>[] = []
    fibers
      .filter(fiber => {
        // Only DIA and DZX create endpoint nodes
        if (fiber.type !== 'dia' && fiber.type !== 'dzx') return false
        
        // Type filters - if disabled, exclude this type
        if (!filters.showDia && fiber.type === 'dia') return false
        if (!filters.showDzx && fiber.type === 'dzx') return false
        
        // Status filters - if disabled, exclude this status
        if (!filters.showActive && fiber.status === 'active') return false
        if (!filters.showPending && fiber.status === 'pending') return false
        if (!filters.showMaintenance && fiber.status === 'maintenance') return false
        if (!filters.showDecommissioned && fiber.status === 'decommissioned') return false
        
        // Provider filter
        if (filters.providers.length > 0 && !filters.providers.includes(fiber.provider)) return false
        
        return true
      })
      .forEach(fiber => {
        fiber.endpoints?.forEach((endpointData, endpointIndex) => {
          const endpointSiteId = endpointData as string
          const connectedSite = siteNodes.find(siteNode => siteNode.id === endpointSiteId)
          
          if (connectedSite) {
            connectionEndpointNodes.push({
              id: `endpoint-${fiber.id}-${endpointIndex}`,
              type: 'connectionEndpoint',
              position: { x: 0, y: 0 }, // Will be positioned by layout
              data: {
                id: fiber.id,
                type: fiber.type as 'dia' | 'dzx',
                name: fiber.name,
                description: fiber.name || `${fiber.bandwidth} ${fiber.type.toUpperCase()}`,
                provider: fiber.provider,
                bandwidth: fiber.bandwidth,
                status: fiber.status as any,
                connectedSiteId: endpointSiteId,
                connectedSiteName: connectedSite.data.name,
              },
            })
          }
        })
      })

    // 3. Combine all nodes and apply layout
    const allNodes = [...siteNodes, ...connectionEndpointNodes]
    
    // 4. Create edges
    const allEdges: Edge<FiberEdgeData | undefined>[] = []
    fibers
      .filter(fiber => {
        // Type filters - if disabled, exclude this type
        if (!filters.showDia && fiber.type === 'dia') return false
        if (!filters.showWave && fiber.type === 'wave') return false
        if (!filters.showDzx && fiber.type === 'dzx') return false
        
        // Status filters - if disabled, exclude this status
        if (!filters.showActive && fiber.status === 'active') return false
        if (!filters.showPending && fiber.status === 'pending') return false
        if (!filters.showMaintenance && fiber.status === 'maintenance') return false
        if (!filters.showDecommissioned && fiber.status === 'decommissioned') return false
        
        // Provider filter
        if (filters.providers.length > 0 && !filters.providers.includes(fiber.provider)) return false
        
        return true
      })
      .forEach(fiber => {
        if (fiber.type === 'wave') {
          // Point-to-point connections
          if (fiber.endpoints && fiber.endpoints.length >= 2) {
            for (let i = 0; i < fiber.endpoints.length; i++) {
              for (let j = i + 1; j < fiber.endpoints.length; j++) {
                const sourceSiteId = fiber.endpoints[i] as string
                const targetSiteId = fiber.endpoints[j] as string
                
                const sourceExists = siteNodes.some(node => node.id === sourceSiteId)
                const targetExists = siteNodes.some(node => node.id === targetSiteId)
                
                if (sourceExists && targetExists) {
                  allEdges.push({
                    id: `${fiber.id}-${i}-${j}`,
                    type: 'fiberEdge',
                    source: sourceSiteId,
                    target: targetSiteId,
                    data: {
                      id: fiber.id,
                      name: fiber.name,
                      type: fiber.type as any,
                      provider: fiber.provider,
                      bandwidth: fiber.bandwidth,
                      status: fiber.status as any,
                    },
                  })
                }
              }
            }
          }
        } else if (fiber.type === 'dia' || fiber.type === 'dzx') {
          // Site to endpoint connections
          fiber.endpoints?.forEach((endpointData, endpointIndex) => {
            const endpointSiteId = endpointData as string
            const connectionEndpointId = `endpoint-${fiber.id}-${endpointIndex}`
            
            const siteExists = siteNodes.some(node => node.id === endpointSiteId)
            const endpointExists = connectionEndpointNodes.some(node => node.id === connectionEndpointId)
            
            if (siteExists && endpointExists) {
              allEdges.push({
                id: `${fiber.id}-site-to-endpoint-${endpointIndex}`,
                type: 'default',
                source: endpointSiteId,
                target: connectionEndpointId,
                style: {
                  stroke: fiber.type === 'dia' ? '#2563eb' : '#9333ea',
                  strokeWidth: 2,
                  strokeDasharray: fiber.status === 'active' ? 'none' : '5,5',
                },
                animated: fiber.status === 'active',
              })
            }
          })
        }
      })

    // 5. Apply layout algorithm (static for hierarchical/geographic, dynamic for force)
    let layoutedNodes: Node[]
    switch (layout) {
      case 'force':
        // Don't apply static layout for force - will be handled by animation
        layoutedNodes = allNodes.map((node, index) => ({
          ...node,
          position: {
            x: node.position?.x || 500 + Math.cos((index / allNodes.length) * 2 * Math.PI) * 250,
            y: node.position?.y || 350 + Math.sin((index / allNodes.length) * 2 * Math.PI) * 200,
          }
        }))
        break
      case 'hierarchical':
        layoutedNodes = applyHierarchicalLayout(allNodes)
        break
      case 'geographic':
        layoutedNodes = applyGeographicLayout(allNodes)
        break
      default:
        layoutedNodes = allNodes
    }

    // 6. Add dynamic handle positioning to edges based on node positions
    const edgesWithHandles = allEdges.map(edge => {
      const sourceNode = layoutedNodes.find(n => n.id === edge.source)
      const targetNode = layoutedNodes.find(n => n.id === edge.target)
      
      if (sourceNode && targetNode) {
        const sourceHandle = getOptimalHandlePosition(
          sourceNode.position.x,
          sourceNode.position.y,
          targetNode.position.x,
          targetNode.position.y
        )
        const targetHandle = getOptimalHandlePosition(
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
      
      return edge
    })

    // 7. Compute filter options
    const providers = [...new Set(fibers.map(f => f.provider))].sort()
    const locations = [...new Set(sites.map(s => s.location))].sort()

    return {
      nodes: layoutedNodes,
      edges: edgesWithHandles,
      availableProviders: providers,
      availableLocations: locations,
      shouldAnimateForce: layout === 'force',
    }
  }, [sitesData, fibersData, filters, layout]) // Only essential dependencies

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

    // Only start force simulation for force layout
    if (layout === 'force' && rfNodes.length > 0) {
      const result = createForceSimulation(rfNodes, rfEdges)
      if (!result) return

      const { simulation } = result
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
        setRfEdges(currentEdges =>
          currentEdges.map(edge => {
            const sourceNode: any = simNodes.find((n: any) => n.id === edge.source)
            const targetNode: any = simNodes.find((n: any) => n.id === edge.target)

            if (sourceNode && targetNode) {
              const sourceHandle = getOptimalHandlePosition(
                sourceNode.x || 0,
                sourceNode.y || 0,
                targetNode.x || 0,
                targetNode.y || 0
              )
              const targetHandle = getOptimalHandlePosition(
                targetNode.x || 0,
                targetNode.y || 0,
                sourceNode.x || 0,
                sourceNode.y || 0
              )

              return {
                ...edge,
                sourceHandle,
                targetHandle,
              }
            }

            return edge
          })
        )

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
    } else if (rfNodes.length > 0) {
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
            const sourceHandle = getOptimalHandlePosition(
              sourceNode.position.x,
              sourceNode.position.y,
              targetNode.position.x,
              targetNode.position.y
            )
            const targetHandle = getOptimalHandlePosition(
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

  return (
    <div className="flex h-screen bg-background">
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
            availableProviders={availableProviders}
            availableLocations={availableLocations}
            totalNodes={rfNodes.filter(n => n.type === 'siteNode').length}
            totalEdges={rfEdges.length}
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
                  <p className="font-semibold">{rfNodes.filter(n => n.type === 'siteNode').length}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Connections</p>
                  <p className="font-semibold">{rfEdges.length}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Active Sites</p>
                  <p className="font-semibold text-green-600">
                    {rfNodes.filter(n => n.type === 'siteNode' && n.data?.status === 'active').length}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Active Connections</p>
                  <p className="font-semibold text-green-600">
                    {rfEdges.filter(e => e.data?.status === 'active' || e.animated).length}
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
                  <Badge className={
                    selectedFiberData.type === 'wave' ? 'bg-green-100 text-green-700' :
                    selectedFiberData.type === 'dia' ? 'bg-blue-100 text-blue-700' :
                    'bg-purple-100 text-purple-700'
                  }>
                    {selectedFiberData.type.toUpperCase()}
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