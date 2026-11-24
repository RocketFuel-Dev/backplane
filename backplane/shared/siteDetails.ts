/** Rackspace details of a site (a site is its rackspace): the fields, their labels and allowed values. */
import { DetailGroup, FieldOf, detailFields, detailLabels, text } from './details';

export type { DetailInput as SiteDetailInput } from './details';
export const SITE_STATUSES = ['pending', 'active', 'maintenance', 'decommissioned'] as const;
export const POWER_CIRCUIT_TYPES = ['single', 'redundant'] as const;

export const SITE_DETAIL_GROUPS = [
  { title: 'Site', fields: [
    { key: 'displayName', label: 'Display name', input: text(200) },
    { key: 'location', label: 'Location', input: text(200, 'e.g. Example XY1') },
    { key: 'status', label: 'Status', input: { kind: 'choice', options: SITE_STATUSES } },
    { key: 'deployedDate', label: 'Deployed on', input: { kind: 'date' } },
    { key: 'routerIp', label: 'Router IP', input: { kind: 'address' } },
  ] },
  { title: 'Facility', fields: [
    { key: 'facilityProvider', label: 'Provider', input: text(200, 'e.g. Equinix') },
    { key: 'facilityId', label: 'Facility ID', input: text(100, 'e.g. XY1') },
    { key: 'facilityAddress', label: 'Address', input: text(1000) },
    { key: 'cage', label: 'Cage', input: text(200) },
    { key: 'cabinet', label: 'Cabinet', input: text(200) },
    { key: 'demarcPanel', label: 'Demarc panel', input: text(200) },
  ] },
  { title: 'Rack', fields: [
    { key: 'rackLocation', label: 'Rack location', input: text(200) },
    { key: 'rackHeight', label: 'Height', input: text(50, 'e.g. 44U') },
    { key: 'rackWidth', label: 'Width', input: text(50, 'e.g. 600 mm') },
    { key: 'rackDepth', label: 'Depth', input: text(50, 'e.g. 1000 mm') },
  ] },
  { title: 'Power', fields: [
    { key: 'powerCircuitType', label: 'Power circuit', input: { kind: 'choice', options: POWER_CIRCUIT_TYPES } },
    { key: 'powerCircuitSpecification', label: 'Circuit specification', input: text(200, 'e.g. 208V 20A') },
    { key: 'pduModel', label: 'PDU model', input: text(200) },
    { key: 'pduOutletType', label: 'Outlet type', input: text(200, 'e.g. C13') },
    { key: 'pduRackPosition', label: 'PDU position', input: text(200, 'e.g. 0U rear') },
  ] },
] as const satisfies readonly DetailGroup[];

export type SiteDetailField = FieldOf<typeof SITE_DETAIL_GROUPS>;
export type SiteDetailValues = { [K in SiteDetailField]: string | null };
export const SITE_DETAIL_FIELDS = detailFields(SITE_DETAIL_GROUPS);
export const SITE_DETAIL_LABELS = detailLabels(SITE_DETAIL_GROUPS);
