/**
 * PortRulesEngine.ts
 * 7280CR3A-32S Hardware Rules Engine
 * Enforces port assignment rules based on switch specifications
 */

// Assignment shape consumed by the legacy patch-matrix dialogs.
export interface CurrentAssignment {
  fiberId: string;
  patchPanelPort: number;
  switchInterface: string;
  connectionType?: PortCapability['allowedConnectionTypes'][number];
  speed?: '10G' | '100G';
}

/** Adapt dialog assignments to the existing validator; do not duplicate hardware rules. */
export function getAvailablePorts(
  connectionType: PortCapability['allowedConnectionTypes'][number],
  speed: '10G' | '100G',
  assignments: CurrentAssignment[],
): PortCapability[] {
  const occupied = assignments.map(assignment => ({
    portNumber: Number(assignment.switchInterface.match(/^Ethernet\s*(\d+)/)?.[1]),
    interface: assignment.switchInterface,
  }));
  const recommended = getRecommendedPorts(connectionType);
  const candidates = Object.values(PORT_CAPABILITIES).filter(port =>
    validatePortAssignment(port.portNumber, connectionType, speed, occupied).valid
  );
  return candidates.sort((a, b) => {
    const rank = (port: PortCapability) => {
      const index = recommended.indexOf(port.portNumber);
      return index < 0 ? recommended.length : index;
    };
    return rank(a) - rank(b);
  });
}

export interface PortCapability {
  portNumber: number | 'mgmt';
  interface: string;
  group: 'backbone' | 'dzx-breakout' | 'dia' | 'service' | 'future' | 'management';
  maxSpeed: '100M' | '1G' | '10G' | '100G' | '200G' | '400G';
  breakoutCapable: boolean;
  allowedConnectionTypes: ('dia' | 'wave' | 'dzx' | 'backbone' | 'management' | 'management_oob')[];
}

/**
 * 7280CR3A-32S Port Capabilities
 * Based on hardware specifications and port group allocation
 */
export const PORT_CAPABILITIES: Record<number, PortCapability> = {
  // Ports 1-4: Backbone only (100G Wave)
  1: { 
    portNumber: 1, 
    interface: 'Ethernet 1/1', 
    group: 'backbone', 
    maxSpeed: '100G', 
    breakoutCapable: false, 
    allowedConnectionTypes: ['wave', 'backbone'] 
  },
  2: { 
    portNumber: 2, 
    interface: 'Ethernet 2/1', 
    group: 'backbone', 
    maxSpeed: '100G', 
    breakoutCapable: false, 
    allowedConnectionTypes: ['wave', 'backbone'] 
  },
  3: { 
    portNumber: 3, 
    interface: 'Ethernet 3/1', 
    group: 'backbone', 
    maxSpeed: '100G', 
    breakoutCapable: false, 
    allowedConnectionTypes: ['wave', 'backbone'] 
  },
  4: { 
    portNumber: 4, 
    interface: 'Ethernet 4/1', 
    group: 'backbone', 
    maxSpeed: '100G', 
    breakoutCapable: false, 
    allowedConnectionTypes: ['wave', 'backbone'] 
  },
  
  // Ports 5-8: DZX Breakout capable (100G standard OR 4×10G breakout)
  5: { 
    portNumber: 5, 
    interface: 'Ethernet 5/1', 
    group: 'dzx-breakout', 
    maxSpeed: '100G', 
    breakoutCapable: true, 
    allowedConnectionTypes: ['dzx', 'wave'] 
  },
  6: { 
    portNumber: 6, 
    interface: 'Ethernet 6/1', 
    group: 'dzx-breakout', 
    maxSpeed: '100G', 
    breakoutCapable: true, 
    allowedConnectionTypes: ['dzx', 'wave'] 
  },
  7: { 
    portNumber: 7, 
    interface: 'Ethernet 7/1', 
    group: 'dzx-breakout', 
    maxSpeed: '100G', 
    breakoutCapable: true, 
    allowedConnectionTypes: ['dzx', 'wave'] 
  },
  8: { 
    portNumber: 8, 
    interface: 'Ethernet 8/1', 
    group: 'dzx-breakout', 
    maxSpeed: '100G', 
    breakoutCapable: true, 
    allowedConnectionTypes: ['dzx', 'wave'] 
  },
  
  // Ports 9-12: DIA Block (100G DIA standard OR 10G DIA with breakout)
  9: { 
    portNumber: 9, 
    interface: 'Ethernet 9/1', 
    group: 'dia', 
    maxSpeed: '100G', 
    breakoutCapable: true, 
    allowedConnectionTypes: ['dia'] 
  },
  10: { 
    portNumber: 10, 
    interface: 'Ethernet 10/1', 
    group: 'dia', 
    maxSpeed: '100G', 
    breakoutCapable: true, 
    allowedConnectionTypes: ['dia'] 
  },
  11: { 
    portNumber: 11, 
    interface: 'Ethernet 11/1', 
    group: 'dia', 
    maxSpeed: '100G', 
    breakoutCapable: true, 
    allowedConnectionTypes: ['dia'] 
  },
  12: { 
    portNumber: 12, 
    interface: 'Ethernet 12/1', 
    group: 'dia', 
    maxSpeed: '100G', 
    breakoutCapable: true, 
    allowedConnectionTypes: ['dia'] 
  },
};

// Ports 13-28: Service ports (100G only, NO breakout)
for (let i = 13; i <= 28; i++) {
  PORT_CAPABILITIES[i] = {
    portNumber: i,
    interface: `Ethernet ${i}/1`,
    group: 'service',
    maxSpeed: '100G',
    breakoutCapable: false,
    allowedConnectionTypes: ['dzx', 'wave', 'dia']
  };
}

// Ports 29-32: Future expansion (200G/400G reserved)
for (let i = 29; i <= 32; i++) {
  PORT_CAPABILITIES[i] = {
    portNumber: i,
    interface: `Ethernet ${i}/1`,
    group: 'future',
    maxSpeed: '400G',
    breakoutCapable: false,
    allowedConnectionTypes: []
  };
}

// Management1 port
PORT_CAPABILITIES['mgmt' as any] = {
  portNumber: 'mgmt',
  interface: 'Management1',
  group: 'management',
  maxSpeed: '1G',
  breakoutCapable: false,
  allowedConnectionTypes: ['management', 'management_oob']
};

export interface ValidationError {
  type: 'port_conflict' | 'hardware_rule' | 'incompatible_speed' | 'reserved_port';
  message: string;
  severity: 'error' | 'warning';
}

export interface ValidationWarning {
  type: 'suboptimal_assignment' | 'future_expansion_impact';
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
  suggestions?: string[];
}

/**
 * Validate a proposed port assignment
 */
export function validatePortAssignment(
  portNumber: number | string,
  connectionType: 'dia' | 'wave' | 'dzx' | 'backbone' | 'management' | 'management_oob',
  speed: '100M' | '1G' | '10G' | '100G',
  currentAssignments: Array<{ portNumber: number | string; interface: string }>
): ValidationResult {
  const result: ValidationResult = {
    valid: true,
    errors: [],
    warnings: [],
    suggestions: []
  };
  
  const capability = portNumber === 'Management1' 
    ? PORT_CAPABILITIES['mgmt' as any]
    : PORT_CAPABILITIES[portNumber as number];
    
  if (!capability) {
    result.valid = false;
    result.errors.push({
      type: 'hardware_rule',
      message: `Invalid port number: ${portNumber}`,
      severity: 'error'
    });
    return result;
  }
  
  // Rule 1: Check if connection type is allowed
  if (!capability.allowedConnectionTypes.includes(connectionType)) {
    result.valid = false;
    result.errors.push({
      type: 'hardware_rule',
      message: `Port ${portNumber} (${capability.group}) does not support ${connectionType.toUpperCase()} connections`,
      severity: 'error'
    });
    result.suggestions?.push(
      `Use ports ${getRecommendedPorts(connectionType).join(', ')} for ${connectionType.toUpperCase()}`
    );
  }
  
  // Rule 2: Check if port is reserved
  if (capability.group === 'future') {
    result.valid = false;
    result.errors.push({
      type: 'reserved_port',
      message: `Port ${portNumber} is reserved for future 200G/400G expansion`,
      severity: 'error'
    });
  }
  
  // Rule 3: Check if speed is compatible
  // 10G can only go on ODD-numbered ports (primary pairs: 1, 3, 5, 7, 9, 11)
  if (speed === '10G') {
    if (!capability.breakoutCapable && capability.group !== 'management') {
      result.valid = false;
      result.errors.push({
        type: 'incompatible_speed',
        message: `Port ${portNumber} does not support 10G connections (no breakout capability)`,
        severity: 'error'
      });
      result.suggestions?.push(`Use odd ports 1, 3, 5, 7, 9, 11 for 10G connections`);
    } else if (typeof portNumber === 'number' && portNumber % 2 === 0) {
      // Even-numbered ports cannot support 10G (only odd ports are primary pairs)
      result.valid = false;
      result.errors.push({
        type: 'incompatible_speed',
        message: `Port ${portNumber} cannot support 10G - only odd ports (1, 3, 5, 7, 9, 11) support 10G breakout`,
        severity: 'error'
      });
      result.suggestions?.push(`Use odd ports 1, 3, 5, 7, 9, 11 for 10G connections`);
    }
  }
  
  // Management port specific rules
  if (capability.group === 'management' && (speed === '10G' || speed === '100G')) {
    result.valid = false;
    result.errors.push({
      type: 'incompatible_speed',
      message: `Management1 port only supports 100M/1G connections`,
      severity: 'error'
    });
  }
  
  // Rule 4: Check if port is already assigned
  if (currentAssignments.some(a => a.portNumber === portNumber)) {
    result.valid = false;
    result.errors.push({
      type: 'port_conflict',
      message: `Port ${portNumber} is already assigned`,
      severity: 'error'
    });
  }
  
  // Warning: Suboptimal assignment
  if (connectionType === 'backbone' && capability.group !== 'backbone') {
    result.warnings.push({
      type: 'suboptimal_assignment',
      message: `Backbone connections should use ports 1-4`
    });
  }
  
  if (connectionType === 'dia' && capability.group !== 'dia') {
    result.warnings.push({
      type: 'suboptimal_assignment',
      message: `DIA connections should preferably use ports 9-12 (DIA block)`
    });
  }
  
  return result;
}

/**
 * Get recommended ports for a connection type
 */
export function getRecommendedPorts(
  connectionType: 'dia' | 'wave' | 'dzx' | 'backbone' | 'management' | 'management_oob'
): Array<number | string> {
  switch (connectionType) {
    case 'backbone':
    case 'wave':
      return [1, 2, 3, 4]; // Backbone ports
    case 'dia':
      return [9, 10, 11, 12]; // DIA block
    case 'dzx':
      return [5, 6, 7, 8, 13, 14, 15, 16]; // DZX capable ports
    case 'management':
    case 'management_oob':
      return ['Management1']; // Management port
    default:
      return [];
  }
}

/**
 * Get valid drop zones for a fiber during drag operation
 */
export function getValidDropZones(
  fiber: any,
  currentAssignments: Array<{ portNumber: number | string; interface: string }>
): Array<number | string> {
  const connectionType = fiber.metadata?.type as 'dia' | 'wave' | 'dzx' | 'backbone' | 'management' | 'management_oob';
  const bandwidth = fiber.metadata?.bandwidth || '';
  
  // Determine speed from bandwidth string
  let speed: '100M' | '1G' | '10G' | '100G' = '100G';
  if (bandwidth.includes('100M')) speed = '100M';
  else if (bandwidth.includes('1G')) speed = '1G';
  else if (bandwidth.includes('10G')) speed = '10G';
  else if (bandwidth.includes('100G')) speed = '100G';
  
  const validPorts: Array<number | string> = [];
  
  // Check regular ports
  for (let portNum = 1; portNum <= 32; portNum++) {
    const validation = validatePortAssignment(portNum, connectionType, speed, currentAssignments);
    if (validation.valid) {
      validPorts.push(portNum);
    }
  }
  
  // Check management port for 100M/1G management connections
  if (connectionType === 'management' || connectionType === 'management_oob' || speed === '100M' || speed === '1G') {
    const mgmtValidation = validatePortAssignment('Management1', connectionType, speed, currentAssignments);
    if (mgmtValidation.valid) {
      validPorts.push('Management1');
    }
  }
  
  return validPorts;
}

/**
 * Get port group color for visual representation
 */
export function getPortGroupColor(portNumber: number | string): string {
  if (portNumber === 'Management1' || portNumber === 'mgmt') return '#64748b'; // Management - slate
  if (typeof portNumber === 'string') return '#6b7280'; // Unknown - gray
  if (portNumber <= 4) return '#10b981'; // Backbone - emerald
  if (portNumber <= 8) return '#3b82f6'; // DZX Breakout - blue
  if (portNumber <= 12) return '#f59e0b'; // DIA - amber
  if (portNumber <= 28) return '#8b5cf6'; // Service - purple
  return '#ef4444'; // Future - red
}

/**
 * Get port group label
 */
export function getPortGroupLabel(portNumber: number | string): string {
  if (portNumber === 'Management1' || portNumber === 'mgmt') return 'Management (1G)';
  if (typeof portNumber === 'string') return 'Unknown';
  if (portNumber <= 4) return 'Backbone (1-4)';
  if (portNumber <= 8) return 'DZX Breakout (5-8)';
  if (portNumber <= 12) return 'DIA Block (9-12)';
  if (portNumber <= 28) return 'Service (13-28)';
  return 'Future (29-32)';
}
