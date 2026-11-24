/** Details of a connection (a local patch) beyond its ends and state: the fields, their labels and allowed values. */
import { DetailGroup, FieldOf, detailFields, detailLabels, text } from './details';

export const CONNECTION_DETAIL_GROUPS = [
  { title: 'Cabling', fields: [
    { key: 'description', label: 'Description', input: text(500) },
    { key: 'connectorType', label: 'Connector', input: text(100, 'e.g. QSFP-100G-LR4') },
    { key: 'cableType', label: 'Cable', input: text(100, 'e.g. LC/LC') },
    { key: 'mediaType', label: 'Media', input: text(100, 'e.g. Single-Mode Fiber') },
  ] },
  { title: 'Latency target', fields: [
    { key: 'latencyNominalMs', label: 'Nominal (ms)', input: { kind: 'number', placeholder: 'e.g. 70' } },
    { key: 'latencyToleranceMs', label: 'Tolerance (ms)', input: { kind: 'number', placeholder: 'e.g. 5' } },
  ] },
  { title: 'Addressing', fields: [
    { key: 'remoteAddress', label: 'Remote address', input: { kind: 'address', placeholder: 'e.g. 10.1.2.1/31' } },
    { key: 'circuitName', label: 'Circuit name', input: text(200) },
    { key: 'provider', label: 'Internet provider', input: text(200, 'DIA only, e.g. Zayo') },
    { key: 'providerCircuitId', label: 'Provider circuit ID', input: text(200, 'DIA only') },
    { key: 'accessControl', label: 'Access control list', input: { kind: 'choice', options: ['yes', 'no'] } },
  ] },
] as const satisfies readonly DetailGroup[];

export type ConnectionDetailField = FieldOf<typeof CONNECTION_DETAIL_GROUPS>;
export type ConnectionDetailValues = { [K in ConnectionDetailField]: string | null };
export const CONNECTION_DETAIL_FIELDS = detailFields(CONNECTION_DETAIL_GROUPS);
export const CONNECTION_DETAIL_LABELS = detailLabels(CONNECTION_DETAIL_GROUPS);

/** DNS servers and extra prefixes of a connection, each edited as a whole list. */
export interface DnsServer { ip: string; hostname: string | null }
export interface ExtraPrefix { prefix: string; nextHop: string | null; description: string | null; vlan: number | null }
export const MAX_DNS_SERVERS = 8;
export const MAX_EXTRA_PREFIXES = 50;
