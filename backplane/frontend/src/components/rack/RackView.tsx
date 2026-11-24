/**
 * RackView.tsx
 * Visual representation of equipment rack with patch panel, switches, other devices and connections
 * Non-interactive view for overview/documentation
 * Reuses existing PatchPanelGrid and SwitchPortPanel components
 */

import React, { useRef } from 'react';
import PatchPanelGrid from '../patchMatrix/PatchPanelGrid';
import SimplifiedSwitchPortPanel from './SimplifiedSwitchPortPanel';
import ConnectionCable from '../patchMatrix/ConnectionCable';
import { generateSitePortNames } from '../../../../shared/portUtils';
import { generateSwitchInterfaces } from '../../../../shared/constants';
import { siteSwitch } from '../../utils/devices'
import { GenericDevice, devicePortPositions, fit, type DeviceBox } from './GenericDevice'
import type { SiteDevice } from '../../types'

interface RackViewProps {
  site: any;
  connections: any[];
  rackHeight?: number; // Optional override, otherwise auto-detected from site metadata
}

const RackView: React.FC<RackViewProps> = ({
  site,
  connections,
  rackHeight: rackHeightProp
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  
  // Auto-detect rack height from site metadata if not explicitly provided
  // Supports: "42 U", "24U", "44U", etc.
  const autoDetectRackHeight = (): number => {
    const rackDimensions = site.metadata?.rack_dimensions?.height || '';
    const match = rackDimensions.match(/(\d+)\s*U/i);
    return match ? parseInt(match[1], 10) : 42; // Default to 42U if not found
  };
  
  const rackHeight = rackHeightProp || autoDetectRackHeight();
  
  // Extract rack positions from site metadata
  const patchPanelRackUnit = parseInt(site.metadata.patch_panel.rack_unit) || 46;
  
  // SVG dimensions - composite layout optimized for A4 ratio (210mm x 297mm ≈ 1:1.414)
  const ruHeight = 38; // Each RU is 38px tall (1.8x larger for visibility and proper equipment fit)
  const rackRailWidth = 60; // Rack rails width (increased)
  const rackEquipmentWidth = 440; // Equipment area in rack (much larger)
  const rackTotalWidth = rackEquipmentWidth + (rackRailWidth * 2); // Total rack width
  const rackHeight_px = rackHeight * ruHeight;
  
  // Left padding for RU labels outside the rack - MINIMAL
  const leftPadding = 50; // Space for larger RU labels
  
  // Right side enlarged views
  const enlargedViewX = leftPadding + rackTotalWidth + 100; // Gap for clarity (increased for breathing room)
  const enlargedScale = 1.32; // Scale for enlarged equipment views (increased by 20% for better readability)
  
  // Total canvas dimensions - optimized for A4 ratio with proper spacing
  
  // Set MINIMUM canvas height to accommodate enlarged views regardless of rack size
  // This ensures half-racks and quarter-racks don't cut off the enlarged equipment views
  const minCanvasHeight = 1600; // Minimum height to fit all enlarged views
  // Every switch with its model's port layout (no ports of its own) is drawn as a switch faceplate, in the rack at its
  // unit and enlarged on the right. The first one keeps the legacy defaults: unit 1 if it has none, and the
  // connections that name no device. Other devices are boxes: in the rack at their unit, or in a tray under it.
  const mainSwitch = siteSwitch(site);
  const unitOf = (d: SiteDevice) => parseInt(d.rack_unit ?? '') || 0;
  const switches: SiteDevice[] = (site.devices ?? []).filter((d: SiteDevice) => d.kind === 'switch' && !d.ports?.length
    && (d.id === mainSwitch?.id || unitOf(d) > 0));
  const switchUnit = (d: SiteDevice) => unitOf(d) || 1;
  const isSwitchDrawn = (deviceId: string | undefined) => switches.some(d => d.id === deviceId);
  const otherDevices: SiteDevice[] = (site.devices ?? []).filter((d: SiteDevice) => !isSwitchDrawn(d.id))
    .map((d: SiteDevice) => d.ports || d.kind !== 'switch' ? d
      : { ...d, ports: generateSwitchInterfaces((d.model || 'Arista 7280CR3A-32S') as any).map(label => ({ id: label, label })) });
  /** The switch a connection ends on, if it's drawn as one: the one it names, or the first for those naming none. */
  const switchOf = (conn: any): SiteDevice | undefined => conn.device_id ? switches.find(d => d.id === conn.device_id) : (isSwitchDrawn(mainSwitch?.id) ? mainSwitch : undefined);
  const trayDevices = otherDevices.filter(d => !unitOf(d));
  const trayHeight = trayDevices.length ? 50 + Math.ceil(trayDevices.length / 2) * 80 : 0;
  // The equipment card lists each switch on two lines; the enlarged views below it move down as it grows.
  const switchLinesHeight = Math.max(1, switches.length) * 54;
  const infoCardHeight = Math.max(280, 125 + switchLinesHeight + 95);
  const shift = infoCardHeight - 280;
  const enlargedSwitchY = (i: number) => 1080 + shift + i * 260;
  const totalHeight = Math.max(rackHeight_px + 100 + trayHeight, minCanvasHeight + shift + Math.max(0, switches.length - 1) * 260);
  
  // Rack X offset (after left padding)
  const rackX = leftPadding;
  
  // Calculate Y positions (bottom-up, RU 1 at bottom)
  const rackStartY = 10; // MINIMAL top margin - anchor to top
  const getRUYPosition = (ruNumber: number): number => {
    // Flip the calculation: higher RU numbers should be at top (lower Y)
    return rackStartY + (rackHeight - ruNumber) * ruHeight; // RU1 at bottom, RU42 at top
  };
  
  // Patch panel is 2RU, switch is 1RU
  const patchPanelRUHeight = 2;
  // const switchRUHeight = 1; // Not used currently, commenting out to avoid lint warning
  
  const patchPanelY = getRUYPosition(patchPanelRackUnit);
  
  // Build patch panel data structure for PatchPanelGrid
  // Use generateSitePortNames to respect port naming strategy (pair, custom, etc.)
  const portNames = site.metadata.patch_panel.portNames || 
    generateSitePortNames(site.metadata.patch_panel);
  
  // Determine if we have long custom names (matches PatchPanelGrid.tsx)
  const maxNameLength = Math.max(...portNames.map((name: string) => {
    const pairMatch = name.match(/\(([^)]+)\)/);
    const checkName = pairMatch ? pairMatch[1] : name;
    return checkName.length;
  }));
  const hasLongNames = maxNameLength > 15;
  // PatchPanelGrid spreads few ports with long names wide (beyond 840); the panel in the rack is scaled to fit.
  const patchPanelWidth = portNames.length <= 6 && hasLongNames ? portNames.length * 220 + 160 : 840;
  const totalWidth = leftPadding + rackTotalWidth + 100 + Math.max(840 * enlargedScale + 380, patchPanelWidth * enlargedScale + 40); // Room for the legend, or a wide panel's enlarged view
  
  const patchPanelData = {
    type: (site.metadata.patch_panel.max_ports <= 24 ? '24-port' : '48-port') as '24-port' | '48-port',
    portNames: portNames,
    ports: portNames.reduce((acc: any, portName: string) => {
      // Check if this port is assigned (has a connection)
      const isAssigned = connections.some(conn => conn.patch_panel_port === portName);
      acc[portName] = {
        portName,
        status: isAssigned ? 'assigned' as const : 'available' as const,
        assignment: isAssigned ? { connected: true } : null
      };
      return acc;
    }, {})
  };
  
  // Each switch's ports for SimplifiedSwitchPortPanel: the legacy switch_ports for the first switch if the site has
  // them, else generated from the switch's model; marked assigned where a connection ends on that switch.
  const switchPortsFor = (sw: SiteDevice) => {
  let baseSwitchPorts = (sw.id === mainSwitch?.id && site.patch_matrix?.switch_ports) || {};
  
  // Check if we need to generate switch ports
  if (Object.keys(baseSwitchPorts).length === 0) {
        const interfaces = generateSwitchInterfaces((sw.model || 'Arista 7280CR3A-32S') as any);
    
    // Create switch ports structure
    baseSwitchPorts = interfaces.reduce((acc: any, interfaceName: string, idx: number) => {
      // Handle Management1 specially
      if (interfaceName === 'Management1') {
        acc[interfaceName] = {
          portNumber: 'mgmt',
          interface: interfaceName,
          group: 'management',
          maxSpeed: '1G',
          breakoutCapable: false,
          status: 'available'
        };
      } else {
        // Extract port number from interface (e.g., "Ethernet1/1" -> 1)
        const match = interfaceName.match(/Ethernet(\d+)/);
        const portNumber = match ? parseInt(match[1], 10) : idx + 1;
        
        acc[interfaceName] = {
          portNumber: portNumber,
          interface: interfaceName,
          group: portNumber <= 16 ? 'group1' : 'group2', // Simple grouping
          maxSpeed: '100G',
          breakoutCapable: true,
          status: 'available'
        };
      }
      return acc;
    }, {});
  }
  
  // Update status based on connections (same as we do for patch panel)
  const switchPortsData = Object.keys(baseSwitchPorts).reduce((acc: any, interfaceName: string) => {
    const port = baseSwitchPorts[interfaceName];
    const isAssigned = connections.some((conn: any) => conn.switch_interface === interfaceName && switchOf(conn)?.id === sw.id);
    
    acc[interfaceName] = {
      ...port,
      status: isAssigned ? 'assigned' : 'available',
      assignment: isAssigned ? { connected: true } : null
    };
    return acc;
  }, {});
  
  return switchPortsData;
  };
  const portsBySwitch: Record<string, any> = Object.fromEntries(switches.map(sw => [sw.id, switchPortsFor(sw)]));

  // RACK MINIATURE POSITION HELPERS
  // Helper to calculate rack miniature positions - using the parametric functions for consistency
  const getRackPatchPortPosition = (portName: string): { x: number; y: number } => {
    const miniScale = rackEquipmentWidth / patchPanelWidth;
    return calculatePatchPortPosition(portName, rackX + rackRailWidth, patchPanelY, miniScale);
  };
  
  // In the rack a switch fills its one unit: its name on the left, its faceplate scaled to the unit's height on the right.
  const rackSwitchScale = (ruHeight - 6) / 120;
  const rackSwitchWidth = 840 * rackSwitchScale;
  const rackSwitchX = rackX + rackRailWidth + rackEquipmentWidth - rackSwitchWidth - 6;
  const rackSwitchY = (sw: SiteDevice) => getRUYPosition(switchUnit(sw)) + 3;
  const getRackSwitchPortPosition = (sw: SiteDevice, interfaceName: string): { x: number; y: number } => {
    return calculateSwitchPortPositionByInterface(interfaceName, rackSwitchX, rackSwitchY(sw), rackSwitchScale);
  };

  // PARAMETRIC POSITION CALCULATION HELPERS
  // These calculate port positions for any scaled/transformed component
  // Can be reused in other views by passing appropriate baseX, baseY, scale parameters
  
  /**
   * Calculate patch panel port position with parametric base position and scale
   * @param portName - Name of the port
   * @param baseX - Base X coordinate of the component's transform
   * @param baseY - Base Y coordinate of the component's transform
   * @param scale - Scale factor applied to the component
   * @returns {x, y} position of the port center
   */
  const calculatePatchPortPosition = (
    portName: string, 
    baseX: number, 
    baseY: number, 
    scale: number
  ): { x: number; y: number } => {
    const portIndex = portNames.indexOf(portName);
    if (portIndex === -1) {
      console.warn('Patch port not found:', portName, 'Available ports:', portNames.slice(0, 3));
      return { x: 0, y: 0 };
    }
    
    const portCount = portNames.length;
    // Match PatchPanelGrid.tsx logic:
    // For 1-6 ports with LONG names: single row, extra wide spacing (use actual count)
    // For 1-12 ports with SHORT names: single row, standard spacing (use actual count, max 12)
    // For 13-24 ports: single row of 12 per row (compact)
    // For 25-48 ports: two rows of 24 each (very compact)
    const portsPerRow = (portCount <= 6 && hasLongNames) 
      ? portCount  // Wide layout: use actual count for proper positioning
      : (portCount <= 12) 
        ? Math.min(portCount, 12)  // Standard layout: use actual count up to 12
        : (portCount <= 24) 
          ? 12  // Medium layout: 12 per row
          : 24; // Large layout: 24 per row
    const row = Math.floor(portIndex / portsPerRow);
    const col = portIndex % portsPerRow;
    
    // Dynamic spacing based on port count and name length (matches PatchPanelGrid.tsx)
    // Few ports with long names: 220px (extra wide for long labels)
    // Few ports with short names: 100px (comfortable spacing)
    // Standard 7-12 ports: 66px 
    // Compact 13-24 ports (using 12 per row): 66px
    // Very compact 25+ ports (using 24 per row): 33px
    const horizontalSpacing = (portCount <= 6 && hasLongNames) 
      ? 220  // Wide spacing for long names
      : (portsPerRow <= 6) 
        ? 100  // Comfortable spacing for few ports with short names
        : (portsPerRow <= 12) 
          ? 66  // Standard spacing
          : 33; // Compact spacing
    
    // Extra left padding for small port counts with long labels (80 vs 40)
    const leftPadding = (portCount <= 6 && hasLongNames) ? 80 : 40;
    
    // Port grid starts at translate(leftPadding, 40) inside PatchPanelGrid
    // Each port is 30px wide/tall, centered at +15
    const portLocalX = leftPadding + (col * horizontalSpacing) + 15;
    const portLocalY = 40 + (row * 65) + 15; // Y offset increased from 30 to 40 for better centering
    
    return {
      x: baseX + (portLocalX * scale),
      y: baseY + (portLocalY * scale)
    };
  };
  
  /**
   * Calculate switch port position by interface name with parametric base position and scale
   * @param interfaceStr - Interface name (e.g., "Ethernet1/1" or "Management1")
   * @param baseX - Base X coordinate of the component's transform
   * @param baseY - Base Y coordinate of the component's transform
   * @param scale - Scale factor applied to the component
   * @returns {x, y} position of the port center
   */
  const calculateSwitchPortPositionByInterface = (
    interfaceStr: string,
    baseX: number,
    baseY: number,
    scale: number
  ): { x: number; y: number } => {
    if (interfaceStr === 'Management1') {
      // Management port: SimplifiedSwitchPortPanel has it at translate(776, 24) in port grid
      // Port grid itself is at translate(24, 24), so absolute: translate(24, 24) then translate(776, 24)
      // Port is 32x40, center at +16, +20
      const portLocalX = 24 + 776 + 16;
      const portLocalY = 24 + 24 + 20;
      
      return {
        x: baseX + (portLocalX * scale),
        y: baseY + (portLocalY * scale)
      };
    }
    
    // Parse Ethernet interface (format: "Ethernet1/1", "Ethernet 1/1", "Ethernet2/1", etc.)
    // Handle both with and without space
    const match = interfaceStr.match(/Ethernet\s*(\d+)/);
    if (!match) {
      console.warn('Could not parse switch interface:', interfaceStr);
      return { x: 0, y: 0 };
    }
    
    const portNumber = parseInt(match[1], 10);
    
    // Physical layout in SimplifiedSwitchPortPanel:
    // Port grid at translate(24, 24)
    // Odd ports (1,3,5...) on top row (row=0), even ports (2,4,6...) on bottom row (row=1)
    // Ports are 48px apart horizontally
    const row = (portNumber % 2 === 0) ? 1 : 0;
    const col = Math.floor((portNumber - 1) / 2);
    
    // Port is 40px wide/tall, centered at +20
    const portLocalX = 24 + (col * 48) + 20;
    const portLocalY = 24 + (row * 48) + 20;
    
    return {
      x: baseX + (portLocalX * scale),
      y: baseY + (portLocalY * scale)
    };
  };
  
  // Specific implementations for enlarged views in this rack visualization - using fixed Y positions
  const getEnlargedPatchPortPosition = (portName: string) => 
    calculatePatchPortPosition(portName, enlargedViewX, 500 + shift, enlargedScale);
  
  const getEnlargedSwitchPortPosition = (sw: SiteDevice, interfaceStr: string) =>
    calculateSwitchPortPositionByInterface(interfaceStr, enlargedViewX, enlargedSwitchY(switches.indexOf(sw)), enlargedScale);
  
  // The other devices' boxes and port positions, in the rack (or its tray) and, for converters, in the enlarged view
  // between the panel and the switch.
  const trayY = rackStartY + rackHeight_px + 40;
  const rackBoxes: Record<string, DeviceBox> = Object.fromEntries(otherDevices.map(d => {
    if (unitOf(d)) return [d.id, { x: rackX + rackRailWidth + 4, y: getRUYPosition(unitOf(d)) + 3, width: rackEquipmentWidth - 8, height: ruHeight - 6 }];
    const i = trayDevices.indexOf(d);
    return [d.id, { x: rackX + (i % 2) * (rackTotalWidth / 2), y: trayY + 30 + Math.floor(i / 2) * 80, width: rackTotalWidth / 2 - 10, height: 60 }];
  }));
  const enlargedConverters = otherDevices.filter(d => d.kind === 'converter');
  const enlargedBoxes: Record<string, DeviceBox> = Object.fromEntries(enlargedConverters.map((d, i) => {
    const width = 260, gap = (840 * enlargedScale - enlargedConverters.length * width) / (enlargedConverters.length + 1);
    return [d.id, { x: enlargedViewX + gap + i * (width + gap), y: 870 + shift, width, height: 80 }];
  }));
  const usedPorts = (deviceId: string) => new Set<string>(connections.flatMap((c: any) => [
    ...(c.device_id === deviceId ? [c.switch_interface] : []),
    ...(c.via?.device_id === deviceId ? [c.via.in_port, c.via.out_port] : []),
  ]));
  /** A connection's cable, hop by hop: panel → converter → device, from the panel position to its device's port. */
  const cableHops = (conn: any, panelPos: { x: number; y: number }, switchPos: (sw: SiteDevice, iface: string) => { x: number; y: number }, boxes: Record<string, DeviceBox>) => {
    const port = (deviceId: string, label: string) => {
      const device = otherDevices.find(d => d.id === deviceId);
      return device && boxes[deviceId] ? devicePortPositions(device, boxes[deviceId]!)[label] : undefined;
    };
    const sw = switchOf(conn);
    const end = sw ? switchPos(sw, conn.switch_interface) : conn.device_id ? port(conn.device_id, conn.switch_interface) : undefined;
    if (!end) return [];
    if (!conn.via) return [[panelPos, end]];
    const into = port(conn.via.device_id, conn.via.in_port), out = port(conn.via.device_id, conn.via.out_port);
    return into && out ? [[panelPos, into], [out, end]] : [];
  };

  // Generate PNG blob (for programmatic use)
  const generatePNGBlob = (): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      if (!svgRef.current) {
        reject(new Error('SVG ref not available'));
        return;
      }
      
      const svg = svgRef.current;
      const svgData = new XMLSerializer().serializeToString(svg);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      
      canvas.width = totalWidth * 2;
      canvas.height = totalHeight * 2;
      
      const img = new Image();
      const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      
      img.onload = () => {
        if (ctx) {
          ctx.fillStyle = '#f9fafb';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          
          canvas.toBlob((pngBlob) => {
            URL.revokeObjectURL(url);
            if (pngBlob) {
              resolve(pngBlob);
            } else {
              reject(new Error('Failed to generate PNG blob'));
            }
          });
        } else {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas context not available'));
        }
      };
      
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to load SVG image'));
      };
      
      img.src = url;
    });
  };
  
  // Export as PNG (download)
  const exportAsPNG = async () => {
    try {
      const blob = await generatePNGBlob();
      const pngUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = `rack-view-${site.id}-${new Date().toISOString().slice(0, 10)}.png`;
      link.href = pngUrl;
      link.click();
      URL.revokeObjectURL(pngUrl);
    } catch (error) {
      console.error('Failed to export PNG:', error);
    }
  };
  
  // Dummy handlers for non-interactive components
  const noopDragOver = (e: React.DragEvent) => e.preventDefault();
  const noopDrop = (e: React.DragEvent) => e.preventDefault();
  
  return (
    <div className="relative w-full border border-gray-300 rounded-lg bg-gray-50 p-4">
      {/* Export button */}
      <div className="absolute top-4 right-4 z-10">
        <button
          onClick={exportAsPNG}
          className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-sm font-medium shadow-lg flex items-center gap-2"
          title="Export rack view as PNG"
        >
          📷 Export PNG
        </button>
      </div>
      
      <svg
        ref={svgRef}
        width={totalWidth}
        height={totalHeight}
        viewBox={`0 0 ${totalWidth} ${totalHeight}`}
        preserveAspectRatio="xMinYMin meet"
        style={{ display: 'block', width: '100%', height: 'auto' }}
      >
        <defs>
          {/* Rail pattern */}
          <pattern id="rackHoles" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="10" cy="10" r="3" fill="#475569" />
          </pattern>
        </defs>
        
        {/* Site Title - Right side, anchored to top - VERY LARGE for export */}
        <text
          x={enlargedViewX - 20}
          y={40}
          textAnchor="start"
          className="fill-gray-900"
          style={{ fontSize: '48px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
        >
          {site.metadata.location}
        </text>
        
        <text
          x={enlargedViewX - 20}
          y={75}
          textAnchor="start"
          className="fill-gray-600"
          style={{ fontSize: '26px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
        >
          {rackHeight}U Cabinet
          {rackHeight <= 12 ? ' (Quarter-Rack)' : rackHeight <= 24 ? ' (Half-Rack)' : ''}
          {' • '}Rack Location: {site.metadata.rack_location}
        </text>
        
        {/* Facility info */}
        <text
          x={enlargedViewX - 20}
          y={105}
          textAnchor="start"
          className="fill-gray-500"
          style={{ fontSize: '20px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
        >
          {site.facility?.provider && `${site.facility.provider} • `}
          Cage {site.facility?.cage_info?.cage_number}, Cabinet {site.facility?.cage_info?.cabinet_number}
        </text>
        
        {/* RACK SECTION - Left side */}
        {/* Equipment area background */}
        <rect
          x={rackX + rackRailWidth}
          y={rackStartY}
          width={rackEquipmentWidth}
          height={rackHeight_px}
          fill="#f3f4f6"
          stroke="#9ca3af"
          strokeWidth="1"
        />
        
        {/* Left rail */}
        <rect
          x={rackX}
          y={rackStartY}
          width={rackRailWidth}
          height={rackHeight_px}
          fill="url(#rackHoles)"
          stroke="#334155"
          strokeWidth="2"
        />
        
        {/* Right rail */}
        <rect
          x={rackX + rackTotalWidth - rackRailWidth}
          y={rackStartY}
          width={rackRailWidth}
          height={rackHeight_px}
          fill="url(#rackHoles)"
          stroke="#334155"
          strokeWidth="2"
        />
        
        {/* RU markers - LEFT SIDE labels (bottom-up numbering) */}
        {Array.from({ length: rackHeight }, (_, i) => i + 1).map(ru => {
          const y = getRUYPosition(ru);
          const isKeyRU = ru % 5 === 0 || ru === 1;
          const isEquipmentRU = switches.some(sw => switchUnit(sw) === ru) || ru === patchPanelRackUnit;
          
          return (
            <g key={`ru-marker-${ru}`}>
              {/* Tick mark */}
              {isKeyRU && (
                <line
                  x1={rackX - 5}
                  y1={y + ruHeight} // Bottom of RU
                  x2={rackX}
                  y2={y + ruHeight}
                  stroke="#64748b"
                  strokeWidth="2"
                />
              )}
              {/* RU label - TO THE LEFT OUTSIDE the rack */}
              <text
                x={rackX - 8} // Just to the left of the left rail
                y={y + (ruHeight / 2) + 5} // Center of RU
                textAnchor="end"
                className={isEquipmentRU ? "fill-blue-700" : "fill-gray-600"}
                style={{ 
                  fontSize: isEquipmentRU ? '20px' : (isKeyRU ? '17px' : '15px'), 
                  fontWeight: isEquipmentRU ? '700' : 'normal',
                  fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif'
                }}
              >
                {ru}U
              </text>
            </g>
          );
        })}
        
        {/* Miniature equipment representation in rack - actual components scaled down */}
        
        {/* Title above Patch Panel */}
        <text
          x={rackX + rackRailWidth + rackEquipmentWidth / 2}
          y={patchPanelY - 10}
          textAnchor="middle"
          className="fill-gray-900"
          style={{ fontSize: '19px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
        >
          Fiber Patch Panel
        </text>
        
        {/* Patch Panel - actual component without labels, scaled to fit RU */}
        <g transform={`translate(${rackX + rackRailWidth}, ${patchPanelY}) scale(${rackEquipmentWidth / patchPanelWidth})`}>
          <PatchPanelGrid
            x={0}
            y={0}
            patchPanel={{
              ...patchPanelData,
              hideLabels: true  // Special flag to hide port labels
            }}
            dragState={null}
            tempPatchAssignment={null}
            onDragOver={noopDragOver}
            onDrop={noopDrop}
            getPortPosition={() => ({ x: 0, y: 0 })}
          />
        </g>
        
        {/* Subtitle below Patch Panel */}
        <text
          x={rackX + rackRailWidth + rackEquipmentWidth / 2}
          y={patchPanelY + (patchPanelRUHeight * ruHeight) + 16}
          textAnchor="middle"
          className="fill-gray-600"
          style={{ fontSize: '16px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
        >
          {portNames.length}-PORT
        </text>
        
        {/* Each switch in its unit: hostname and model on the left, the actual component without labels on the right */}
        {switches.map(sw => (
          <g key={`rack-switch-${sw.id}`}>
            <rect x={rackX + rackRailWidth + 4} y={rackSwitchY(sw)} width={rackEquipmentWidth - 8} height={ruHeight - 6} rx={4}
              fill="#f8fafc" stroke="#475569" strokeWidth={1.5} />
            <text x={rackX + rackRailWidth + 12} y={rackSwitchY(sw) + 14} className="fill-gray-900"
              style={{ fontSize: '12px', fontWeight: 700, fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
              {fit(sw.hostname, rackEquipmentWidth - rackSwitchWidth - 30, 12, true)}
            </text>
            <text x={rackX + rackRailWidth + 12} y={rackSwitchY(sw) + 27} className="fill-gray-600"
              style={{ fontSize: '10px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
              {fit(sw.model || 'Arista 7280CR3A-32S', rackEquipmentWidth - rackSwitchWidth - 30, 10)}
            </text>
            <g transform={`translate(${rackSwitchX}, ${rackSwitchY(sw)}) scale(${rackSwitchScale})`}>
              <SimplifiedSwitchPortPanel
                x={0}
                y={0}
                switchPorts={portsBySwitch[sw.id]}
                hideLabels={true}  // Special flag to hide port labels
              />
            </g>
          </g>
        ))}
        
        {/* Subtitle removed from switch */}
        
        {/* Cable connections in rack miniatures - reusing ConnectionCable component */}
        {/* The site's other devices, in the rack and in the tray under it */}
        {trayDevices.length > 0 && (
          <text x={rackX} y={trayY + 16} className="fill-gray-700" style={{ fontSize: '17px', fontWeight: 700, fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            Not rack-mounted
          </text>
        )}
        {otherDevices.map(d => <GenericDevice key={d.id} device={d} box={rackBoxes[d.id]!} used={usedPorts(d.id)} portSize={unitOf(d) ? 12 : 14} />)}

        {connections.flatMap((conn: any, idx: number) => cableHops(conn, getRackPatchPortPosition(conn.patch_panel_port), getRackSwitchPortPosition, rackBoxes)
          .map(([start, end], hop) => (
            <ConnectionCable
              key={`rack-cable-${idx}-${hop}`}
              start={start!}
              end={end!}
              connectionType={conn.connection_type || 'dzx'}
              status={conn.status || 'planned'}
            />
          )))}
        
        {/* RIGHT SIDE - Text Information Section - VERY PROMINENT */}
        <g transform={`translate(${enlargedViewX - 20}, 140)`}>
          {/* Device Information Card */}
          <rect
            x="0"
            y="0"
            width="450"
            height={infoCardHeight}
            fill="white"
            stroke="#d1d5db"
            strokeWidth="2"
            rx="8"
          />
          
          <text x="25" y="50" className="fill-gray-900" style={{ fontSize: '34px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            Equipment Configuration
          </text>
          
          {/* Switch info: each switch's model, then its hostname and rack unit */}
          <text x="25" y="95" className="fill-gray-700" style={{ fontSize: '26px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            {switches.length > 1 ? 'Switches:' : 'Switch:'}
          </text>
          {switches.map((sw, i) => (
            <g key={`info-switch-${sw.id}`}>
              <text x="45" y={125 + i * 54} className="fill-gray-600" style={{ fontSize: '22px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
                {sw.model || 'Arista 7280CR3A-32S'}
              </text>
              <text x="45" y={152 + i * 54} className="fill-gray-600" style={{ fontSize: '22px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
                {sw.hostname} • <tspan className="fill-blue-700" style={{ fontWeight: 700 }}>Rack Unit: {switchUnit(sw)}U</tspan>
              </text>
            </g>
          ))}
          
          {/* Patch Panel info */}
          <text x="25" y={125 + switchLinesHeight + 14} className="fill-gray-700" style={{ fontSize: '26px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            Patch Panel:
          </text>
          <text x="45" y={125 + switchLinesHeight + 41} className="fill-gray-600" style={{ fontSize: '22px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            {portNames.length}-Port Fiber Panel
          </text>
          <text x="45" y={125 + switchLinesHeight + 68} className="fill-gray-600" style={{ fontSize: '22px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            Connector: {site.metadata.patch_panel.connector_type || 'LC/PC'} • RU: {patchPanelRackUnit}U
          </text>
        </g>
        
        {/* RIGHT SIDE - Enlarged Patch Panel View */}
        <g transform={`translate(${enlargedViewX}, ${500 + shift}) scale(${enlargedScale})`}>
          <PatchPanelGrid
            x={0}
            y={0}
            patchPanel={patchPanelData}
            dragState={null}
            tempPatchAssignment={null}
            onDragOver={noopDragOver}
            onDrop={noopDrop}
            getPortPosition={getEnlargedPatchPortPosition}
          />
          
          {/* Status label now rendered inside PatchPanelGrid */}
        </g>
        
        {/* Connection Status Legend - SAME HEIGHT AS EQUIPMENT CONFIG, RIGHT-ALIGNED */}
        <g transform={`translate(${enlargedViewX + (840 * enlargedScale) - 320}, 140)`}>
          {/* Legend Card */}
          <rect
            x="0"
            y="0"
            width="320"
            height={infoCardHeight}
            fill="white"
            stroke="#d1d5db"
            strokeWidth="2"
            rx="8"
          />
          
          <text x="25" y="50" className="fill-gray-900" style={{ fontSize: '34px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            Connection Status
          </text>
          
          {/* Installed - Green - Cable representation */}
          <line x1="25" y1="94" x2="63" y2="94" stroke="#22c55e" strokeWidth="8" strokeLinecap="round" />
          <text x="75" y="101" className="fill-gray-700" style={{ fontSize: '24px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            Installed
          </text>
          <text x="75" y="125" className="fill-gray-500" style={{ fontSize: '19px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            Existing Connections
          </text>
          
          {/* In Progress - Blue - Cable representation */}
          <line x1="25" y1="164" x2="63" y2="164" stroke="#3b82f6" strokeWidth="8" strokeLinecap="round" />
          <text x="75" y="171" className="fill-gray-700" style={{ fontSize: '24px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            In Progress
          </text>
          <text x="75" y="195" className="fill-gray-500" style={{ fontSize: '19px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            New Connections
          </text>
          
          {/* Planned - Gray - Cable representation */}
          <line x1="25" y1="234" x2="63" y2="234" stroke="#cbd5e1" strokeWidth="8" strokeLinecap="round" />
          <text x="75" y="241" className="fill-gray-700" style={{ fontSize: '24px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            Planned
          </text>
          <text x="75" y="265" className="fill-gray-500" style={{ fontSize: '19px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
            Future Connections
          </text>
        </g>
        
        {/* RIGHT SIDE - each switch enlarged, one under the other */}
        {switches.map((sw, i) => (
          <g key={`enlarged-switch-${sw.id}`} transform={`translate(${enlargedViewX}, ${enlargedSwitchY(i)}) scale(${enlargedScale})`}>
            <SimplifiedSwitchPortPanel
              x={0}
              y={0}
              switchPorts={portsBySwitch[sw.id]}
              title={switches.length > 1 ? `${sw.hostname} · ${sw.model || 'Arista 7280CR3A-32S'}` : sw.model || 'Arista 7280CR3A-32S'}
            />
          </g>
        ))}
        
        {/* Connection Cables - render between ENLARGED views */}
        {/* Converters between the enlarged panel and switch; connections to other devices show in the rack */}
        {enlargedConverters.map(d => <GenericDevice key={d.id} device={d} box={enlargedBoxes[d.id]!} used={usedPorts(d.id)} portSize={20} />)}
        {connections.flatMap((conn: any, idx: number) => cableHops(conn, getEnlargedPatchPortPosition(conn.patch_panel_port), getEnlargedSwitchPortPosition, enlargedBoxes)
          .map(([start, end], hop) => (
            <ConnectionCable
              key={`enlarged-cable-${idx}-${hop}`}
              start={start!}
              end={end!}
              connectionType={conn.connection_type}
              status={conn.status || 'planned'}
            />
          )))}
      </svg>
    </div>
  );
};

export default RackView;

