/**
 * SwitchPortPanel.tsx
 * Visual representation of 7280CR3A-32S switch
 * 32 ports arranged in 4 rows of 8, color-coded by function
 */

import React from 'react';

interface SwitchPort {
  portNumber: number | 'mgmt';
  interface: string;
  group: string;
  maxSpeed: string;
  breakoutCapable: boolean;
  assignment?: any;
  status: string;
}

interface SwitchPortPanelProps {
  x: number;
  y: number;
  switchPorts: Record<string, SwitchPort>;
  dragState: any;
  onDragOver: (e: React.DragEvent, target: { type: string; id: string }) => void;
  onDrop: (e: React.DragEvent, target: { type: string; id: string }) => void;
  onClick?: (portNumber: number | string) => void;
  getPortPosition: (portNumber: number) => { x: number; y: number };
}

const SwitchPortPanel: React.FC<SwitchPortPanelProps> = ({
  x,
  y,
  switchPorts,
  dragState,
  onDragOver,
  onDrop,
  onClick,
}) => {
  const getPortColor = (portNumber: number | string, status: string): string => {
    // Assigned ports: vibrant green (pops out)
    if (status === 'assigned') return '#22c55e';
    
    // Unassigned ports: very muted colors (barely visible)
    if (typeof portNumber === 'string') return '#e5e7eb'; // Very light gray
    if (portNumber <= 4) return '#d1fae5'; // Very light emerald (backbone)
    if (portNumber <= 8) return '#dbeafe'; // Very light blue (DZX)
    if (portNumber <= 12) return '#fef3c7'; // Very light amber (DIA)
    if (portNumber <= 28) return '#ede9fe'; // Very light purple (service)
    return '#fee2e2'; // Very light red (future)
  };
  
  const getPortAppearance = (portNumber: number) => {
    const port = Object.values(switchPorts).find(p => p.portNumber === portNumber);
    const isHovered = dragState?.hoveredPort === `switch-${portNumber}`;
    const isValidDrop = dragState?.validDropZones?.includes(portNumber);
    
    let fill = port ? getPortColor(portNumber, port.status) : '#e2e8f0';
    let stroke = '#64748b';
    let strokeWidth = 2;
    let opacity = 1;
    
    if (isValidDrop) {
      stroke = '#2563eb';
      strokeWidth = isHovered ? 4 : 3;
      opacity = isHovered ? 1 : 0.8;
    } else if (dragState && dragState.phase === 'patch-to-switch') {
      opacity = 0.4; // Dim invalid ports during drag
    }
    
    return { fill, stroke, strokeWidth, opacity };
  };
  
  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Switch chassis background - 80% scale */}
      <rect
        width="840" // 80% of 1050
        height="160" // 80% of 200
        fill="white"
        stroke="#374151"
        strokeWidth="2.4" // 80% of 3
        rx="10" // 80% of 12
        className="drop-shadow-lg"
      />
      
      {/* Model label */}
      <text
        x="525"
        y="30"
        textAnchor="middle"
        className="fill-gray-800 text-base font-bold"
      >
        Arista 7280CR3A-32S
      </text>
      
      <text
        x="525"
        y="50"
        textAnchor="middle"
        className="fill-gray-600 text-xs"
      >
        32-Port 100G QSFP28 Switch + Management
      </text>
      
      {/* Port grid - 2 rows matching physical layout (80% scale) */}
      <g transform="translate(24, 56)">
        {Array.from({ length: 32 }, (_, i) => {
          const portNumber = i + 1;
          // Physical layout: odd ports on top row, even ports on bottom row
          const row = (portNumber % 2 === 0) ? 1 : 0;
          const col = Math.floor(i / 2);
          const appearance = getPortAppearance(portNumber);
          const port = Object.values(switchPorts).find(p => p.portNumber === portNumber);
          
          const portX = col * 48; // 80% of 60
          const portY = row * 48; // 80% of 60
          
          return (
            <g
              key={portNumber}
              transform={`translate(${portX}, ${portY})`}
              onDragOver={(e) => onDragOver(e, { type: 'switch', id: String(portNumber) })}
              onDrop={(e) => onDrop(e, { type: 'switch', id: String(portNumber) })}
              onClick={() => onClick && onClick(portNumber)}
              className="cursor-pointer"
              style={{ pointerEvents: 'all' }}
            >
              {/* QSFP port housing - 80% scale */}
              <rect
                width="40" // 80% of 50
                height="40" // 80% of 50
                fill={appearance.fill}
                stroke={appearance.stroke}
                strokeWidth={appearance.strokeWidth}
                rx="3" // 80% of 4
                opacity={appearance.opacity}
                className="transition-all duration-200"
              />
              
              {/* Port number */}
              <text
                x="20"
                y="16"
                textAnchor="middle"
                className="fill-gray-800 font-bold pointer-events-none"
                style={{ fontSize: '11px' }}
              >
                {portNumber}
              </text>
              
              {/* Interface label */}
              <text
                x="20"
                y="28"
                textAnchor="middle"
                className="fill-gray-600 pointer-events-none"
                style={{ fontSize: '8px', fontWeight: '500' }}
              >
                Eth{portNumber}/1
              </text>
              
              {/* Speed indicator */}
              {port?.maxSpeed && (
                <text
                  x="20"
                  y="38"
                  textAnchor="middle"
                  className="fill-gray-700 pointer-events-none"
                  style={{ fontSize: '7px', fontWeight: '600' }}
                >
                  {port.maxSpeed}
                </text>
              )}
              
              {/* Assignment indicator */}
              {port?.assignment && (
                <circle
                  cx="45"
                  cy="5"
                  r="3"
                  fill="#22c55e"
                  className="animate-pulse"
                />
              )}
              
              {/* Breakout capability badge */}
              {port?.breakoutCapable && (
                <g>
                  <rect
                    x="2"
                    y="2"
                    width="14"
                    height="8"
                    fill="rgba(255,255,255,0.9)"
                    stroke="#f59e0b"
                    strokeWidth="1"
                    rx="2"
                  />
                  <text
                    x="9"
                    y="8"
                    textAnchor="middle"
                    className="fill-amber-700 font-bold pointer-events-none"
                    style={{ fontSize: '6px' }}
                  >
                    4x
                  </text>
                </g>
              )}
            </g>
          );
        })}
        
        {/* Management1 port - 80% scale */}
        <g transform="translate(784, 24)"> {/* 80% of 980, 30 */}
          <g
            onDragOver={(e) => onDragOver(e, { type: 'switch', id: 'Management1' })}
            onDrop={(e) => onDrop(e, { type: 'switch', id: 'Management1' })}
            onClick={() => onClick && onClick('Management1')}
            className="cursor-pointer"
            style={{ pointerEvents: 'all' }}
          >
            {/* Management port housing (RJ45 style) */}
            <rect
              width="32" // 80% of 40
              height="40" // 80% of 50
              fill="#e5e7eb" // Very light gray (muted)
              stroke="#374151"
              strokeWidth="1.6" // 80% of 2
              rx="2.4" // 80% of 3
              className="transition-all duration-200"
            />
            
            {/* MGMT label */}
            <text
              x="16"
              y="16"
              textAnchor="middle"
              className="fill-gray-800 font-bold pointer-events-none"
              style={{ fontSize: '9px' }}
            >
              MGMT
            </text>
            
            {/* Interface label */}
            <text
              x="16"
              y="26"
              textAnchor="middle"
              className="fill-gray-600 pointer-events-none"
              style={{ fontSize: '7px', fontWeight: '500' }}
            >
              Ma1
            </text>
            
            {/* Speed indicator */}
            <text
              x="16"
              y="36"
              textAnchor="middle"
              className="fill-gray-700 pointer-events-none"
              style={{ fontSize: '7px', fontWeight: '600' }}
            >
              1G
            </text>
          </g>
        </g>
      </g>
      
      {/* Status summary - moved down to avoid occlusion */}
      <g transform="translate(40, 190)">
        <text className="fill-gray-700 text-xs font-semibold">
          Status: {Object.values(switchPorts).filter(p => p.status === 'assigned').length} / 32 ports assigned
        </text>
      </g>
    </g>
  );
};

export default SwitchPortPanel;
