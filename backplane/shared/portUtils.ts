/**
 * Port Utility Functions
 * Handles conversion between numeric port numbers and "Port X" string format
 */

/**
 * Extracts numeric port number from "Port X" format string
 * @param portStr - String in format "Port 1", "Port 2", etc.
 * @returns Numeric port number, or 0 if invalid format
 * 
 * @example
 * extractPortNumber("Port 1") // Returns 1
 * extractPortNumber("Port 24") // Returns 24  
 * extractPortNumber("invalid") // Returns 0
 */
export const extractPortNumber = (portStr: string): number => {
  if (!portStr || typeof portStr !== 'string') {
    return 0;
  }
  
  const match = portStr.match(/^Port (\d+)$/);
  return match && match[1] ? parseInt(match[1], 10) : 0;
};

/**
 * Formats numeric port number into "Port X" string format
 * @param num - Numeric port number (1-48)
 * @returns String in format "Port X"
 * 
 * @example
 * formatPortNumber(1) // Returns "Port 1"
 * formatPortNumber(24) // Returns "Port 24"
 */
export const formatPortNumber = (num: number): string => {
  if (!Number.isInteger(num) || num < 1 || num > 48) {
    throw new Error(`Invalid port number: ${num}. Must be integer between 1 and 48.`);
  }
  
  return `Port ${num}`;
};

/**
 * Validates if string is in correct "Port X" format
 * @param portStr - String to validate
 * @returns True if valid "Port X" format, false otherwise
 * 
 * @example
 * isValidPortFormat("Port 1") // Returns true
 * isValidPortFormat("Port 99") // Returns false (exceeds max)
 * isValidPortFormat("1") // Returns false (missing "Port")
 */
export const isValidPortFormat = (portStr: string): boolean => {
  if (!portStr || typeof portStr !== 'string') {
    return false;
  }
  
  const match = portStr.match(/^Port (\d+)$/);
  if (!match || !match[1]) {
    return false;
  }
  
  const portNumber = parseInt(match[1], 10);
  return portNumber >= 1 && portNumber <= 48;
};

/**
 * Compares two port strings numerically
 * @param portA - First port string ("Port X")
 * @param portB - Second port string ("Port Y") 
 * @returns Negative if portA < portB, positive if portA > portB, 0 if equal
 * 
 * @example
 * comparePortNumbers("Port 1", "Port 2") // Returns -1
 * comparePortNumbers("Port 10", "Port 2") // Returns 8
 */
export const comparePortNumbers = (portA: string, portB: string): number => {
  const numA = extractPortNumber(portA);
  const numB = extractPortNumber(portB);
  return numA - numB;
};

/**
 * Generates array of all valid port strings from 1 to maxPort
 * @param maxPort - Maximum port number (default 48)
 * @returns Array of port strings ["Port 1", "Port 2", ...]
 * 
 * @example
 * generatePortRange(4) // Returns ["Port 1", "Port 2", "Port 3", "Port 4"]
 * generatePortRange() // Returns ["Port 1", "Port 2", ..., "Port 48"]
 */
export const generatePortRange = (maxPort: number = 48): string[] => {
  if (!Number.isInteger(maxPort) || maxPort < 1 || maxPort > 48) {
    throw new Error(`Invalid maxPort: ${maxPort}. Must be integer between 1 and 48.`);
  }
  
  return Array.from({ length: maxPort }, (_, i) => formatPortNumber(i + 1));
};

/**
 * Creates mapping object from numeric indices to port strings
 * @param maxPort - Maximum port number (default 48)
 * @returns Object with numeric keys and "Port X" values
 * 
 * @example
 * createPortMapping(3) // Returns { 1: "Port 1", 2: "Port 2", 3: "Port 3" }
 */
export const createPortMapping = (maxPort: number = 48): Record<number, string> => {
  if (!Number.isInteger(maxPort) || maxPort < 1 || maxPort > 48) {
    throw new Error(`Invalid maxPort: ${maxPort}. Must be integer between 1 and 48.`);
  }
  
  const mapping: Record<number, string> = {};
  for (let i = 1; i <= maxPort; i++) {
    mapping[i] = formatPortNumber(i);
  }
  return mapping;
};

/**
 * Sorts array of port strings in correct numeric order
 * @param ports - Array of port strings to sort
 * @returns New array sorted by port number
 * 
 * @example
 * sortPortStrings(["Port 10", "Port 2", "Port 1"]) // Returns ["Port 1", "Port 2", "Port 10"]
 */
export const sortPortStrings = (ports: string[]): string[] => {
  return [...ports].sort(comparePortNumbers);
};

/**
 * Parse port range string into array of port names
 * Supports multiple formats:
 * - "X001-X012" (prefix + zero-padded)
 * - "1-48" (simple numeric)
 * - "A1-A24" (letter + number)
 * - "A1-A24,B1-B24" (multiple ranges)
 */
export function parsePortRange(rangeStr: string, maxPorts?: number): string[] {
  const ports: string[] = [];
  const ranges = rangeStr.split(',').map(r => r.trim());
  
  for (const range of ranges) {
    // Pattern 1: "X001-X012" (prefix + zero-padded numbers)
    const match1 = range.match(/^([A-Za-z]+)(\d+)-([A-Za-z]+)(\d+)$/);
    if (match1 && match1[1] && match1[2] && match1[3] && match1[4]) {
      const startPrefix = match1[1];
      const startNum = match1[2];
      const endPrefix = match1[3];
      const endNum = match1[4];
      
      if (startPrefix !== endPrefix) {
        throw new Error(`Prefix mismatch in range: ${range}`);
      }
      
      const start = parseInt(startNum, 10);
      const end = parseInt(endNum, 10);
      const padding = startNum.length; // Zero-padding length
      
      for (let i = start; i <= end; i++) {
        ports.push(`${startPrefix}${String(i).padStart(padding, '0')}`);
      }
      continue;
    }
    
    // Pattern 2: "1-48" (simple numeric)
    const match2 = range.match(/^(\d+)-(\d+)$/);
    if (match2 && match2[1] && match2[2]) {
      const start = parseInt(match2[1], 10);
      const end = parseInt(match2[2], 10);
      
      for (let i = start; i <= end; i++) {
        ports.push(String(i));
      }
      continue;
    }
    
    // Pattern 3: "A1-A24" (letter + number)
    const match3 = range.match(/^([A-Za-z])(\d+)-([A-Za-z])(\d+)$/);
    if (match3 && match3[1] && match3[2] && match3[3] && match3[4]) {
      const startLetter = match3[1];
      const startNum = match3[2];
      const endLetter = match3[3];
      const endNum = match3[4];
      
      if (startLetter !== endLetter) {
        throw new Error(`Letter mismatch in range: ${range}`);
      }
      
      const start = parseInt(startNum, 10);
      const end = parseInt(endNum, 10);
      
      for (let i = start; i <= end; i++) {
        ports.push(`${startLetter}${i}`);
      }
      continue;
    }
    
    // If no pattern matched, throw error
    throw new Error(`Unrecognized port range format: ${range}`);
  }
  
  // Validate count if maxPorts specified
  if (maxPorts !== undefined && ports.length !== maxPorts) {
    console.warn(
      `Port range "${rangeStr}" generated ${ports.length} ports, but max_ports is ${maxPorts}`
    );
  }
  
  return ports;
}

/**
 * Generate prefixed port names
 */
export function generatePrefixedPorts(
  prefix: string,
  maxPorts: number,
  format: 'numeric' | 'zero-padded' | 'alphanumeric' = 'zero-padded',
  padding?: number
): string[] {
  const ports: string[] = [];
  const actualPadding = padding || (maxPorts >= 100 ? 3 : maxPorts >= 10 ? 2 : 1);
  
  for (let i = 1; i <= maxPorts; i++) {
    if (format === 'zero-padded') {
      ports.push(`${prefix}${String(i).padStart(actualPadding, '0')}`);
    } else {
      ports.push(`${prefix}${i}`);
    }
  }
  
  return ports;
}

/**
 * Generate pair-based port names
 * Each port has two physical connectors (duplex fiber)
 * Example: "Port 1 (X01/X02)", "Port 2 (X03/X04)", ...
 */
export function generatePairPorts(
  pairRange: string,
  maxPorts: number,
  labelFormat: 'port_number' | 'custom' = 'port_number',
  customLabel?: string
): string[] {
  // Parse the pair range to get individual connector names
  const connectorNames = parsePortRange(pairRange, maxPorts * 2);
  
  if (connectorNames.length < 2) {
    throw new Error(`Pair range "${pairRange}" must generate at least 2 connectors`);
  }
  
  if (connectorNames.length % 2 !== 0) {
    throw new Error(`Pair range "${pairRange}" must generate an even number of connectors (got ${connectorNames.length})`);
  }
  
  const ports: string[] = [];
  const numPorts = Math.floor(connectorNames.length / 2);
  
  for (let i = 0; i < numPorts; i++) {
    const connector1 = connectorNames[i * 2];
    const connector2 = connectorNames[i * 2 + 1];
    
    const label = labelFormat === 'custom' && customLabel 
      ? customLabel 
      : 'Port';
    
    ports.push(`${label} ${i + 1} (${connector1}/${connector2})`);
  }
  
  return ports;
}

/**
 * Generate port names based on site's patch panel configuration
 * This is the main function used throughout the app
 */
export function generateSitePortNames(patchPanel: any): string[] {
  // BACKWARDS COMPATIBILITY: Handle old format where port_range is directly on patchPanel
  // This supports sites that have port_range at the top level
  if (!patchPanel.port_naming && patchPanel.port_range) {
    try {
      console.log(`Using legacy port_range format for patch panel: ${patchPanel.port_range}`);
      return parsePortRange(patchPanel.port_range, patchPanel.max_ports);
    } catch (error) {
      console.error('Error parsing legacy port_range:', error);
      // Fall through to standard format
    }
  }
  
  // No port_naming config = use standard "Port X" format
  if (!patchPanel.port_naming) {
    return generatePortRange(patchPanel.max_ports || 48);
  }
  
  const { strategy } = patchPanel.port_naming;
  
  try {
    switch (strategy) {
      case 'range':
        if (patchPanel.port_naming.port_range) {
          return parsePortRange(patchPanel.port_naming.port_range, patchPanel.max_ports);
        }
        break;
      
      case 'prefix':
        if (patchPanel.port_naming.port_prefix) {
          return generatePrefixedPorts(
            patchPanel.port_naming.port_prefix,
            patchPanel.max_ports,
            patchPanel.port_naming.port_format || 'zero-padded',
            patchPanel.port_naming.port_padding
          );
        }
        break;
      
      case 'custom':
        if (patchPanel.port_naming.custom_ports && Array.isArray(patchPanel.port_naming.custom_ports)) {
          return patchPanel.port_naming.custom_ports;
        }
        break;
      
      case 'pair':
        if (patchPanel.port_naming.pair_range) {
          return generatePairPorts(
            patchPanel.port_naming.pair_range,
            patchPanel.max_ports,
            patchPanel.port_naming.pair_label_format || 'port_number',
            patchPanel.port_naming.pair_custom_label
          );
        }
        break;
      
      case 'standard':
      default:
        return generatePortRange(patchPanel.max_ports || 48);
    }
  } catch (error) {
    console.error('Error generating port names:', error);
    console.warn('Falling back to standard "Port X" format');
  }
  
  // Fallback to standard format
  return generatePortRange(patchPanel.max_ports || 48);
}

/**
 * Validate if a port name is valid for a site's patch panel
 */
export function isValidSitePortName(portName: string, patchPanel: any): boolean {
  const validPorts = generateSitePortNames(patchPanel);
  return validPorts.includes(portName);
}

/**
 * Get port display label (for UI elements)
 */
export function getPortDisplayLabel(portName: string, _patchPanel: any): string {
  // For now, just return the port name as-is
  // Future: could add contextual information, tooltips, etc.
  return portName;
}

// Export commonly used port mappings for convenience
export const PORT_MAPPING_24 = createPortMapping(24);
export const PORT_MAPPING_48 = createPortMapping(48);
export const PORT_RANGE_24 = generatePortRange(24);
export const PORT_RANGE_48 = generatePortRange(48);
