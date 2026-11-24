import { detailFields, text, type DetailGroup, type FieldOf } from './details';

/** Company details used on LOAs and other documents. One set for the whole application. */
export const ORGANIZATION_DETAIL_GROUPS = [
  { title: 'Company', fields: [
    { key: 'legalName', label: 'Legal name', input: text(200) },
    { key: 'shortName', label: 'Short name', input: text(50, 'e.g. ACME') },
    { key: 'businessAddress', label: 'Business address', input: text(1000) },
  ] },
  { title: 'Runbooks', fields: [
    { key: 'runbookContact', label: 'Runbook contact', input: text(200, 'e.g. netops@example.com') },
  ] },
  { title: 'Primary contact', fields: [
    { key: 'primaryContactName', label: 'Name', input: text(200) },
    { key: 'primaryContactTitle', label: 'Title', input: text(200) },
    { key: 'primaryContactPhone', label: 'Phone', input: text(50) },
    { key: 'primaryContactEmail', label: 'Email', input: text(200) },
  ] },
  { title: 'Authorized signatory', fields: [
    { key: 'signatoryName', label: 'Name', input: text(200) },
    { key: 'signatoryTitle', label: 'Title', input: text(200) },
    { key: 'signatoryPhone', label: 'Phone', input: text(50) },
    { key: 'signatoryEmail', label: 'Email', input: text(200) },
  ] },
] as const satisfies readonly DetailGroup[];

export type OrganizationField = FieldOf<typeof ORGANIZATION_DETAIL_GROUPS>;
export type OrganizationValues = { [K in OrganizationField]: string | null };
export const ORGANIZATION_FIELDS = detailFields(ORGANIZATION_DETAIL_GROUPS);
