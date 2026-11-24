/**
 * PatchPanelGrid.tsx
 * Visual representation of patch panel with fiber optic ports
 * Supports both 24-port and 48-port configurations
 */

import React from 'react';

interface PatchPanelPort {
  portName: string;
  assignment?: any;
  status: 'available' | 'assigned' | 'delivered';
  /** A fiber delivered to this port but not patched (after a disconnect): the port isn't free for another fiber. */
  deliveredFiber?: string;
}

interface PatchPanelGridProps {
  x: number;
  y: number;
  patchPanel: {
    type: '24-port' | '48-port';
    portNames: string[];
    ports: Record<string, PatchPanelPort>;
    hideLabels?: boolean;  // Hide port labels for miniature view
  };
  dragState: any;
  tempPatchAssignment?: { fiberId: string; patchPort: string } | null;
  onDragOver: (e: React.DragEvent, target: { type: string; id: string }) => void;
  onDrop: (e: React.DragEvent, target: { type: string; id: string }) => void;
  getPortPosition: (portName: string) => { x: number; y: number };
}

const PatchPanelGrid: React.FC<PatchPanelGridProps> = ({
  x,
  y,
  patchPanel,
  dragState,
  tempPatchAssignment,
  onDragOver,
  onDrop,
}) => {
  const { portNames, ports, hideLabels = false } = patchPanel;
  const portCount = portNames.length;
  
  // Determine if we have long custom names by checking the actual port name lengths
  // Extract base names from pair notation like "Port 1 (X01/X02)" -> check "X01/X02" length
  const maxNameLength = Math.max(...portNames.map(name => {
    const pairMatch = name.match(/\(([^)]+)\)/); // Extract pair notation
    const checkName = pairMatch ? pairMatch[1] : name; // Use pair notation if exists, else full name
    return checkName.length;
  }));
  
  // Long names are > 15 characters (e.g., "MARSEILLE-FIBER-001" or "X01/X02/X03/X04")
  const hasLongNames = maxNameLength > 15;
  
  // Dynamic layout based on port count and name length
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
  const rows = Math.ceil(portCount / portsPerRow);
  
  // Calculate panel width based on port count, name length, and spacing
  // The same with or without labels: the rack view scales the miniature to the rack's width (its ports keep their places).
  const panelWidth = (portCount <= 6 && hasLongNames) 
    ? (portCount * 220 + 160)  // Wide spacing for few ports with long names
    : 840;  // Standard width for normal cases
  const panelHeight = 50 + (rows * 65); // More space for text labels (increased from 55 to 65)
  
  // Count assigned ports for status label
  const assignedCount = Object.values(ports).filter((p: any) => p.status === 'assigned').length;
  
  const getPortAppearance = (portName: string) => {
    const port = ports[portName];
    const isHovered = dragState?.hoveredPort === `patch-${portName}`;
    const isValidDrop = dragState?.phase === 'fiber-to-patch' && 
      dragState?.validPatchPorts?.includes(portName);
    const isSelectedForPhase2 = tempPatchAssignment?.patchPort === portName;
    
    let fill = port?.status === 'assigned' ? '#22c55e' : port?.status === 'delivered' ? '#f59e0b' : '#94a3b8';
    let stroke = '#475569';
    let strokeWidth = 1;
    let opacity = 1;
    let glow = false;
    
    // Super highlight for selected port during phase 2
    if (isSelectedForPhase2) {
      fill = '#3b82f6';
      stroke = '#1e40af';
      strokeWidth = 4;
      opacity = 1;
      glow = true;
    } else if (isValidDrop) {
      fill = '#60a5fa';
      stroke = '#2563eb';
      strokeWidth = isHovered ? 3 : 2;
      opacity = isHovered ? 1 : 0.9;
    } else if (dragState && dragState.phase === 'fiber-to-patch') {
      opacity = 0.4; // Dim when drag active but not valid drop target
    }
    
    return { fill, stroke, strokeWidth, opacity, glow };
  };
  
  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Panel label - ABOVE the chassis - only if not hiding labels */}
      {!hideLabels && (
        <text
          x={panelWidth / 2}
          y="-30"
          textAnchor="middle"
          className="fill-gray-900"
          style={{ fontSize: '18px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
        >
          Fiber Patch Panel
        </text>
      )}
      
      {/* Panel chassis */}
      <rect
        width={panelWidth}
        height={panelHeight}
        fill="white"
        stroke="#374151"
        strokeWidth="3"
        rx="8"
        className="drop-shadow-lg"
      />
      
      {/* Status label - BELOW panel - only if not hiding labels */}
      {!hideLabels && (
        <text
          x="0"
          y={panelHeight + 30}
          textAnchor="start"
          className="fill-gray-700"
          style={{ fontSize: '11px', fontWeight: '600', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
        >
          Status: {assignedCount} / {portCount} ports assigned
        </text>
      )}
      
      {/* Port grid - extra left padding for small port counts with long labels */}
      <g transform={`translate(${(portCount <= 6 && hasLongNames) ? 80 : 40}, 40)`}>
        {portNames.map((portName, idx) => {
          const row = Math.floor(idx / portsPerRow);
          const col = idx % portsPerRow;
          const appearance = getPortAppearance(portName);
          const port = ports[portName];
          
          // Dynamic horizontal spacing based on ports per row and name length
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
          const portX = col * horizontalSpacing;
          const portY = row * 65; // More vertical spacing for text labels (increased from 55 to 65)
          
          return (
            <g
              key={portName}
              transform={`translate(${portX}, ${portY})`}
              onDragOver={(e) => onDragOver(e, { type: 'patch', id: portName })}
              onDrop={(e) => onDrop(e, { type: 'patch', id: portName })}
              className="cursor-pointer"
            >
              {port?.status === 'delivered' && <title>{`${port.deliveredFiber} is delivered here, not patched`}</title>}
              {/* LC connector (dual port appearance) - 30x30 size (75% of 40x40 switch ports) */}
              <rect
                width="30"
                height="30"
                fill={appearance.fill}
                stroke={appearance.stroke}
                strokeWidth={appearance.strokeWidth}
                rx="3"
                opacity={appearance.opacity}
                className="transition-all duration-200"
                filter={appearance.glow ? 'url(#glowFilter)' : undefined}
              />
              
              {/* Divider line to show dual LC */}
              <line
                x1="15"
                y1="3"
                x2="15"
                y2="27"
                stroke={appearance.stroke}
                strokeWidth="1.5"
                opacity={appearance.opacity * 0.5}
              />
              
              {/* Port label - smart rendering for pair-based names - conditionally rendered */}
              {!hideLabels && (() => {
                // Check if this is a pair-based name like "Port 1 (X01/X02)" or "Fiber 1 (X01/X02)"
                const pairMatch = portName.match(/^(.+?)\s*\(([^)]+)\)$/);
                // Scale font sizes based on port density and name length
                // Few ports with long names: Larger fonts for readability
                // Compact panels (24 ports/row): Smaller fonts
                // Standard panels (12 ports/row): Medium fonts
                const isCompact = portsPerRow === 24;
                const isSpacious = (portCount <= 6 && hasLongNames);
                const mainFontSize = isSpacious ? '14px' : (isCompact ? '10px' : '16px');
                const pairFontSize = isSpacious ? '11px' : (isCompact ? '8px' : '13px');
                const singleFontSize = isSpacious ? '12px' : (isCompact ? '9px' : '16px');
                
                if (pairMatch) {
                  // Split into label and pair notation
                  const [, label, pairs] = pairMatch;
                  return (
                    <>
                      {/* Main label (e.g., "Port 1" or "Fiber 1") - Responsive sizing */}
                      <text
                        x="15"
                        y={isCompact ? "-12" : "-15"}
                        textAnchor="middle"
                        className="fill-gray-900 pointer-events-none"
                        style={{ fontSize: mainFontSize, fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
                      >
                        {label}
                      </text>
                      {/* Pair notation (e.g., "X01/X02") - Responsive sizing */}
                      <text
                        x="15"
                        y={isCompact ? "-3" : "-2"}
                        textAnchor="middle"
                        className="fill-gray-600 pointer-events-none"
                        style={{ fontSize: pairFontSize, fontWeight: '500', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
                      >
                        ({pairs})
                      </text>
                    </>
                  );
                } else {
                  // Standard single-line label - Responsive sizing
                  return (
                    <text
                      x="15"
                      y={isCompact ? "-6" : "-8"}
                      textAnchor="middle"
                      className="fill-gray-900 pointer-events-none"
                      style={{ fontSize: singleFontSize, fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
                    >
                      {portName}
                    </text>
                  );
                }
              })()}
              
              {/* Assignment indicator */}
              {port?.assignment && (
                <circle
                  cx="27"
                  cy="3"
                  r="3"
                  fill="#22c55e"
                  className="animate-pulse"
                />
              )}
              
              {/* Super highlight pulse for phase 2 selected port */}
              {appearance.glow && (
                <circle
                  cx="15"
                  cy="15"
                  r="20"
                  fill="none"
                  stroke="#3b82f6"
                  strokeWidth="2"
                  opacity="0.6"
                  className="animate-ping"
                />
              )}
            </g>
          );
        })}
      </g>
      
      {/* Status bar removed - now only appears outside/below the panel */}
    </g>
  );
};

export default PatchPanelGrid;
