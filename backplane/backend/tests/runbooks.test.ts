// The runbooks ported from the old generator's templates, on the sample deployment: every option of the old Runbooks dialog
// renders on every site, no credential reaches it, the full runbook tells what the old one told, and the dialog's
// connection selection and Markdown download behave as the old ones did.
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { SiteOutputView } from '../../shared/outputView';
import { loadSecretKey } from '../src/secrets/crypto';
import { storeWith } from './fixtures/build';
import { sample, SAMPLE_SECRETS } from './fixtures/sample';
import { buildSiteOutputView } from '../src/outputs/buildSiteOutputView';
import { runbookMarkdown } from '../src/outputs/runbookMarkdown';
import { InstallationRunbookError } from '../src/outputs/renderInstallationRunbook';
import {
  INSTALLATION_SCOPES, INSTALLATION_SECTIONS, renderInstallationRunbook,
} from '../src/outputs/renderInstallationRunbook';
import { STAGING_SCOPES, STAGING_SECTIONS, renderStagingRunbook } from '../src/outputs/renderStagingRunbook';

const generatedAt = '2026-10-21T12:00:00.000Z';
const text = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

function withViews(run: (views: SiteOutputView[], secrets: string[]) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'runbooks-'));
  chmodSync(dir, 0o700);
  const keyFile = join(dir, 'secret.key');
  loadSecretKey(keyFile, { create: true });
  const store = storeWith(sample, join(dir, 'runbook.sqlite'), keyFile);
  try {
    run(store.snapshot().sites.map(site => buildSiteOutputView(store, site.id)), SAMPLE_SECRETS);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('every option of the old dialog renders on every site without a credential', () => {
  withViews((views, secrets) => {
    assert.equal(views.length, 3);
    for (const view of views) {
      const selection = { connectionIds: [view.connections[0]!.id] };
      const installation = [
        ...INSTALLATION_SCOPES.filter(scope => scope !== 'installation-custom')
          .map(scope => ({ scope, ...(scope === 'patching' || scope === 'rack-and-dia' ? selection : {}) })),
        ...INSTALLATION_SECTIONS.map(section => ({ scope: 'installation-custom' as const, sections: [section],
          ...(section === 'patch-matrix-partial' ? selection : {}) })),
      ];
      for (const options of installation) {
        const { html } = renderInstallationRunbook(view, { generatedAt, ...options });
        for (const secret of secrets) assert.equal(html.includes(secret), false, `${view.site.name} ${options.scope} carries a credential`);
        assert.match(html, /Installation Sign-off/);
      }
      const staging = [...STAGING_SCOPES.filter(scope => scope !== 'staging-custom').map(scope => ({ scope })),
        ...STAGING_SECTIONS.map(section => ({ scope: 'staging-custom' as const, sections: [section] }))];
      for (const options of staging) {
        const { html } = renderStagingRunbook(view, { generatedAt, ...options });
        for (const secret of secrets) assert.equal(html.includes(secret), false, `${view.site.name} ${options.scope} carries a credential`);
        assert.match(html, /Staging Sign-off/);
      }
    }
  });
});

test('the full runbook tells what the old one told, in its order', () => {
  withViews(views => {
    for (const view of views) {
      const html = renderInstallationRunbook(view, { scope: 'installation-full', generatedAt }).html;
      const body = text(html.split('>Appendix A: Production Configuration Template<')[0]!);
      for (const connection of view.connections) {
        const circuit = view.circuits.find(candidate => candidate.circuitId === connection.circuitId);
        if (circuit?.reference) assert.ok(body.includes(`${connection.switchInterface} ${circuit.reference}`), `${view.site.name}: ${connection.switchInterface} with its circuit`);
        if (connection.ip?.address) assert.ok(body.includes(connection.ip.address), `${view.site.name}: ${connection.switchInterface} address`);
        if (connection.ip?.remoteAddress) assert.ok(body.includes(connection.ip.remoteAddress), `${view.site.name}: neighbour of ${connection.switchInterface}`);
      }
      for (const entry of view.settings.allowlist ?? []) assert.ok(body.includes(entry.ip), `${view.site.name}: allowlisted ${entry.ip}`);
      for (const account of view.settings.accounts) assert.ok(body.includes(`${account.username} (${account.role})`), `${view.site.name}: account ${account.username}`);
      if (view.device?.osVersion) assert.ok(body.includes(`Correct EOS version (${view.device.osVersion})`));
      const order = ['Overview', 'Rack Installation Diagram', 'Physical Installation Checklist', 'Patch Matrix and Cable Connections',
        'Console Connection Setup', 'Network Configuration Deployment', 'Basic Connectivity Testing', 'Management Access Verification',
        'Validation Commands and Expected Results', 'Installation Sign-off', 'Appendix A: Production Configuration Template'];
      const at = order.map(heading => html.indexOf(`>${heading}</h`));
      assert.ok(at.every((position, i) => position > 0 && (i === 0 || position > at[i - 1]!)), `${view.site.name}: sections in the old order`);
      assert.match(html, /<img alt="Rack Installation Diagram" src="data:image\/svg\+xml;base64,/);
    }
  });
});

test('the management type: in-band without out-of-band management, out-of-band with it and its line', () => withViews(views => {
  const site = (code: string) => views.find(view => view.site.code === code)!;
  assert.deepEqual(['ABC-XY1', 'DEF-UV2'].map(code => site(code).management.type), ['inband', 'oob']);
  assert.match(text(renderInstallationRunbook(site('ABC-XY1'), { scope: 'installation-full', generatedAt }).html), /Single-IP In-band Management Public IP \(data\+mgmt\): 198\.51\.100\.2\/31/);
  assert.doesNotMatch(text(renderInstallationRunbook(site('DEF-UV2'), { scope: 'installation-full', generatedAt }).html), /In-band Management/);
  assert.equal(site('DEF-UV2').connections.find(c => c.switchInterface === 'Management1')!.connectionType, 'management_oob');
}));

test('ticked connections are the new work and the other installed ones context, as in the old dialog', () => {
  withViews(views => {
    const view = views.find(candidate => candidate.connections.filter(c => c.state === 'installed').length > 1)!;
    const [ticked, other] = view.connections.filter(connection => connection.state === 'installed');
    const html = renderInstallationRunbook(view, { scope: 'patching', generatedAt, connectionIds: [ticked!.id] }).html;
    const [context, work] = html.split('>New Connections to Install<');
    assert.match(context!, /Existing Connections \(Context Only\)/);
    assert.ok(context!.includes(`<td>${other!.switchInterface}</td>`) && !context!.includes(`<td>${ticked!.switchInterface}</td>`));
    assert.ok(work!.includes(`<strong>${ticked!.switchInterface}</strong>`));
    assert.doesNotMatch(html, /Appendix A/);
    for (const options of [{ scope: 'patching' as const }, { scope: 'installation-custom' as const, sections: ['patch-matrix-partial'] }]) {
      assert.throws(() => renderInstallationRunbook(view, { generatedAt, ...options }),
        (error: unknown) => error instanceof InstallationRunbookError && error.code === 'INVALID_SELECTION');
    }
    assert.throws(() => renderInstallationRunbook(view, { scope: 'patching', generatedAt, connectionIds: ['no-such-connection'] }),
      (error: unknown) => error instanceof InstallationRunbookError && error.code === 'CONNECTION_NOT_FOUND');
    assert.throws(() => renderInstallationRunbook(view, { scope: 'installation-custom', generatedAt, sections: ['no-such-section'] }),
      (error: unknown) => error instanceof InstallationRunbookError && error.code === 'INVALID_SELECTION');
  });
});


test('the Markdown download keeps headings, lists, tables, quotes and code', () => {
  const markdown = runbookMarkdown('<div class="container"><h2 id="x">Patch Matrix</h2><p><strong>Critical:</strong> Use this table</p>' +
    '<table><thead><tr><th>Port</th><th>Interface</th></tr></thead><tbody><tr><td><strong>Port 1</strong></td><td>Ethernet 1/1</td></tr></tbody></table>' +
    '<ul><li>[ ] <strong>Physical</strong><ul><li>Cable: [ ] Yes</li></ul></li></ul><blockquote><p><strong>Note:</strong> A &amp; B</p></blockquote>' +
    '<div class="highlight"><pre><code>show version\n! Expected: 4.32 &lt;ok&gt;\n</code></pre></div><hr /></div><footer>x</footer>');
  assert.equal(markdown, ['## Patch Matrix', '', '**Critical:** Use this table', '', '| Port | Interface |', '|---|---|', '| **Port 1** | Ethernet 1/1 |', '',
    '- [ ] **Physical**', '  - Cable: [ ] Yes', '', '> **Note:** A & B', '', '```', 'show version', '! Expected: 4.32 <ok>', '```', '', '---', ''].join('\n'));
});

test('the contact line and the footer come from the organisation settings', () => withViews(([view]) => {
  const render = (organization: Partial<SiteOutputView['organization']>) => text(renderInstallationRunbook(
    { ...view!, organization: { ...view!.organization, ...organization } }, { scope: 'installation-full', generatedAt }).html);
  const set = render({ shortName: 'EXN', runbookContact: 'netops@example.com' });
  assert.match(set, /Questions or issues\? Contact Network Engineering: netops@example\.com/);
  assert.match(set, /Generated by EXN BackPlane on 2026-10-21/);
  const unset = render({ shortName: null, runbookContact: null });
  assert.doesNotMatch(unset, /Questions or issues/);
  assert.match(unset, /Generated by BackPlane on 2026-10-21/);
  assert.doesNotMatch(text(renderStagingRunbook({ ...view!, organization: { ...view!.organization, shortName: null } }, { scope: 'staging-full', generatedAt }).html), /DGT/);
}));
