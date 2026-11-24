import { loaBlockers, type Contact, type SiteOutputView } from '../../../shared/outputView';
import { LOA_STYLESHEET } from './loaStylesheet';
import { loaLogo } from './loaLogo';

export interface LoaOptions {
  circuitId: string;
  generatedAt: string;
}

export interface LoaResult {
  html: string;
  fileName: string;
  issues: string[];
}

export class LoaError extends Error {
  constructor(
    public readonly code: 'INVALID_VIEW' | 'INVALID_SELECTION' | 'LOA_BLOCKED',
    message: string,
    public readonly issues: string[] = [],
  ) {
    super(message);
    this.name = 'LoaError';
  }
}

const PLACEHOLDERS = new Set(['', 'tbd', 'tba', 'n/a', 'na', 'none', 'unknown', '-']);
const EXACT_CODE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const escapeHtml = (value: string): string => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');
const clean = (value: string | null | undefined): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return PLACEHOLDERS.has(trimmed.toLowerCase()) ? null : trimmed;
};
// The legacy generator's defaults (runbook-cli.py: LOA_DEFAULT_*); the company data sets none of its branding fields.
const ACCENT = '#5F8799';
const LOGO_HEIGHT_MM = 16;
const VALIDITY_DAYS = 90;
/** A date as a formal letter reads it: 16 September 2026 (as runbook-cli.py's _format_letter_date). */
const letterDate = (date: Date): string =>
  `${date.getUTCDate()} ${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date)}`;

export function renderLoa(view: SiteOutputView, options: LoaOptions): LoaResult {
  if ((view as { version?: unknown }).version !== 5) {
    throw new LoaError('INVALID_VIEW', 'Site output view version must be 5');
  }
  const circuits = view.circuits.filter(candidate => candidate.circuitId === options.circuitId);
  const connections = view.connections.filter(candidate => candidate.circuitId === options.circuitId);
  if (circuits.length > 1 || connections.length > 1) {
    throw new LoaError('INVALID_SELECTION', 'The selected circuit identity is ambiguous');
  }
  const issues = loaBlockers(view, options.circuitId);
  if (issues.length > 0) {
    throw new LoaError('LOA_BLOCKED', 'LOA cannot be generated for the selected circuit', [...issues]);
  }
  const circuit = circuits[0];
  const connection = connections[0];
  if (!circuit || !connection) {
    throw new LoaError('INVALID_SELECTION', 'The selected circuit is not available at this site');
  }
  const code = clean(circuit.code);
  if (code === null || !EXACT_CODE.test(code)) {
    throw new LoaError('INVALID_SELECTION', 'The selected circuit code is not safe for an exact LOA reference');
  }
  const partnerCompany = clean(circuit.partner.company);
  if (partnerCompany === null) {
    throw new LoaError('LOA_BLOCKED', 'LOA cannot be generated for the selected circuit', ['Partner company is missing']);
  }
  const panelSegment = connection.segments.find(segment =>
    (segment.a.kind === 'panelPort' && segment.a.port.id === connection.panel.port.id) ||
    (segment.b.kind === 'panelPort' && segment.b.port.id === connection.panel.port.id));
  if (!panelSegment) {
    throw new LoaError('INVALID_SELECTION', 'The selected circuit panel path is not available');
  }

  const issueDate = new Date(options.generatedAt);
  if (!Number.isFinite(issueDate.valueOf())) {
    throw new LoaError('INVALID_SELECTION', 'The LOA issue date is invalid');
  }
  const issueIso = issueDate.toISOString().slice(0, 10);
  const validThrough = new Date(issueDate);
  validThrough.setUTCDate(validThrough.getUTCDate() + VALIDITY_DAYS);
  const validIso = validThrough.toISOString().slice(0, 10);
  const reference = `LOA-${code}-${issueIso}`;
  // The legacy loa-template.md, as runbook-cli.py rendered it (Python-Markdown for the prose, no smart quotes).
  const organization = view.organization;
  const legalName = clean(organization.legalName) ?? '';
  const primary = organization.primaryContact;
  const signatory = organization.signatory;
  const facility = view.facility;
  const facilityDisplayName = [clean(facility.provider), clean(facility.facilityId)].filter(Boolean).join(' ');
  const circuitId = clean(circuit.reference) ?? '';
  const providerReference = clean(circuit.providerReference);
  const partnerContact = circuit.partner.contact;
  const e = (value: string | null | undefined) => escapeHtml(clean(value) ?? '');
  const contactCell = (contact: Contact | null) => `${e(contact?.name)}${clean(contact?.title) ? `, ${e(contact?.title)}` : ''}` +
    `${clean(contact?.phone) ? `<br>${e(contact?.phone)}` : ''}${clean(contact?.email) ? `<br>${e(contact?.email)}` : ''}`;
  const footer = `${reference} · Issued ${issueIso} · Valid through ${validIso} · ${legalName}`;
  const styles = LOA_STYLESHEET.replace(/__ACCENT__/g, ACCENT).replace(/__LOGO_HEIGHT__/g, String(LOGO_HEIGHT_MM))
    // A CSS string: anything but plain characters as a CSS escape, so nothing can close the string or the <style>.
    .replace('__FOOTER__', footer.replace(/[^\w .,:·-]/g, char => `\\${char.codePointAt(0)!.toString(16)} `));

  const logo = loaLogo();
  const body =
    '<table class="letterhead">\n<tr>\n<td class="letterhead-brand">\n<table class="letterhead-brand-inner">\n<tr>' +
    (logo ? `\n<td class="letterhead-logo-cell"><img class="letterhead-logo" src="data:${logo.mimeType};base64,${logo.base64}" alt="${e(organization.shortName)}"></td>` : '') +
    `\n<td class="letterhead-identity">\n<div class="letterhead-name">${escapeHtml(legalName)}</div>\n</td>\n</tr>\n</table>\n</td>\n<td class="letterhead-contact">` +
    `${clean(organization.address) ? `\n<div>${e(organization.address)}</div>` : ''}` +
    `${clean(primary?.phone) ? `\n<div>Tel: ${e(primary?.phone)}</div>` : ''}` +
    `${clean(primary?.email) ? `\n<div>${e(primary?.email)}</div>` : ''}` +
    '\n</td>\n</tr>\n</table>\n' +
    '<div class="doc-title">\n<div class="doc-title-main">Letter of Authorization</div>\n<div class="doc-title-sub">Cross-Connect / Connecting Facility Assignment (CFA)</div>\n</div>\n' +
    '<table class="doc-meta">\n<tr>\n' +
    `<td class="meta-ref"><div class="meta-label">LOA Reference</div><div class="meta-value mono">${escapeHtml(reference)}</div></td>\n` +
    `<td><div class="meta-label">Issue Date</div><div class="meta-value">${letterDate(issueDate)}</div></td>\n` +
    `<td><div class="meta-label">Valid Through</div><div class="meta-value">${letterDate(validThrough)}</div></td>\n</tr>\n</table>\n` +
    '<table class="address-block">\n<tr>\n<td class="address-to">\n<div class="address-label">Issued To</div>\n' +
    `<div class="address-name">${e(facility.provider)}</div>\n<div>${escapeHtml(facilityDisplayName)}</div>` +
    `${clean(facility.address) ? `\n<div>${e(facility.address)}</div>` : ''}\n</td>\n` +
    '<td class="address-re">\n<div class="address-label">Re</div>\n<div>Authorization to install cross-connect</div>\n' +
    `<div class="address-re-circuit">${escapeHtml(circuitId)}</div>\n<div>Cage ${e(facility.cage)} &middot; Cabinet ${e(facility.cabinet)}</div>\n</td>\n</tr>\n</table>\n` +
    '<p>To Whom It May Concern:</p>\n' +
    `<p>${escapeHtml(legalName)} ("Customer") is the licensee of record for the cage and cabinet space identified below at ${escapeHtml(facilityDisplayName)}. ` +
    `Customer hereby authorizes <strong>${escapeHtml(partnerCompany)}</strong> to order, and authorizes ${e(facility.provider)} to install, the cross-connect described in this letter to Customer's equipment at that location.</p>\n` +
    '<p>Please accept this letter as formal authorization to make the connection specified in Section 3 below.</p>\n' +
    '<table class="columns">\n<tr>\n<td class="column">\n<div class="section-heading">1. Authorizing Customer (LOA Issuer)</div>\n<table class="detail">\n' +
    `<tr><th>Legal Entity</th><td>${escapeHtml(legalName)}</td></tr>` +
    `${clean(organization.address) ? `\n<tr><th>Business Address</th><td>${e(organization.address)}</td></tr>` : ''}` +
    `\n<tr><th>Point of Contact</th><td>${contactCell(primary)}</td></tr>\n</table>\n</td>\n` +
    '<td class="column">\n<div class="section-heading">2. Authorized Party (Ordering Party)</div>\n<table class="detail">\n' +
    `<tr><th>Company</th><td>${escapeHtml(partnerCompany)}</td></tr>` +
    `${[partnerContact?.name, partnerContact?.email, partnerContact?.phone].some(clean) ? `\n<tr><th>Contact</th><td>${contactCell(partnerContact)}</td></tr>` : ''}` +
    `\n<tr><th>Charges</th><td>Billable to ${escapeHtml(partnerCompany)}</td></tr>\n</table>\n</td>\n</tr>\n</table>\n` +
    '<div class="section-heading">3. Connecting Facility Assignment (CFA) &mdash; Customer Demarcation</div>\n' +
    '<table class="columns">\n<tr>\n<td class="column">\n<table class="detail">\n' +
    `<tr><th>Data Center</th><td>${escapeHtml(facilityDisplayName)}</td></tr>\n<tr><th>Cage / Suite</th><td>${e(facility.cage)}</td></tr>\n` +
    `<tr><th>Cabinet / Rack</th><td>${e(facility.cabinet)}</td></tr>\n<tr><th>Patch Panel</th><td>${e(facility.demarcPanel)}</td></tr>\n` +
    `<tr><th>Port(s)</th><td>${e(connection.panel.port.label)}</td></tr>\n</table>\n</td>\n<td class="column">\n<table class="detail">\n` +
    `<tr><th>Media Type</th><td>${e(panelSegment.mediaType)}</td></tr>\n` +
    `<tr><th>Connector</th><td>${e(panelSegment.cableType)}${clean(panelSegment.connectorType) ? ` (${e(panelSegment.connectorType)})` : ''}</td></tr>` +
    `\n<tr><th>Circuit ID</th><td>${escapeHtml(circuitId)}</td></tr>\n<tr><th>Bandwidth</th><td>${e(circuit.bandwidth)}</td></tr>` +
    `${providerReference && providerReference !== circuitId ? `\n<tr><th>Provider Ref</th><td>${escapeHtml(providerReference)}</td></tr>` : ''}` +
    '\n</table>\n</td>\n</tr>\n</table>\n' +
    '<div class="section-heading">4. Terms of Authorization</div>\n<ul class="terms">\n' +
    `<li>Issued solely for the single cross-connect described in Section 3; expires <strong>${letterDate(validThrough)}</strong> (${VALIDITY_DAYS} days from issue) if not installed by that date.</li>\n` +
    `<li>All charges for this cross-connect are billable to ${escapeHtml(partnerCompany)}.</li>\n` +
    "<li>No other access to, or work within, Customer's cage or cabinet is authorized by this letter.</li>\n</ul>\n" +
    `<div class="closing">\n<div class="closing-salutation">Sincerely,</div>\n<div class="closing-name">${e(signatory?.name)}</div>\n` +
    `<div class="closing-title">${e(signatory?.title)}</div>\n<div class="closing-company">${escapeHtml(legalName)}</div>` +
    `${clean(signatory?.email) ? `\n<div class="closing-contact">${e(signatory?.email)}${clean(signatory?.phone) ? ` &middot; ${e(signatory?.phone)}` : ''}</div>` : ''}\n</div>\n` +
    `<div class="doc-footer">\n${escapeHtml(footer).replace(/·/g, '&middot;')}\n</div>`;

  const html = '<!DOCTYPE html>\n<html lang="en">\n<head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1.0">\n' +
    `    <title>Letter of Authorization - ${escapeHtml(reference)}</title>\n    <style>\n${styles}\n    </style>\n</head>\n<body>\n${body}\n</body>\n</html>`;
  return { html, fileName: `${reference}.pdf`, issues: [] };
}
