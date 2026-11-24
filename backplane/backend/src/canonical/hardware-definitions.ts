export const hardwareProfileId = 'arista-7280cr3a-32s-physical@1' as const;
export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const slots = Array.from({ length: 33 }, (_, ordinal) => {
  const n = ordinal + 1;
  const management = n === 33;
  const odd = n % 2 === 1 ? n : n - 1;
  return {
    key: management ? 'management-1' : `front-${n}`,
    ordinal,
    defaultLabel: management ? 'Management port' : `Port ${n}`,
    kind: management ? 'management-ethernet' : 'front-cage',
    frontPanelNumber: management ? null : n,
    pairKey: management ? null : `pair-${odd}-${odd + 1}`,
    pairRole: management ? null : n % 2 === 1 ? 'primary' : 'secondary',
    documentedConnector: management
      ? '100/1000 management Ethernet (connector not asserted)'
      : n === 29 || n === 31
        ? 'QSFP200/QSFP-DD'
        : 'QSFP100/200',
    documentedModeGroup: management ? 'management' : n <= 12 ? 'front-1-12' : n <= 28 ? 'front-13-28' : 'front-29-32',
  };
});
export const hardwareDefinition = {
  id: hardwareProfileId,
  manufacturer: 'Arista',
  model: '7280CR3A-32S',
  documentationStatus: 'vendor-documented',
  representationMode: 'whole-cage',
  configurationGeneration: true,
  breakoutSelection: false,
  sources: [
    {
      id: 'V1',
      url: 'https://www.arista.com/assets/data/pdf/Datasheets/7280R3A-Datasheet.pdf',
      sha256: 'aaee1a9e4a1d0ae0f9fcabbeaf2734bff93bf8eda19a9e7edb7e0e29548ca053',
    },
    {
      id: 'V2',
      url: 'https://www.arista.com/assets/data/pdf/Whitepapers/7280R3-Platform-Architecture-WP.pdf',
      sha256: '4b0f5bd03f5e46694c481783712db1c025d254470f50a949b931b7c6e592efb8',
    },
  ],
  limitations: [
    {
      code: 'WHOLE_CAGE_ONLY',
      message: 'Only whole-cage physical patch occupancy is represented; breakout modes and lanes are not selectable.',
    },
    {
      code: 'INSTALLED_HARDWARE_UNVERIFIED',
      message: 'Documented layout does not verify the installed hardware, optics, EOS version or active L1 profile.',
    },
    {
      code: 'DOCUMENTATION_CONFLICT',
      message:
        'V1 maxima and the V2 overview disagree; no arbitrary mode-combination validator is derived from those maxima.',
    },
    {
      code: 'NO_EOS_INTERFACE_MAPPING',
      message: 'Port labels are application labels, not validated EOS interface names.',
    },
  ],
  slots,
  documentedModeGroups: [
    {
      id: 'front-1-12',
      sourceIds: ['V2'],
      statements: [
        'Both ports in each pair: 100G-4 or 40G.',
        'Primary 200G-4 disables secondary.',
        'Primary 4x25G or 4x10G disables secondary.',
      ],
    },
    {
      id: 'front-13-28',
      sourceIds: ['V2'],
      statements: [
        'Both ports in each pair: 100G-4 or 40G.',
        'Primary 200G-4 disables secondary.',
        'Low-speed breakout rule for ports 1-12 is not established for these cages.',
      ],
    },
    {
      id: 'front-29-32',
      sourceIds: ['V2'],
      statements: [
        'Primary 400G-8 with QSFP-DD disables secondary.',
        'Both ports in each pair: 200G-4, 100G-4 or 40G.',
        'Each pair allows eight logical interfaces: both ports four-way or primary eight-way, subject to transceiver capabilities.',
      ],
    },
    {
      id: 'management',
      sourceIds: ['V1'],
      statements: [
        'One separate 100/1000 management Ethernet port.',
        'This is not a front-panel cage or a mandatory OOB path.',
      ],
    },
  ],
};
export const generationModelScope = [
  {
    manufacturer: 'Arista',
    model: '7280CR3A-32P',
    identityStatus: 'unverified',
    hardwareDefinitionId: null,
    configurationGeneration: false,
    blockers: ['EXACT_MODEL_IDENTITY_UNRESOLVED', 'OUTPUT_ADAPTER_UNIMPLEMENTED', 'DEPLOYMENT_POLICY_UNRESOLVED'],
  },
  {
    manufacturer: 'Arista',
    model: '7280CR3A-32S',
    identityStatus: 'vendor-documented',
    hardwareDefinitionId: hardwareProfileId,
    configurationGeneration: true,
    blockers: [],
  },
];

/** The 32S profile's interface name for a port label: "Port 5" → "Ethernet 5/1", "Management port" → "Management1". */
export function profileInterfaceName(portLabel: string): string | null {
  const port = /^Port (\d+)$/.exec(portLabel);
  if (port) return Number(port[1]) >= 1 && Number(port[1]) <= 32 ? `Ethernet ${Number(port[1])}/1` : null;
  return portLabel === 'Management port' ? 'Management1' : null;
}

/** The reverse: "Ethernet 5/1" (spacing and case are lenient) → "Port 5", "Management1" → "Management port". */
export function profilePortLabel(interfaceName: string): string | null {
  const eth = /^Ethernet\s*(\d+)\/1$/i.exec(interfaceName.trim());
  if (eth) return Number(eth[1]) >= 1 && Number(eth[1]) <= 32 ? `Port ${Number(eth[1])}` : null;
  return /^Management\s*1$/i.test(interfaceName.trim()) ? 'Management port' : null;
}
