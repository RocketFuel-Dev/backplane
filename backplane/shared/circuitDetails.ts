/** Details of a circuit beyond its type, name and endpoints: the fields, their labels and allowed values. */
import { DetailGroup, FieldOf, detailFields, detailLabels, text } from './details';

export const CIRCUIT_STATUSES = ['pending', 'installed', 'active', 'decommissioned'] as const;

export const CIRCUIT_DETAIL_GROUPS = [
  { title: 'Circuit', fields: [
    { key: 'reference', label: 'Circuit ID', input: text(200, 'The ID people quote') },
    { key: 'provider', label: 'Provider', input: text(200, 'e.g. Zayo') },
    { key: 'providerReference', label: 'Provider reference', input: text(200) },
    { key: 'bandwidth', label: 'Bandwidth', input: text(50, 'e.g. 100G') },
    { key: 'status', label: 'Status', input: { kind: 'choice', options: CIRCUIT_STATUSES } },
    { key: 'installedDate', label: 'Installed on', input: { kind: 'date' } },
    { key: 'diversity', label: 'Diversity', input: text(100, 'e.g. path_diverse') },
    { key: 'protection', label: 'Protection', input: text(100, 'e.g. unprotected') },
  ] },
  { title: 'Partner contact', fields: [
    { key: 'partnerContactName', label: 'Name', input: text(200) },
    { key: 'partnerContactTitle', label: 'Title', input: text(200) },
    { key: 'partnerContactPhone', label: 'Phone', input: text(100) },
    { key: 'partnerContactEmail', label: 'Email', input: text(200) },
  ] },
] as const satisfies readonly DetailGroup[];

export type CircuitDetailField = FieldOf<typeof CIRCUIT_DETAIL_GROUPS>;
export type CircuitDetailValues = { [K in CircuitDetailField]: string | null };
export const CIRCUIT_DETAIL_FIELDS = detailFields(CIRCUIT_DETAIL_GROUPS);
export const CIRCUIT_DETAIL_LABELS = detailLabels(CIRCUIT_DETAIL_GROUPS);
