/**
 * InteractivePatchMatrix.tsx
 * SVG-based visual patch matrix combining patch panel and switch
 */

import React from 'react';
import PatchPanelGrid from './PatchPanelGrid';
import SwitchPortPanel from './SwitchPortPanel';
import ConnectionCable from './ConnectionCable';
import PortAssignmentDialog, { type AssignmentDetails } from './PortAssignmentDialog';

interface InteractivePatchMatrixProps {
  patchPanel: any;
  switchPorts: any;
  dragState: any;
  onPatchPanelDrop: (fiberId: string, portName: string) => void;
  onSwitchPortDrop: (fiberId: string, portName: string, switchInterface: string, details: AssignmentDetails) => void;
  connections: any[];
  allFibers: any[]; // Need fiber list to get fiber info
}

const InteractivePatchMatrix: React.FC<InteractivePatchMatrixProps> = ({
  patchPanel,
  switchPorts,
  dragState,
  onPatchPanelDrop,
  onSwitchPortDrop,
  connections,
  allFibers
}) => {
  const svgRef = React.useRef<SVGSVGElement>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [tempPatchAssignment, setTempPatchAssignment] = React.useState<{
    fiberId: string;
    patchPort: string;
  } | null>(null);
  
  // Mouse position for cable preview during phase 2
  const [mousePos, setMousePos] = React.useState<{ x: number; y: number } | null>(null);
  
  // Dialog state for port assignment confirmation
  const [dialogState, setDialogState] = React.useState<{
    isOpen: boolean;
    switchPort: string | number | null;
  }>({
    isOpen: false,
    switchPort: null
  });
  
  // Zoom and pan state
  const [viewBox, setViewBox] = React.useState({ x: 0, y: 0, width: 960, height: 560 }); // 80% of 1200x700
  const [isPanning, setIsPanning] = React.useState(false);
  const [panStart, setPanStart] = React.useState({ x: 0, y: 0 });
  
  // Calculate SVG dimensions based on port count (matches PatchPanelGrid.tsx)
  const portCount = patchPanel.portNames.length;
  
  // Determine if we have long custom names (matches PatchPanelGrid.tsx)
  const maxNameLength = Math.max(...patchPanel.portNames.map((name: string) => {
    const pairMatch = name.match(/\(([^)]+)\)/);
    const checkName = pairMatch ? pairMatch[1] : name;
    return checkName.length;
  }));
  const hasLongNames = maxNameLength > 15;
  
  // Calculate panel width based on port count and name length
  const panelWidth = (portCount <= 6 && hasLongNames) ? (portCount * 220 + 160) : 840;
  const svgWidth = Math.max(panelWidth, 880) + 80;
  const svgHeight = 560; // 80% of 700
  
  // Position calculations - VERTICAL LAYOUT (scaled down 20%)
  const patchPanelPos = { x: 40, y: 60 }; // Adjusted for title above panel
  const switchPanelPos = { x: 40, y: 280 }; // 80% of 350 (below patch panel)
  
  // Get port position helpers
  const getPatchPortPosition = (portName: string): { x: number; y: number } => {
    const portIndex = patchPanel.portNames.indexOf(portName);
    if (portIndex === -1) return { x: 0, y: 0 };
    
    const portCount = patchPanel.portNames.length;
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
    
    return {
      x: patchPanelPos.x + leftPadding + (col * horizontalSpacing) + 15, // +15 to center of 30px port
      y: patchPanelPos.y + 40 + (row * 65) + 15  // Updated: 40 (port grid offset) + row spacing + center (increased from 30 to 40 for better centering)
    };
  };
  
  const getSwitchPortPosition = (portNumber: number | string): { x: number; y: number } => {
    if (portNumber === 'Management1') {
      // Management port is at translate(784, 24) within port grid at translate(24, 56)
      // Port is 32px wide, 40px tall, so center is at +16, +20
      return {
        x: switchPanelPos.x + 24 + 784 + 16, // Port grid X + Management X + center offset
        y: switchPanelPos.y + 56 + 24 + 20 // Port grid Y + Management Y + center offset
      };
    }
    
    const portNum = typeof portNumber === 'string' ? parseInt(portNumber, 10) : portNumber;
    // 2 rows: odd ports on top, even ports on bottom
    const row = (portNum % 2 === 0) ? 1 : 0;
    const col = Math.floor((portNum - 1) / 2);
    
    return {
      x: switchPanelPos.x + 24 + (col * 48) + 20, // +20 to center of 40px port
      y: switchPanelPos.y + 56 + (row * 48) + 20 // +20 to center of 40px port
    };
  };
  
  // Extract port number from interface string
  const extractPortNumber = (interfaceStr: string): number | string => {
    if (interfaceStr === 'Management1') return 'Management1';
    const match = interfaceStr.match(/(\d+)\/1$/);
    return match ? parseInt(match[1], 10) : 0;
  };
  
  // Zoom controls
  const handleZoomIn = () => {
    setViewBox(prev => ({
      x: prev.x + prev.width * 0.1,
      y: prev.y + prev.height * 0.1,
      width: prev.width * 0.8,
      height: prev.height * 0.8
    }));
  };
  
  const handleZoomOut = () => {
    setViewBox(prev => ({
      x: prev.x - prev.width * 0.125,
      y: prev.y - prev.height * 0.125,
      width: prev.width * 1.25,
      height: prev.height * 1.25
    }));
  };
  
  const handleResetView = () => {
    setViewBox({ x: 0, y: 0, width: svgWidth, height: svgHeight });
  };
  
  // Pan controls
  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button === 0 && e.altKey) { // Alt + Left click to pan
      setIsPanning(true);
      setPanStart({ x: e.clientX, y: e.clientY });
      e.preventDefault();
    }
  };
  
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    // Update mouse position for cable preview during phase 2
    if (dragState?.phase === 'patch-to-switch' && svgRef.current) {
      const svg = svgRef.current;
      const point = svg.createSVGPoint();
      point.x = e.clientX;
      point.y = e.clientY;
      const svgPoint = point.matrixTransform(svg.getScreenCTM()?.inverse());
      setMousePos({ x: svgPoint.x, y: svgPoint.y });
    }
    
    if (isPanning) {
      const dx = (e.clientX - panStart.x) * (viewBox.width / (containerRef.current?.clientWidth || 1));
      const dy = (e.clientY - panStart.y) * (viewBox.height / (containerRef.current?.clientHeight || 1));
      
      setViewBox(prev => ({
        ...prev,
        x: prev.x - dx,
        y: prev.y - dy
      }));
      
      setPanStart({ x: e.clientX, y: e.clientY });
    }
  };
  
  const handleMouseUp = () => {
    setIsPanning(false);
  };
  
  // Handle right-click to cancel Phase 2
  const handleContextMenu = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragState && dragState.phase === 'patch-to-switch') {
      e.preventDefault();
      // Cancel Phase 2, reset to idle
      setTempPatchAssignment(null);
      setMousePos(null);
      onPatchPanelDrop('', ''); // Signal to parent to reset drag state
    }
  };
  
  // Export SVG as PNG
  const exportAsPNG = () => {
    if (!svgRef.current) return;
    
    const svg = svgRef.current;
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    
    // Set canvas size to match SVG viewBox
    canvas.width = viewBox.width * 2; // 2x for better quality
    canvas.height = viewBox.height * 2;
    
    const img = new Image();
    const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    
    img.onload = () => {
      if (ctx) {
        // Fill white background
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        // Draw SVG
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        
        // Convert to PNG and download
        canvas.toBlob((blob) => {
          if (blob) {
            const pngUrl = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.download = `patch-matrix-${new Date().toISOString().slice(0, 10)}.png`;
            link.href = pngUrl;
            link.click();
            URL.revokeObjectURL(pngUrl);
          }
        });
      }
      URL.revokeObjectURL(url);
    };
    
    img.src = url;
  };
  
  // Drag and drop handlers
  const handleDragOver = (e: React.DragEvent, _target: { type: string; id: string }) => {
    e.preventDefault();
    e.stopPropagation();
  };
  
  const handleDrop = (e: React.DragEvent, target: { type: string; id: string }) => {
    e.preventDefault();
    e.stopPropagation();
    
    console.log('Drop event:', { target, dragState, tempPatchAssignment });
    
    if (!dragState || !dragState.fiberId) {
      console.warn('Drop ignored: no dragState or fiberId');
      return;
    }
    
    if (target.type === 'patch' && dragState.phase === 'fiber-to-patch') {
      // First phase: fiber to patch panel
      console.log('Phase 1: Dropping fiber on patch panel port', target.id);
      onPatchPanelDrop(dragState.fiberId, target.id);
      // Store temporary assignment for cable preview
      setTempPatchAssignment({
        fiberId: dragState.fiberId,
        patchPort: target.id
      });
    } else if (target.type === 'switch' && dragState.phase === 'patch-to-switch') {
      // Second phase: patch to switch - Now handled by onClick with dialog confirmation
      // Drop handler is disabled for phase 2, use click instead
      console.log('Phase 2: Drop detected, but assignment requires click confirmation');
    } else {
      console.warn('Drop ignored: phase mismatch', { 
        targetType: target.type, 
        currentPhase: dragState.phase 
      });
    }
  };
  
  return (
    <div ref={containerRef} className="relative w-full h-[700px] overflow-hidden border border-gray-200 rounded-lg bg-gray-50">
      {/* Zoom controls */}
      <div className="absolute top-4 right-4 z-10 flex flex-col gap-2 bg-white border border-gray-300 rounded-lg p-2 shadow-lg">
        <button
          onClick={handleZoomIn}
          className="px-3 py-2 bg-blue-500 text-white rounded hover:bg-blue-600 text-sm font-medium"
          title="Zoom In"
        >
          +
        </button>
        <button
          onClick={handleZoomOut}
          className="px-3 py-2 bg-blue-500 text-white rounded hover:bg-blue-600 text-sm font-medium"
          title="Zoom Out"
        >
          −
        </button>
        <button
          onClick={handleResetView}
          className="px-3 py-2 bg-gray-500 text-white rounded hover:bg-gray-600 text-xs font-medium"
          title="Reset View"
        >
          ⟲
        </button>
        <button
          onClick={exportAsPNG}
          className="px-3 py-2 bg-green-500 text-white rounded hover:bg-green-600 text-sm font-medium"
          title="Export as PNG"
        >
          📷
        </button>
      </div>
      
      {/* Pan instructions */}
      <div className="absolute bottom-4 left-4 z-10 bg-white border border-gray-300 rounded px-3 py-2 text-xs text-gray-600 shadow-lg max-w-xs">
        <strong>How to use:</strong> Drag fibers from the list above onto patch panel ports, then click a switch port. Alt+Drag to pan • +/− to zoom • Right-click to cancel • 📷 to export
      </div>
      
      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
        preserveAspectRatio="xMidYMid meet"
        className="cursor-move"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onContextMenu={handleContextMenu}
      >
        <defs>
          {/* Cable gradient */}
          <linearGradient id="cableGradient" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.8" />
            <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.8" />
          </linearGradient>
          
          {/* Glow filter for active drag */}
          <filter id="glow">
            <feGaussianBlur stdDeviation="2" result="coloredBlur"/>
            <feMerge>
              <feMergeNode in="coloredBlur"/>
              <feMergeNode in="SourceGraphic"/>
            </feMerge>
          </filter>
        </defs>
        
        {/* Patch Panel Grid */}
        <PatchPanelGrid
          x={patchPanelPos.x}
          y={patchPanelPos.y}
          patchPanel={patchPanel}
          dragState={dragState}
          tempPatchAssignment={tempPatchAssignment}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          getPortPosition={getPatchPortPosition}
        />
        
        {/* Switch Port Panel */}
        <SwitchPortPanel
          x={switchPanelPos.x}
          y={switchPanelPos.y}
          switchPorts={switchPorts}
          dragState={dragState}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onClick={(portNumber) => {
            // Handle click during phase 2 (patch-to-switch) - show confirmation dialog
            if (dragState && dragState.phase === 'patch-to-switch' && tempPatchAssignment) {
              console.log('🖱️ Switch port clicked during phase 2:', portNumber);
              setDialogState({ isOpen: true, switchPort: portNumber });
            }
          }}
          getPortPosition={getSwitchPortPosition}
        />
        
        {/* Connection Cables */}
        {connections.map((conn, idx) => {
          const patchPos = getPatchPortPosition(conn.patch_panel_port);
          const portNum = extractPortNumber(conn.switch_interface);
          const switchPos = getSwitchPortPosition(portNum);
          
          return (
            <ConnectionCable
              key={`cable-${idx}`}
              start={patchPos}
              end={switchPos}
              connectionType={conn.connection_type}
              status={conn.status}
            />
          );
        })}
        
        {/* Drag preview cable (during second phase) - grey shadow only */}
        {dragState && dragState.phase === 'patch-to-switch' && tempPatchAssignment && mousePos && (() => {
          const start = getPatchPortPosition(tempPatchAssignment.patchPort);
          const controlPointOffset = Math.abs(mousePos.x - start.x) * 0.3;
          const pathData = `M ${start.x} ${start.y} C ${start.x + controlPointOffset} ${start.y}, ${mousePos.x - controlPointOffset} ${mousePos.y}, ${mousePos.x} ${mousePos.y}`;
          
          return (
            <>
              {/* Grey shadow cable */}
              <path
                d={pathData}
                stroke="#9ca3af"
                strokeWidth="3"
                fill="none"
                strokeLinecap="round"
                strokeDasharray="8,4"
                opacity="0.5"
                className="pointer-events-none"
              />
            </>
          );
        })()}
        
        {/* Instructions - just white rectangle */}
        {dragState && dragState.phase === 'patch-to-switch' && (
          <g transform={`translate(50, ${svgHeight - 60})`}>
            <rect width="300" height="40" fill="white" stroke="#e5e7eb" strokeWidth="2" rx="6" />
          </g>
        )}
      </svg>
      
      {/* Port Assignment Confirmation Dialog */}
      {dialogState.isOpen && tempPatchAssignment && dialogState.switchPort !== null && (() => {
        const fiber = allFibers.find(f => f.id === tempPatchAssignment.fiberId);
        if (!fiber) return null;
        
        const switchInterface = dialogState.switchPort === 'Management1' 
          ? 'Management1' 
          : `Ethernet ${dialogState.switchPort}/1`;
        
        return (
          <PortAssignmentDialog
            isOpen={dialogState.isOpen}
            onClose={() => {
              setDialogState({ isOpen: false, switchPort: null });
            }}
            onConfirm={(details) => {
              onSwitchPortDrop(
                tempPatchAssignment.fiberId,
                tempPatchAssignment.patchPort,
                switchInterface,
                details
              );
              setTempPatchAssignment(null);
              setDialogState({ isOpen: false, switchPort: null });
            }}
            fiberInfo={{
              id: fiber.id,
              name: fiber.metadata?.name || fiber.id,
              type: fiber.metadata?.type || 'unknown',
              bandwidth: fiber.metadata?.bandwidth || 'Unknown'
            }}
            patchPort={tempPatchAssignment.patchPort}
            switchInterface={switchInterface}
          />
        );
      })()}
    </div>
  );
};

export default InteractivePatchMatrix;
