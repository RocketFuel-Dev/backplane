/**
 * ConnectionCable.tsx
 * SVG path representing fiber cable between patch panel and switch
 */

import React from 'react';

interface ConnectionCableProps {
  start: { x: number; y: number };
  end: { x: number; y: number };
  connectionType: 'dia' | 'wave' | 'dzx' | 'backbone';
  status?: 'planned' | 'installed' | 'in-progress' | 'decommissioned';
}

const ConnectionCable: React.FC<ConnectionCableProps> = ({
  start,
  end,
  connectionType: _connectionType, // Keep for future use, currently unused
  status = 'planned' // Default to 'planned' if status not provided
}) => {
  const getColor = (): string => {
    // Status is primary factor for color
    if (status === 'decommissioned') return '#9ca3af'; // Gray
    if (status === 'planned') return '#cbd5e1'; // Very faded gray
    if (status === 'in-progress') return '#3b82f6'; // Blue
    if (status === 'installed') return '#22c55e'; // Bright green
    
    // Default to green
    return '#22c55e';
  };
  
  // Create curved path (Bezier curve)
  const controlPointOffset = Math.abs(end.x - start.x) * 0.3;
  
  const pathData = `
    M ${start.x} ${start.y}
    C ${start.x + controlPointOffset} ${start.y},
      ${end.x - controlPointOffset} ${end.y},
      ${end.x} ${end.y}
  `;
  
  return (
    <g className="connection-cable">
      {/* Cable shadow - 2x thicker */}
      <path
        d={pathData}
        stroke="#000000"
        strokeWidth="8"
        fill="none"
        opacity="0.1"
        transform="translate(2, 2)"
      />
      
      {/* Main cable - 2x thicker */}
      <path
        d={pathData}
        stroke={getColor()}
        strokeWidth="6"
        fill="none"
        strokeLinecap="round"
        opacity={status === 'planned' ? 0.4 : status === 'decommissioned' ? 0.5 : 1}
        className="transition-all duration-300"
      />
      
      {/* Animated flow indicator for installed connections - slightly larger */}
      {status === 'installed' && (
        <circle r="4" fill="#22c55e">
          <animateMotion
            dur="3s"
            repeatCount="indefinite"
            path={pathData}
          />
        </circle>
      )}
      
      {/* Animated flow indicator for in-progress connections - slightly larger */}
      {status === 'in-progress' && (
        <circle r="4" fill="#3b82f6">
          <animateMotion
            dur="2s"
            repeatCount="indefinite"
            path={pathData}
          />
        </circle>
      )}
    </g>
  );
};

export default ConnectionCable;
