import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import express from 'express';
import { after, test } from 'node:test';
import { loaBlockers, type SiteOutputView } from '../../shared/outputView';
import { CanonicalStore } from '../src/canonical/store';
import { loadSecretKey } from '../src/secrets/crypto';
import { storeWith } from './fixtures/build';
import { sample } from './fixtures/sample';
import { buildSiteOutputView } from '../src/outputs/buildSiteOutputView';
import { renderLoa, LoaError } from '../src/outputs/renderLoa';
import { DEFAULT_LOA_LOGO, setLoaLogo } from '../src/outputs/loaLogo';
import { shutdownHtmlPdfBrowser } from '../src/outputs/renderHtmlPdf';
import { renderLoaPdf } from '../src/outputs/renderLoaPdf';
import { createOutputRoutes, parseLoaRequest } from '../src/routes/outputs';

const generatedAt = '2026-10-12T12:00:00.000Z';
const canonicalCircuitId = '11111111-2222-4333-8444-555555555555';
const legacyCircuitId = 'DZX-CUSTOMER-LEGACY';
const editableCircuitReference = 'DZX-EDITABLE-REF';

after(() => shutdownHtmlPdfBrowser());

function fixture(): SiteOutputView {
  const panel = { kind: 'panelPort' as const, panel: { id: 'panel-a', name: 'Meet-me Panel A' }, port: { id: 'panel-port-a', label: 'Port 42' } };
  const terminal = { kind: 'devicePort' as const, device: { id: 'switch-a', name: 'Switch A' }, port: { id: 'switch-port-a', label: 'Port 7' } };
  return {
    version: 5,
    source: { siteId: 'site-a' },
    organization: {
      legalName: 'Example Networks LLC', shortName: 'Example', address: '1 Network Way',
      primaryContact: { name: 'Nora NOC', title: 'Network Operations', phone: '+1 555 0100', email: 'noc@example.invalid' },
      signatory: { name: 'Ari Authorizer', title: 'Director', phone: null, email: 'ari@example.invalid' },
    },
    site: { name: 'Site A', code: 'AAA-A1', displayName: 'Alpha Facility', location: 'Metro One', rackLocation: 'Rack 7', rackDimensions: null, deployedDate: null, status: 'active' },
    facility: { provider: 'Facility Co', facilityId: 'FAC-1', address: '100 Facility Road', cage: 'Cage 3', cabinet: 'Cabinet 9', demarcPanel: 'Demarc East' },
    power: null,
    device: null,
    panels: [{ panelId: 'panel-a', name: 'Meet-me Panel A', portLabels: ['Port 42'] }],
    connections: [{
      id: 'path-a', panel, terminal, state: 'installed', segments: [{
        patchId: 'patch-a', state: 'installed', inProgress: false, legacyStatus: 'installed', a: panel, b: terminal,
        connectorType: 'LC', cableType: 'OS2', mediaType: 'single-mode', latency: null, assignedItems: [],
      }],
      switchInterface: 'Ethernet 7/1', circuitId: canonicalCircuitId, connectionType: 'dzx', description: 'Selected DZX', ip: null,
    }],
    connectionDiagnostics: [],
    circuits: [{
      circuitId: canonicalCircuitId, code: legacyCircuitId, type: 'dzx', name: 'DZX Alpha', legacyType: 'dzx', reference: editableCircuitReference,
      provider: 'Facility Co', providerReference: 'PROVIDER-77', bandwidth: '100G', status: 'active', installedDate: null,
      ourRole: 'z_side', partner: { company: 'Partner Telecom', contact: { name: 'Pat Partner', title: null, phone: null, email: 'pat@partner.invalid' } },
      endpoints: [{ slot: 'A', ownership: 'external', siteName: null, externalName: 'Partner Telecom' }, { slot: 'Z', ownership: 'owned', siteName: 'Site A', externalName: null }],
    }],
    management: { type: 'unknown', routerIp: null, oob: null },
    settings: { accounts: [], allowlist: null, snmp: null, syslog: null },
    inventory: [],
  };
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

interface PdfPageEvidence {
  text: string;
  textBlocks: string[];
  substantiveBlocks: string[];
  references: string[];
}

function pdfObjects(pdf: Buffer): Map<number, Buffer> {
  const source = pdf.toString('latin1');
  const xref = /xref\s+0\s+(\d+)\s+([\s\S]*?)trailer/.exec(source);
  assert.ok(xref, 'real PDF must have a readable cross-reference table');
  const rows = xref[2]!.trim().split(/\r?\n/);
  const offsets: Array<{ id: number; offset: number }> = [];
  for (let id = 1; id < Number(xref[1]); id += 1) {
    const row = /^(\d{10}) \d{5} n/.exec(rows[id] ?? '');
    if (row) offsets.push({ id, offset: Number(row[1]) });
  }
  offsets.sort((left, right) => left.offset - right.offset);
  return new Map(offsets.map((entry, index) => [
    entry.id,
    pdf.subarray(entry.offset, offsets[index + 1]?.offset ?? pdf.length),
  ]));
}

function inflatedPdfStream(object: Buffer): string {
  const source = object.toString('latin1');
  const marker = source.indexOf('stream');
  assert.notEqual(marker, -1, 'referenced PDF object must contain a stream');
  const afterMarker = marker + 'stream'.length;
  const start = afterMarker + (source.slice(afterMarker, afterMarker + 2) === '\r\n' ? 2 : 1);
  const length = /\/Length\s+(\d+)/.exec(source);
  assert.ok(length, 'PDF stream must have a direct bounded length');
  const bytes = object.subarray(start, start + Number(length[1]));
  return /\/Filter\s*\/FlateDecode/.test(source)
    ? inflateSync(bytes).toString('latin1')
    : bytes.toString('latin1');
}

function unicodeMap(cmap: string): Map<number, string> {
  const result = new Map<number, string>();
  const characters = /beginbfchar([\s\S]*?)endbfchar/.exec(cmap)?.[1] ?? '';
  for (const match of characters.matchAll(/<([0-9A-Fa-f]+)>\s+<([0-9A-Fa-f]+)>/g)) {
    result.set(Number.parseInt(match[1]!, 16), String.fromCodePoint(Number.parseInt(match[2]!, 16)));
  }
  const ranges = /beginbfrange([\s\S]*?)endbfrange/.exec(cmap)?.[1] ?? '';
  for (const match of ranges.matchAll(/<([0-9A-Fa-f]+)>\s+<([0-9A-Fa-f]+)>\s+<([0-9A-Fa-f]+)>/g)) {
    const start = Number.parseInt(match[1]!, 16);
    const end = Number.parseInt(match[2]!, 16);
    const destination = Number.parseInt(match[3]!, 16);
    for (let code = start; code <= end; code += 1) {
      result.set(code, String.fromCodePoint(destination + code - start));
    }
  }
  return result;
}

function decodePdfHex(hex: string, cmap: Map<number, string>): string {
  const decoded: string[] = [];
  for (let index = 0; index < hex.length; index += 4) {
    decoded.push(cmap.get(Number.parseInt(hex.slice(index, index + 4), 16)) ?? '�');
  }
  return decoded.join('');
}

function inspectPdfPages(pdf: Buffer): PdfPageEvidence[] {
  const objects = pdfObjects(pdf);
  const pages = [...objects.entries()]
    .filter(([, object]) => /\/Type\s*\/Page\b/.test(object.toString('latin1')))
    .sort(([left], [right]) => left - right);
  assert.ok(pages.length > 0, 'real PDF must contain at least one page');
  return pages.map(([, page]) => {
    const source = page.toString('latin1');
    const fonts = new Map<string, Map<number, string>>();
    const fontDictionary = /\/Font\s*<<([\s\S]*?)>>/.exec(source)?.[1] ?? '';
    for (const match of fontDictionary.matchAll(/\/(F\d+)\s+(\d+)\s+0\s+R/g)) {
      const font = objects.get(Number(match[2]));
      const toUnicode = font && /\/ToUnicode\s+(\d+)\s+0\s+R/.exec(font.toString('latin1'));
      assert.ok(toUnicode, `font ${match[1]} must expose a ToUnicode map`);
      fonts.set(match[1]!, unicodeMap(inflatedPdfStream(objects.get(Number(toUnicode[1]))!)));
    }
    const contentIds = [...source.matchAll(/(?:\/Contents|^)\s*(?:\[\s*)?(\d+)\s+0\s+R/g)]
      .map(match => Number(match[1]));
    assert.ok(contentIds.length > 0, 'PDF page must reference decoded content');
    const content = contentIds.map(id => inflatedPdfStream(objects.get(id)!)).join('\n');
    const textBlocks = [...content.matchAll(/BT([\s\S]*?)ET/g)].map(match => {
      const body = match[1]!;
      const fontName = /\/(F\d+)\s+[\d.]+\s+Tf/.exec(body)?.[1];
      const cmap = fontName && fonts.get(fontName);
      assert.ok(cmap, 'each text block must select a decodable font');
      return [...body.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)]
        .map(text => decodePdfHex(text[1]!, cmap))
        .join('')
        .trim();
    }).filter(Boolean);
    const references = textBlocks.filter(block => /LOA reference/i.test(block));   // the header field (printed in capitals)
    const substantiveBlocks = textBlocks.filter(block =>
      !block.includes('LOA reference:') && /[A-Za-z0-9]{2}/.test(block));
    return { text: textBlocks.join('\n'), textBlocks, substantiveBlocks, references };
  });
}

function assertNoNearBlankPdfPages(pdf: Buffer): PdfPageEvidence[] {
  const pages = inspectPdfPages(pdf);
  for (const [index, page] of pages.entries()) {
    const substantiveCharacters = page.substantiveBlocks.join('').replace(/\s/g, '').length;
    assert.ok(
      page.substantiveBlocks.length >= 2 && substantiveCharacters >= 20,
      `page ${index + 1} is footer-only or near-blank: ${page.textBlocks.length} decoded text blocks, ` +
      `${page.substantiveBlocks.length} substantive blocks, ${substantiveCharacters} substantive characters`,
    );
  }
  return pages;
}

function recordPdfEvidence(name: string, pdf: Buffer, pages: PdfPageEvidence[]): void {
  const evidenceDir = process.env.LOA_PDF_EVIDENCE_DIR;
  if (!evidenceDir) return;
  mkdirSync(evidenceDir, { recursive: true, mode: 0o700 });
  chmodSync(evidenceDir, 0o700);
  writeFileSync(join(evidenceDir, `${name}.pdf`), pdf, { mode: 0o600 });
  writeFileSync(join(evidenceDir, `${name}.json`), JSON.stringify({
    file: `${name}.pdf`,
    sha256: createHash('sha256').update(pdf).digest('hex'),
    sizeBytes: pdf.byteLength,
    pageCount: pages.length,
    pages: pages.map((page, index) => ({
      page: index + 1,
      textBlocks: page.textBlocks.length,
      substantiveBlocks: page.substantiveBlocks.length,
      substantiveCharacters: page.substantiveBlocks.join('').replace(/\s/g, '').length,
      referenceBlocks: page.references.length,
    })),
  }, null, 2) + '\n', { mode: 0o600 });
}

test('LOA renders only the selected eligible circuit facts and ignores unrelated blockers', () => {
  const view = fixture();
  view.circuits.push({ ...view.circuits[0]!, circuitId: 'blocked-circuit', name: 'Do not render', partner: { company: null, contact: null } });
  const rendered = renderLoa(view, { circuitId: canonicalCircuitId, generatedAt });
  // the template shows the demarc panel ("Patch Panel"), not our panel's own name.
  for (const fact of ['Example Networks LLC', 'Partner Telecom', editableCircuitReference, 'Facility Co', '100 Facility Road', 'Cage 3', 'Cabinet 9', 'Demarc East', 'Port 42', 'single-mode', 'OS2']) {
    assert.match(rendered.html, new RegExp(fact));
  }
  assert.doesNotMatch(rendered.html, /Do not render/);
  assert.deepEqual(rendered.issues, []);
  assert.equal(rendered.fileName, `LOA-${legacyCircuitId}-2026-10-12.pdf`);
  const loaReference = /<div class="meta-value mono">([^<]+)<\/div>/.exec(rendered.html)?.[1]?.trim();
  assert.equal(loaReference, `LOA-${legacyCircuitId}-2026-10-12`);
  assert.equal(loaReference?.includes(canonicalCircuitId), false);
  assert.equal(loaReference?.includes(editableCircuitReference), false);
  // The circuit ID in the "Re" block and in the CFA's Circuit ID row.
  const reBlock = /<td class="address-re">([\s\S]*?)<\/td>/.exec(rendered.html)?.[1];
  assert.ok(reBlock, 'RE block must remain present');
  assert.match(reBlock, /Authorization to install cross-connect/);
  assert.match(reBlock, new RegExp(editableCircuitReference));
  assert.match(rendered.html, new RegExp(`<tr><th>Circuit ID</th><td>${editableCircuitReference}</td></tr>`));
  assert.equal(count(rendered.html, editableCircuitReference), 2, 'the circuit ID appears in the Re block and the Circuit ID row');
});

test('LOA uses the self-contained default letterhead and complete semantic document contract', () => {
  const rendered = renderLoa(fixture(), { circuitId: canonicalCircuitId, generatedAt });
  const logo = /<img class="letterhead-logo" src="data:image\/png;base64,([A-Za-z0-9+/=]+)"/.exec(rendered.html)?.[1];   // the legacy attribute order
  assert.ok(logo, 'default logo must be embedded as a PNG data URI');
  assert.equal(createHash('sha256').update(Buffer.from(logo, 'base64')).digest('hex'), 'c7f6593da7f46debb4a3a1421d4a36dd61d7379799b40892b6e3436a5511be25');
  assert.match(rendered.html, /#5F8799/);
  assert.match(rendered.html, /\.letterhead-logo \{[^}]*height: 16mm/);
  for (const section of [
    'Issued To', 'Re', 'Authorizing Customer (LOA Issuer)', 'Authorized Party (Ordering Party)',
    'Connecting Facility Assignment (CFA)', 'Terms of Authorization', 'Sincerely,',
  ]) assert.ok(rendered.html.includes(section), section);
  assert.match(rendered.html, /Valid Through<\/div><div class="meta-value">10 January 2027<\/div>/);
  assert.match(rendered.html, /expires <strong>10 January 2027<\/strong> \(90 days from issue\)/);
  assert.doesNotMatch(rendered.html, /https?:\/\//);
  assert.doesNotMatch(rendered.html, /signature line|handwritten signature/i);
});

test('LOA eligibility reports the exact stable blocker strings and rejects conflicting identities', () => {
  const missingCompany = fixture();
  missingCompany.circuits[0]!.partner.company = null;
  assert.throws(() => renderLoa(missingCompany, { circuitId: canonicalCircuitId, generatedAt }), (error: unknown) =>
    error instanceof LoaError && error.code === 'LOA_BLOCKED' && error.issues.includes('Partner company is missing'));

  const missingPort = fixture();
  missingPort.connections = [];
  assert.throws(() => renderLoa(missingPort, { circuitId: canonicalCircuitId, generatedAt }), (error: unknown) =>
    error instanceof LoaError && error.issues.includes('Panel port is missing (circuit not patched)'));

  for (const change of [
    (view: SiteOutputView) => { view.circuits[0]!.ourRole = 'a_side'; },
    (view: SiteOutputView) => { view.circuits[0]!.type = 'dia'; },
    (view: SiteOutputView) => { view.circuits.push({ ...view.circuits[0]! }); },
    (view: SiteOutputView) => { view.connections.push({ ...view.connections[0]!, id: 'path-conflict' }); },
  ]) {
    const view = fixture();
    change(view);
    assert.throws(() => renderLoa(view, { circuitId: canonicalCircuitId, generatedAt }), (error: unknown) =>
      error instanceof LoaError && (error.code === 'LOA_BLOCKED' || error.code === 'INVALID_SELECTION'));
  }

  const missingLegacyId = fixture();
  missingLegacyId.circuits[0]!.code = null;
  assert.deepEqual(loaBlockers(missingLegacyId, canonicalCircuitId), ['Customer fiber ID is missing']);
  assert.throws(() => renderLoa(missingLegacyId, { circuitId: canonicalCircuitId, generatedAt }), (error: unknown) =>
    error instanceof LoaError && error.code === 'LOA_BLOCKED' &&
    JSON.stringify(error.issues) === JSON.stringify(['Customer fiber ID is missing']));
});

test('optional partner contact and our phone are omitted when blank and rendered once when present', () => {
  const absent = fixture();
  absent.circuits[0]!.partner.contact = { name: null, title: null, phone: null, email: null };
  absent.organization.primaryContact = { name: 'Nora NOC', title: null, phone: '   ', email: 'noc@example.invalid' };
  // The template: the partner's "Contact" row, and our phone as "Tel:" in the letterhead.
  const absentHtml = renderLoa(absent, { circuitId: canonicalCircuitId, generatedAt }).html;
  assert.doesNotMatch(absentHtml, /<th>Contact<\/th>/);
  assert.doesNotMatch(absentHtml, /Tel: /);

  const presentHtml = renderLoa(fixture(), { circuitId: canonicalCircuitId, generatedAt }).html;
  assert.equal(count(presentHtml, '<th>Contact</th>'), 1);
  assert.equal(count(presentHtml, 'Tel: '), 1);
});

test('placeholder values are omitted and unsafe exact circuit codes fail closed', () => {
  const placeholders = fixture();
  placeholders.organization.address = 'TBD';
  placeholders.organization.primaryContact = { name: 'N/A', title: '-', phone: 'unknown', email: 'none' };
  placeholders.circuits[0]!.partner.contact = { name: 'TBA', title: 'na', phone: '', email: 'N/A' };
  const html = renderLoa(placeholders, { circuitId: canonicalCircuitId, generatedAt }).html;
  assert.doesNotMatch(html, />\s*(?:TBD|TBA|N\/A|NA|none|unknown|-)\s*</i);
  assert.doesNotMatch(html, /Partner contact|Our contact name|Our contact title|Our phone|Our contact email/);

  const unsafeCode = fixture();
  unsafeCode.circuits[0]!.code = '../unsafe/code';
  assert.throws(() => renderLoa(unsafeCode, { circuitId: canonicalCircuitId, generatedAt }), (error: unknown) =>
    error instanceof LoaError && error.code === 'INVALID_SELECTION');
});

test('every interpolation is escaped and unrelated secret/raw-error canaries are absent', () => {
  const view = fixture();
  const hostile = '<script src="https://network-canary.invalid/x.js">LEAK_HTML_CANARY</script>';
  view.organization.legalName = hostile;
  view.site.displayName = hostile;
  view.facility.provider = hostile;
  view.facility.address = hostile;
  view.facility.cage = hostile;
  view.facility.cabinet = hostile;
  view.facility.demarcPanel = hostile;
  view.connections[0]!.panel.panel.name = hostile;
  view.connections[0]!.panel.port.label = hostile;
  view.connections[0]!.segments[0]!.mediaType = hostile;
  view.connections[0]!.segments[0]!.cableType = hostile;
  view.circuits[0]!.name = hostile;
  view.circuits[0]!.reference = hostile;
  view.circuits[0]!.providerReference = hostile;
  view.circuits[0]!.partner.company = hostile;
  view.circuits[0]!.partner.contact = { name: hostile, title: hostile, phone: hostile, email: hostile };
  view.organization.primaryContact = { name: hostile, title: hostile, phone: hostile, email: hostile };
  view.organization.signatory = { name: hostile, title: hostile, phone: hostile, email: hostile };
  view.settings.accounts = [{ username: 'SECRET_VALUE_CANARY', role: null, privilegeLevel: null, description: null, password: { kind: 'secret', key: 'SECRET_KEY_CANARY' } }];
  view.connectionDiagnostics.push({ id: 'RAW_ERROR_CANARY', patchIds: [], segments: [], reasons: ['orphan'], panels: [] });

  const html = renderLoa(view, { circuitId: canonicalCircuitId, generatedAt }).html;
  assert.doesNotMatch(html, /<script|src="https:\/\/network-canary/);
  assert.match(html, /&lt;script src=&quot;https:\/\/network-canary\.invalid/);
  assert.doesNotMatch(html, /SECRET_VALUE_CANARY|SECRET_KEY_CANARY|RAW_ERROR_CANARY/);
});

test('LOA PDF uses the exact escaped HTML with JavaScript and network disabled', async () => {
  const events: string[] = [];
  let suppliedHtml = '';
  const browserProvider = async () => ({
    newContext: async (options: unknown) => {
      events.push(JSON.stringify(options));
      return {
        newPage: async () => ({
          route: async (pattern: string) => { events.push(`route:${pattern}`); },
          setDefaultTimeout: () => undefined,
          setContent: async (html: string) => { suppliedHtml = html; },
          pdf: async () => Buffer.from(`%PDF\n${suppliedHtml}`),
          close: async () => undefined,
        }),
        close: async () => undefined,
      };
    },
    close: async () => undefined,
  });
  const view = fixture();
  view.settings.accounts = [{ username: 'PDF_SECRET_VALUE_CANARY', role: null, privilegeLevel: null, description: null, password: { kind: 'secret', key: 'PDF_SECRET_KEY_CANARY' } }];
  const rendered = renderLoa(view, { circuitId: canonicalCircuitId, generatedAt });
  const pdf = await renderLoaPdf(view, { circuitId: canonicalCircuitId, generatedAt, rendered, browserProvider: browserProvider as never });
  assert.equal(suppliedHtml, rendered.html);
  assert.equal(pdf.buffer.subarray(0, 4).toString(), '%PDF');
  assert.match(pdf.buffer.toString(), /Partner Telecom/);
  assert.doesNotMatch(pdf.buffer.toString(), /PDF_SECRET_VALUE_CANARY|PDF_SECRET_KEY_CANARY/);
  assert.ok(events.some(event => event.includes('"javaScriptEnabled":false')));
  assert.ok(events.includes('route:**/*'));
});

test('real LOA PDF has no footer-only or near-blank page', async () => {
  const view = fixture();
  view.organization.signatory = null;
  const pdf = await renderLoaPdf(view, { circuitId: canonicalCircuitId, generatedAt });
  const pages = assertNoNearBlankPdfPages(pdf.buffer);
  recordPdfEvidence('representative-loa-v5-pagination-repair', pdf.buffer, pages);
  const decodedText = pages.map(page => page.text).join('\n');
  assert.equal(count(decodedText, editableCircuitReference), 2, 'decoded PDF shows the circuit ID in the Re block and the Circuit ID row');
  assert.equal(count(decodedText, 'Issued 2026-10-12 · Valid through'), pages.length, 'the footer is drawn once per page, not twice on top of itself');
  assert.ok(/LOA reference/i.test(decodedText) && count(decodedText, `LOA-${legacyCircuitId}-2026-10-12`) >= 2 && decodedText.includes(`LOA-${legacyCircuitId}-2026-10-12 · Issued 2026-10-12`), "the reference is in the header field and the page footer");
});

test('deliberately long LOA content remains complete and substantive across real PDF pages', async () => {
  const view = fixture();
  const markers = Array.from({ length: 360 }, (_, index) => `FLOW${String(index).padStart(4, '0')}`);
  view.facility.address = `LONGSTART ${markers.join(' ')} LONGEND`;
  const pdf = await renderLoaPdf(view, { circuitId: canonicalCircuitId, generatedAt });
  const pages = assertNoNearBlankPdfPages(pdf.buffer);
  recordPdfEvidence('long-loa-v5-pagination-repair', pdf.buffer, pages);
  assert.ok(pages.length > 1, 'bounded long content must exercise legitimate multi-page output');
  const normalizedText = pages.map(page => page.text).join('').replace(/\s/g, '');
  // In this layout the address sits in a table cell next to another, so a page break can interleave them: check nothing is clipped.
  assert.ok(['LONGSTART', ...markers, 'LONGEND'].every(marker => normalizedText.includes(marker)), 'all long content must remain decoded and unclipped');
  assert.equal(count(normalizedText, editableCircuitReference), 2, 'long PDF shows the circuit ID in the Re block and the Circuit ID row');
  const references = pages.flatMap(page => page.references);
  assert.ok(references.length >= 1 && normalizedText.includes(`LOA-${legacyCircuitId}-2026-10-12`), "the LOA reference field is printed");
  const referencePage = pages.find(page => page.references.length > 0);
  assert.ok(referencePage && referencePage.substantiveBlocks.length >= 2, 'LOA reference must remain with substantive context');
});

test('LOA eligibility in the sample is derived from current views and every eligible candidate renders without near-blank pages', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'loa-current-'));
  chmodSync(dir, 0o700);
  const keyFile = join(dir, 'secret.key');
  loadSecretKey(keyFile, { create: true });
  const store = storeWith(sample, join(dir, 'loa.sqlite'), keyFile);
  try {
    const views = store.snapshot().sites.map(site => buildSiteOutputView(store, site.id));
    const candidates = views.flatMap(view => view.circuits
      .filter(circuit => circuit.type === 'dzx' && circuit.ourRole === 'z_side')
      .map(circuit => ({ view, circuit })));
    const eligible = candidates.filter(({ view, circuit }) => loaBlockers(view, circuit.circuitId).length === 0);
    assert.deepEqual(candidates.map(({ view, circuit }) => [circuit.code, loaBlockers(view, circuit.circuitId)]).sort(), [
      ['DZX-ABC-1', []],
      ['DZX-ABC-2', ['Partner company is missing']],
      ['DZX-DEF', ['Panel port is missing (circuit not patched)']],
    ]);
    for (const [index, { view, circuit }] of eligible.entries()) {
      const rendered = renderLoa(view, { circuitId: circuit.circuitId, generatedAt });
      assert.match(rendered.html, /Letter of Authorization/);
      assert.deepEqual(rendered.issues, []);
      const reference = circuit.reference!;
      assert.notEqual(reference, circuit.code, 'the circuit ID people quote is not the fiber\'s own code');
      const reBlock = /<td class="address-re">([\s\S]*?)<\/td>/.exec(rendered.html)?.[1];
      assert.ok(reBlock && reBlock.includes(reference), 'the RE block shows the circuit ID');
      assert.equal(count(rendered.html, reference), 2, 'the HTML shows the circuit ID twice');
      const pdf = await renderLoaPdf(view, { circuitId: circuit.circuitId, generatedAt, rendered });
      const pages = assertNoNearBlankPdfPages(pdf.buffer);
      const decodedText = pages.map(page => page.text).join('\n');
      assert.equal(count(decodedText, reference), 2, 'the PDF shows the circuit ID twice');
      assert.ok(decodedText.includes(`LOA-${circuit.code}-2026-10-12 · Issued 2026-10-12`), 'the PDF carries the reference in the page footer');
      recordPdfEvidence(`eligible-${String(index + 1).padStart(2, '0')}`, pdf.buffer, pages);
    }
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the exact LOA request parser rejects extras, duplicates, accessors, inherited and proxy-hostile bodies', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  assert.deepEqual(parseLoaRequest({ siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['pdf'] }), { siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['pdf'] });
  for (const body of [
    { siteId: 'site-a', circuitId: canonicalCircuitId, formats: [] },
    { siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['pdf', 'pdf'] },
    { siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['html'] },
    { siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['pdf'], extra: true },
    Object.create({ siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['pdf'] }),
    Object.defineProperty({ siteId: 'site-a', circuitId: canonicalCircuitId }, 'formats', { enumerable: true, get: () => ['pdf'] }),
    new Proxy({}, { ownKeys: () => { throw new Error('RAW_PROXY_CANARY'); } }),
    revoked.proxy,
  ]) assert.equal(parseLoaRequest(body), null);
});

test('registered LOA route retains safe success/failure generations and safe downloads', async t => {
  const view = fixture();
  let snapshot = {
    sites: [{ id: 'site-a', name: 'Site A' }, { id: 'site-b', name: 'Site B' }],
    circuits: [{ id: canonicalCircuitId }, { id: 'circuit-other' }],
    archivedRecords: [] as Array<{ kind: string; id: string }>,
  };
  let pdfFailure: Error | null = null;
  const store = new CanonicalStore(':memory:');
  Object.defineProperty(store, 'snapshot', { value: () => snapshot });
  const app = express();
  app.use(express.json());
  let pdfRenderCount = 0;
  app.use('/api/outputs', createOutputRoutes(store as never, {
    buildLoaView: (_store, siteId) => siteId === 'site-a' ? structuredClone(view) : { ...structuredClone(view), source: { siteId }, circuits: [] },
    renderLoaPdf: async (_view, options) => {
      pdfRenderCount += 1;
      if (pdfFailure) throw pdfFailure;
      return { buffer: Buffer.from('%PDF-route-safe'), fileName: `LOA-${legacyCircuitId}-${options.generatedAt.slice(0, 10)}.pdf`, issues: [] };
    },
  }));
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(error => { store.close(); error ? reject(error) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  const request = async (body: unknown) => {
    const response = await fetch(`${base}/api/outputs/loa`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { response, json: await response.json() as any };
  };

  const success = await request({ siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['pdf'] });
  assert.equal(success.response.status, 201, 'success proves route registration separately from 404 behavior');
  assert.equal(success.json.data.kind, 'loa');
  assert.deepEqual(
    { sourceVersion: success.json.data.sourceVersion, templateVersion: success.json.data.templateVersion, profileVersion: success.json.data.profileVersion },
    { sourceVersion: 5, templateVersion: 'loa@1', profileVersion: null },
  );
  assert.equal(success.json.data.circuitId, canonicalCircuitId);
  assert.deepEqual(success.json.data.formats, ['pdf']);
  assert.equal(success.json.data.files.length, 1);
  const sourceResponse = await fetch(`${base}/api/outputs/${success.json.data.id}/source`).then(response => response.json()) as any;
  assert.deepEqual(Object.keys(sourceResponse.data).sort(), ['options', 'profileVersion', 'sha256', 'sourceVersion', 'templateVersion', 'view'].sort());
  assert.deepEqual(
    { sourceVersion: sourceResponse.data.sourceVersion, templateVersion: sourceResponse.data.templateVersion, profileVersion: sourceResponse.data.profileVersion },
    { sourceVersion: 5, templateVersion: 'loa@1', profileVersion: null },
  );
  const file = success.json.data.files[0];
  assert.match(file.filename, /^LOA-DZX-CUSTOMER-LEGACY-\d{4}-\d{2}-\d{2}\.pdf$/);
  const download = await fetch(base + file.url);
  const bytes = Buffer.from(await download.arrayBuffer());
  assert.equal(download.headers.get('content-type'), 'application/pdf');
  assert.equal(download.headers.get('content-length'), String(bytes.byteLength));
  assert.match(download.headers.get('content-disposition') ?? '', /^attachment; filename="LOA-DZX-CUSTOMER-LEGACY-\d{4}-\d{2}-\d{2}\.pdf"$/);
  assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
  assert.equal((await fetch(`${base}/api/outputs/not-${success.json.data.id}/files/${file.url.split('/').at(-1)}`)).status, 404);
  assert.equal((await fetch(`${base}/api/outputs/${success.json.data.id}/files/not-${file.url.split('/').at(-1)}`)).status, 404);

  for (const body of [
    { siteId: 'missing', circuitId: canonicalCircuitId, formats: ['pdf'] },
    { siteId: 'site-a', circuitId: 'missing', formats: ['pdf'] },
    { siteId: 'site-b', circuitId: canonicalCircuitId, formats: ['pdf'] },
  ]) {
    const failure = await request(body);
    assert.equal(failure.response.status, 400, JSON.stringify(body));
    assert.deepEqual(failure.json.data?.files ?? [], []);
  }

  view.circuits[0]!.code = null;
  const blocked = await request({ siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['pdf'] });
  assert.equal(blocked.response.status, 400);
  assert.deepEqual(blocked.json.data?.files ?? [], []);
  assert.equal(pdfRenderCount, 1, 'blocked LOA never reaches PDF generation');
  view.circuits[0]!.code = legacyCircuitId;

  snapshot = { ...snapshot, archivedRecords: [{ kind: 'site', id: 'site-a' }] };
  assert.equal((await request({ siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['pdf'] })).response.status, 400);
  snapshot = { ...snapshot, archivedRecords: [{ kind: 'circuit', id: canonicalCircuitId }] };
  assert.equal((await request({ siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['pdf'] })).response.status, 400);
  snapshot = { ...snapshot, archivedRecords: [] };

  const rawCanaries = ['RAW_MESSAGE_CANARY', 'RAW_STACK_CANARY', 'RAW_CAUSE_CANARY', '/private/path/RAW_PATH_CANARY', 'renderer.internal', 'SELECT * FROM secrets', 'REQUEST_BODY_CANARY', 'SECRET_CANARY'];
  const raw = new Error(rawCanaries[0]);
  raw.stack = rawCanaries[1]!;
  (raw as Error & { cause?: unknown }).cause = rawCanaries.slice(2);
  pdfFailure = raw;
  const failed = await request({ siteId: 'site-a', circuitId: canonicalCircuitId, formats: ['pdf'] });
  pdfFailure = null;
  assert.equal(failed.response.status, 500);
  assert.equal(failed.json.code, 'GENERATION_FAILED');
  assert.equal(failed.json.message, 'LOA output generation failed');
  assert.equal(failed.json.data.status, 'failed');
  assert.deepEqual(failed.json.data.files, []);
  const retained = await fetch(`${base}/api/outputs/${failed.json.data.id}`).then(response => response.json()) as any;
  const serialized = JSON.stringify([failed.json, retained, [...failed.response.headers]]);
  for (const canary of rawCanaries) assert.equal(serialized.includes(canary), false, canary);
});

test('the LOA uses the configured logo, or none', () => {
  try {
    setLoaLogo({ mimeType: 'image/svg+xml', base64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64') });
    assert.match(renderLoa(fixture(), { circuitId: canonicalCircuitId, generatedAt }).html, /<img class="letterhead-logo" src="data:image\/svg\+xml;base64,/);
    setLoaLogo(null);
    const html = renderLoa(fixture(), { circuitId: canonicalCircuitId, generatedAt }).html;
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /class="letterhead-name"/, 'the letterhead keeps the company name');
  } finally {
    setLoaLogo(DEFAULT_LOA_LOGO);
  }
});
