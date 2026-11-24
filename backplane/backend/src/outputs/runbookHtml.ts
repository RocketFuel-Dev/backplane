// HTML as the old runbook generator produced it (Jinja2 Markdown templates through Python-Markdown), for the ported
// installation and staging runbooks: the same elements, and the same quirks where they change what the reader sees
// (a list written straight under a line of text stays part of that paragraph).
import type { Connection, InventoryItem, Organization, SiteOutputView } from '../../../shared/outputView';
import { RUNBOOK_STYLESHEET } from './runbookStylesheet';

// The old HTML output's additions to the stylesheet (screen sizes; its copy buttons needed a script and are left out).
const SCREEN_STYLES = `body{max-width:1200px;margin:0 auto;padding:20px}
@media screen{body{font-size:14px}h1{font-size:28px}h2{font-size:22px}h3{font-size:18px}pre,code{font-size:12px}table{font-size:13px}}`;


export const esc = (value: unknown): string => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** A value as the old templates printed it: missing is empty, as Jinja prints an undefined field. */
export const val = (value: string | number | null | undefined): string => esc(value ?? '');
/** A date the data may not have yet: the model reads the old "TBD" as unknown, and the old runbooks printed TBD. */
export const date = (value: string | null | undefined): string => esc(value || 'TBD');
export const b = (text: string) => `<strong>${text}</strong>`;
/** A template's **{{value}}**: an empty value leaves the four asterisks as text. */
export const bold = (text: string) => text ? b(text) : '****';
export const p = (html: string) => `<p>${html}</p>`;
export const em = (text: string) => p(`<em>${text}</em>`);
export const quote = (html: string) => `<blockquote>${p(html)}</blockquote>`;
export const hr = '<hr />';
export const field = '<span class="form-field"></span>';
export const box = (height: number) => `<p><span class="form-field" style="width: 600px; height: ${height}px; display: block; border-bottom: none; border: 1px solid #333; margin: 10px 0;"></span></p>`;
export const code = (lines: readonly string[]) => `<div class="highlight"><pre><code>${esc(lines.join('\n'))}\n</code></pre></div>`;
export type Item = string | { html: string; items: readonly Item[] };
export const ul = (items: readonly Item[]): string => items.length
  ? `<ul>${items.map(item => typeof item === 'string' ? `<li>${item}</li>` : `<li>${item.html}${ul(item.items)}</li>`).join('')}</ul>`
  : '';
/** A Markdown list written straight under a line of text: Python-Markdown keeps it in that paragraph. */
export const runOn = (lead: string, items: readonly string[]) => p([lead, ...items.map(item => `- ${item}`)].join('\n'));
export const table = (head: readonly string[], rows: readonly (readonly string[])[]) =>
  `<table><thead><tr>${head.map(cell => `<th>${cell}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

/** Python's str.title(): each run of letters capitalised ("in-use" → "In-Use"). */
export const pyTitle = (text: string) => text.toLowerCase().replace(/[a-z]+/g, word => word[0]!.toUpperCase() + word.slice(1));

/** Headings with the ids the old Markdown's table of contents gave them. */
export function headings(): (level: number, text: string) => string {
  const used = new Map<string, number>();
  return (level, text) => {
    const base = text.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z]+;|&#\d+;/g, '').replace(/[^\w\s-]/g, '').trim().replace(/[\s]+/g, '-') || 'section';
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    return `<h${level} id="${n ? `${base}_${n}` : base}">${text}</h${level}>`;
  };
}
export type H = ReturnType<typeof headings>;

export const naturalOrder = (a: string | null, b: string | null) =>
  (a ?? '').localeCompare(b ?? '', 'en', { numeric: true, sensitivity: 'base' });
export const byInterface = (connections: readonly Connection[]) =>
  [...connections].sort((x, y) => naturalOrder(x.switchInterface, y.switchInterface));
export const deviceModel = (view: SiteOutputView) => [view.device?.manufacturer, view.device?.model].filter(Boolean).join(' ') || null;
/** "230V 16A (redundant)", as the old templates joined specification and type. */
export const powerRequirements = (view: SiteOutputView) => `${view.power?.circuitSpecification ?? ''} (${view.power?.circuitType ?? ''})`;
/** A connection's connector or cable type: the device side's, as through a converter the panel side has its own. */
export const segmentValue = (connection: Connection, key: 'connectorType' | 'cableType') =>
  [...connection.segments].reverse().map(segment => segment[key]).find(value => value) ?? null;

/** The old generator's HTML page around a rendered body. The footer names the organisation's short name, if set. */
export function page(title: string, body: string, generatedAt: string, organization: Organization): string {
  const generator = organization.shortName ? `${organization.shortName} BackPlane` : 'BackPlane';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">` +
    `<title>${esc(title)}</title><style>${RUNBOOK_STYLESHEET}\n${SCREEN_STYLES}</style></head>` +
    `<body><div class="container">${body}</div><footer style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #dee2e6; color: #6c757d; font-size: 12px;">` +
    `<p>Generated by ${esc(generator)} on ${esc(generatedAt)}</p></footer></body></html>`;
}

export const safeFilePart = (value: string): string => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'site';

// ---------- Sections both runbooks include ----------

/** The old _console-setup.md (both runbooks). */
export function consoleSetup(view: SiteOutputView, h: H): string {
  return h(2, 'Console Connection Setup') + h(3, 'Console Access Requirements') +
    ul([`${b('Console Cable:')} RJ45-to-DB9 or USB-to-Serial adapter`, `${b('Terminal Software:')} PuTTY, SecureCRT, or equivalent`,
      { html: b('Connection Settings:'), items: ['Baud Rate: 9600', 'Data Bits: 8', 'Stop Bits: 1', 'Parity: None', 'Flow Control: None'] }]) +
    h(3, 'Initial Console Connection') +
    ul([{ html: `[ ] ${b('Physical Connection')}`, items: ['Console cable connected to switch: [ ] Yes [ ] No',
      'Terminal emulator configured correctly: [ ] Yes [ ] No', 'Console session established: [ ] Yes [ ] No'] }]) +
    h(3, 'First Boot and Serial Number Verification') + p(b('Step 1: Connect and Verify Device')) +
    code(['# Connect via console and check device information', 'show version', 'show inventory']) +
    p(b('Device Verification Checklist:')) +
    ul(['[ ] Console connection established successfully', `[ ] ${b('Expected Serial:')} ${val(view.device?.serial)}`,
      `[ ] ${b('Actual Serial:')} ${field}`, `[ ] ${b('Serial Match:')} [ ] Yes [ ] No`,
      `[ ] ${b('Model Verification:')} ${val(deviceModel(view))} [ ] Correct [ ] Incorrect`]) + hr + hr;
}

/** The old _inventory-verification.md: the site's inventory as recorded, by kind, with a status summary. */
export function inventoryVerification(view: SiteOutputView, h: H): string {
  // In the order the inventory screen lists them (see views/sites.ts inventoryItemsAt).
  const items = view.inventoryItems ?? [];
  let out = h(2, 'Site Inventory Verification') +
    p('This section documents the current inventory state at the site for verification before and during installation.');
  if (!items.length) return out + em('No inventory data available for this site.');
  const status = (item: InventoryItem) => esc(pyTitle((item.status ?? '').replace(/_/g, ' ')));
  const devices = items.filter(item => item.type === 'switch' || item.type === 'device');
  const optics = items.filter(item => item.type === 'transceiver' || item.type === 'adapter');
  const cables = items.filter(item => item.type === 'cable');
  out += h(3, 'Network Devices') + (devices.length
    ? table(['Model', 'Serial Number', 'Status', 'Notes'], devices.map(item => [val(item.model), esc(item.serialNumber ?? 'N/A'), status(item), esc(item.notes ?? '-')]))
    : em('No network devices in inventory.'));
  out += h(3, 'Transceivers &amp; Adapters') + (optics.length
    ? table(['Model', 'Type', 'Serial Number', 'Status', 'Assigned To'], optics.map(item => [val(item.model), esc(pyTitle(item.type ?? '')),
      esc(item.serialNumber ?? 'N/A'), status(item), esc(item.assignedInterface ?? '-')]))
    : em('No transceivers or adapters in inventory.'));
  out += h(3, 'Cables') + (cables.length
    ? table(['Model', 'Total Qty', 'Available', 'In Use'], cables.map(item => [val(item.model), String(item.totalQuantity ?? 0),
      String(item.availableQuantity ?? 0), String(item.inUseQuantity ?? 0)]))
    : em('No cables in inventory.'));
  const counts = new Map<string, number>();
  for (const item of items.filter(item => item.type !== 'cable')) {
    const key = item.status ?? 'unknown';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  out += h(3, 'Inventory Status Summary') + p(`${b('Total Items')}: ${items.length}`) +
    runOn(`${b('By Status')}:`, [...counts].map(([key, n]) => `${esc(pyTitle(key.replace(/_/g, ' ')))}: ${n}`)) +
    h(3, 'Verification Checklist') +
    runOn('Before installation:', ['[ ] All required equipment is present and accounted for', '[ ] No items marked as "damaged" - replace if found',
      '[ ] Sufficient spare transceivers and cables available', '[ ] Network device serial numbers match deployment records']) +
    runOn('During installation:', ['[ ] Update item status to "in-use" as items are deployed', '[ ] Note any items that become damaged during installation',
      '[ ] Verify cable counts remain accurate']);
  return out;
}

