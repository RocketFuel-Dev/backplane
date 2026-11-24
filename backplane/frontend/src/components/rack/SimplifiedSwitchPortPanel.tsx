/**
 * SimplifiedSwitchPortPanel.tsx
 * Simplified switch representation without color-coded zones
 * Used for rack overview and documentation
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

interface SimplifiedSwitchPortPanelProps {
  x: number;
  y: number;
  switchPorts: Record<string, SwitchPort>;
  hideLabels?: boolean;  // Hide port numbers and interface names for miniature view
  title?: string;  // Above the chassis: the switch's name and model
}

const SimplifiedSwitchPortPanel: React.FC<SimplifiedSwitchPortPanelProps> = ({
  x,
  y,
  switchPorts,
  hideLabels = false,
  title = 'Arista 7280CR3A-32S',
}) => {
  const assignedCount = Object.values(switchPorts).filter(p => p.status === 'assigned').length;
  
  const getPortColor = (status: string): string => {
    // Assigned ports: light green accent
    if (status === 'assigned') return '#86efac'; // green-300
    
    // Unassigned ports: neutral light gray
    return '#e5e7eb'; // gray-200
  };
  
  // Smaller chassis dimensions - just the ports + extra width for management
  const chassisWidth = 840; // 16 cols * 48 + 24 padding on each side + extra for management
  const chassisHeight = 120; // 2 rows * 48 + 24 padding top/bottom
  
  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Model label - ABOVE the chassis - only if not hiding labels */}
      {!hideLabels && (
        <text
          x={chassisWidth / 2}
          y="-20"
          textAnchor="middle"
          className="fill-gray-800"
          style={{ fontSize: '16px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
        >
          {title}
        </text>
      )}
      
      {/* Switch chassis background - compact */}
      <rect
        width={chassisWidth}
        height={chassisHeight}
        fill="white"
        stroke="#374151"
        strokeWidth="2"
        rx="8"
        className="drop-shadow-lg"
      />
      
      {/* Port grid - 2 rows matching physical layout */}
      <g transform="translate(24, 24)">
        {Array.from({ length: 32 }, (_, i) => {
          const portNumber = i + 1;
          // Physical layout: odd ports on top row, even ports on bottom row
          const row = (portNumber % 2 === 0) ? 1 : 0;
          const col = Math.floor(i / 2);
          const port = Object.values(switchPorts).find(p => p.portNumber === portNumber);
          
          
          const portX = col * 48;
          const portY = row * 48;
          const fillColor = port ? getPortColor(port.status) : '#f3f4f6';
          
          return (
            <g
              key={portNumber}
              transform={`translate(${portX}, ${portY})`}
            >
              {/* QSFP port housing - 80% scale */}
              <rect
                width="40" // 80% of 50
                height="40" // 80% of 50
                fill={fillColor}
                stroke={port?.status === 'assigned' ? '#16a34a' : '#9ca3af'} // green-600 : gray-400
                strokeWidth={port?.status === 'assigned' ? 2 : 1}
                rx="3" // 80% of 4
                className="transition-all duration-200"
              />
              
              {/* Port number - conditionally rendered - VERY LARGE for export */}
              {!hideLabels && (
                <>
                  <text
                    x="20"
                    y="17"
                    textAnchor="middle"
                    className="fill-gray-800 pointer-events-none"
                    style={{ fontSize: '15px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
                  >
                    {portNumber}
                  </text>
                  
                  {/* Interface label */}
                  <text
                    x="20"
                    y="31"
                    textAnchor="middle"
                    className="fill-gray-600 pointer-events-none"
                    style={{ fontSize: '11px', fontWeight: '500', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
                  >
                    Eth{portNumber}/1
                  </text>
                </>
              )}
              
              {/* Assignment indicator */}
              {port?.assignment && (
                <circle
                  cx="35"
                  cy="5"
                  r="3"
                  fill="#16a34a"
                  className="animate-pulse"
                />
              )}
            </g>
          );
        })}
        
        {/* Management1 port - positioned with more room */}
        <g transform="translate(776, 24)">
          <g>
            {(() => {
              // Find Management1 port in switchPorts data
              const mgmtPort = Object.values(switchPorts).find(
                p => p.interface === 'Management1' || p.portNumber === 'mgmt'
              );
              const mgmtFillColor = mgmtPort ? getPortColor(mgmtPort.status) : '#e5e7eb';
              const mgmtStroke = mgmtPort?.status === 'assigned' ? '#16a34a' : '#9ca3af';
              const mgmtStrokeWidth = mgmtPort?.status === 'assigned' ? 2 : 1.5;
              
              return (
                <>
                  {/* Management port housing (RJ45 style) */}
                  <rect
                    width="32"
                    height="40"
                    fill={mgmtFillColor}
                    stroke={mgmtStroke}
                    strokeWidth={mgmtStrokeWidth}
                    rx="2"
                    className="transition-all duration-200"
                  />
                  
                  {/* Assignment indicator */}
                  {mgmtPort?.assignment && (
                    <circle
                      cx="28"
                      cy="4"
                      r="3"
                      fill="#16a34a"
                      className="animate-pulse"
                    />
                  )}
                </>
              );
            })()}
            
            {/* MGMT label */}
            <text
              x="16"
              y="16"
              textAnchor="middle"
              className="fill-gray-800 pointer-events-none"
              style={{ fontSize: '9px', fontWeight: '700', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
            >
              MGMT
            </text>
            
            {/* Interface label */}
            <text
              x="16"
              y="26"
              textAnchor="middle"
              className="fill-gray-600 pointer-events-none"
              style={{ fontSize: '7px', fontWeight: '500', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
            >
              Ma1
            </text>
            
            {/* Speed indicator */}
            <text
              x="16"
              y="36"
              textAnchor="middle"
              className="fill-gray-700 pointer-events-none"
              style={{ fontSize: '7px', fontWeight: '600', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
            >
              1G
            </text>
          </g>
        </g>
      </g>
      
      {/* Subtitle - BELOW the chassis - only if not hiding labels */}
      {!hideLabels && (
        <>
          <text
            x={chassisWidth / 2}
            y={chassisHeight + 20}
            textAnchor="middle"
            className="fill-gray-600"
            style={{ fontSize: '12px', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
          >
            32-Port 100G QSFP28 Switch + Management
          </text>
          
          {/* Status summary - BELOW and LEFT */}
          <text
            x="0"
            y={chassisHeight + 40}
            textAnchor="start"
            className="fill-gray-700"
            style={{ fontSize: '11px', fontWeight: '600', fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}
          >
            Status: {assignedCount} / 32 ports assigned
          </text>
        </>
      )}
    </g>
  );
};

export default SimplifiedSwitchPortPanel;

