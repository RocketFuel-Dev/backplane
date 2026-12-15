import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { createApp } from '../src/app';
import { CanonicalStore } from '../src/canonical/store';
import { createSite } from '../src/canonical/site-store';
import { change } from './fixtures/model';
import { renderInstallationRunbookPdf } from '../src/outputs/renderInstallationRunbookPdf';
import { buildSiteOutputView } from '../src/outputs/buildSiteOutputView';

test('the app serves its routes from the database', async t => {
  const store = new CanonicalStore(':memory:');
  change(store, createSite, { name: 'AAA Site' });
  let pdfFailure: Error | null = null;
  let pdfGate: Promise<void> | null = null;
  let signalPdfStarted: (() => void) | null = null;
  let stagingPdfFailure: Error | null = null;
  let stagingHostnameOverride: string | null = null;
  const server = http.createServer(createApp(store, {
    buildStagingView: (outputStore, siteId) => {
      const view = buildSiteOutputView(outputStore, siteId);
      if (stagingHostnameOverride !== null) view.device = {
        deviceId: 'unsafe-device', hostname: stagingHostnameOverride, manufacturer: 'Arista', model: '7280CR3A-32S',
        serial: null, hardwareProfile: 'arista-7280cr3a-32s-physical@1', position: null, installed: false,
        osVersion: null, osImageUrl: null, unsupportedTransceiver: null,
      };
      return view;
    },
    renderInstallationPdf: async (_view, options) => {
      signalPdfStarted?.();
      if (pdfGate) await pdfGate;
      if (pdfFailure) {
        const failure = pdfFailure;
        return renderInstallationRunbookPdf(_view, {
          ...options,
          browserProvider: async () => { throw failure; },
          timeoutMs: 20,
        });
      }
      return {
        buffer: Buffer.from('%PDF-http-contract'),
        fileName: `aaa-site-${options.scope}-${options.generatedAt.slice(0, 10)}.pdf`,
        issues: [],
      };
    },
    renderStagingPdf: async (_view, options) => {
      if (stagingPdfFailure) throw stagingPdfFailure;
      return {
        buffer: Buffer.from('%PDF-staging-http-contract'),
        fileName: `aaa-site-${options.scope}-${options.generatedAt.slice(0, 10)}.pdf`,
        sections: options.scope === 'staging-minimal' ? ['console-setup', 'hardware-verification', 'staging-verification'] : [],
        issues: [],
      };
    },
  }));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => { server.closeAllConnections(); server.close(e => { store.close(); e ? reject(e) : resolve(); }); }));
  const base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  const json = async (path: string, init?: RequestInit) => { const r = await fetch(base + path, init); return { status: r.status, body: await r.json() as any, headers: r.headers }; };

  const health = await json('/health');
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');

  const sites = await json('/api/sites');
  assert.deepEqual(sites.body.data.items.map((s: any) => s.name), ['AAA Site']);
  const site = await json(`/api/sites/${sites.body.data.items[0].id}`);
  assert.equal(site.body.data.metadata.name, 'AAA Site');
  assert.deepEqual(site.body.data.patch_matrix.connections, []);
  assert.equal((await json('/api/sites/NOPE')).status, 404);

  const installation = await json('/api/outputs/installation', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', formats: ['html'] }),
  });
  assert.equal(installation.status, 201);
  assert.equal(installation.body.success, true);
  assert.equal(installation.body.data.kind, 'installation');
  assert.deepEqual(
    { sourceVersion: installation.body.data.sourceVersion, templateVersion: installation.body.data.templateVersion, profileVersion: installation.body.data.profileVersion },
    { sourceVersion: 5, templateVersion: 'installation@1', profileVersion: null },
  );
  assert.equal(installation.body.data.siteName, 'AAA Site');
  assert.equal('layers' in installation.body.data, false);
  assert.deepEqual(installation.body.data.formats, ['html']);
  assert.equal(installation.body.data.status, 'incomplete');
  assert.ok(installation.body.data.issues.some((issue: any) => issue.field === 'site.location'));
  assert.equal(installation.body.data.files.length, 1);
  assert.equal(installation.body.data.files[0].format, 'html');
  assert.match(installation.body.data.files[0].filename, /^aaa-site-rack-and-stack-\d{4}-\d{2}-\d{2}\.html$/);
  const artifact = await fetch(base + installation.body.data.files[0].url);
  assert.equal(artifact.status, 200);
  assert.match(artifact.headers.get('content-disposition') ?? '', /^attachment; filename="[a-z0-9.-]+\.html"$/);
  assert.match(await artifact.text(), /Physical Installation Checklist/);   // the old generator's runbook (renderInstallationRunbook)

  // Markdown is kept as a file of its own, next to the HTML.
  const both = await json('/api/outputs/installation', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', formats: ['markdown', 'html'] }),
  });
  assert.equal(both.status, 201);
  assert.deepEqual(both.body.data.files.map((file: any) => [file.format, file.mimeType]), [['html', 'text/html; charset=utf-8'], ['markdown', 'text/markdown; charset=utf-8']]);
  assert.match(both.body.data.files[1].filename, /^aaa-site-rack-and-stack-\d{4}-\d{2}-\d{2}\.md$/);
  assert.match(await fetch(base + both.body.data.files[1].url).then(response => response.text()), /^## Physical Installation Checklist$/m);

  for (const formats of [['pdf'], ['html', 'pdf']] as const) {
    const generated = await json('/api/outputs/installation', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', formats }),
    });
    assert.equal(generated.status, 201);
    assert.deepEqual(generated.body.data.formats, formats);
    assert.deepEqual(generated.body.data.files.map((file: any) => file.format), formats);
    const pdfFile = generated.body.data.files.find((file: any) => file.format === 'pdf');
    const pdf = await fetch(base + pdfFile.url);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.match(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), /^%PDF/);
  }

  let releasePdf!: () => void;
  pdfGate = new Promise<void>(resolve => { releasePdf = resolve; });
  const pdfStarted = new Promise<void>(resolve => { signalPdfStarted = resolve; });
  const waitingPdf = json('/api/outputs/installation', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', formats: ['pdf'] }),
  });
  await pdfStarted;
  const unrelatedWrite = await json('/api/settings/company-information', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ legal_name: 'Concurrent LLC', short_name: 'C', business_address: '', contact: { primary: {}, authorized_signatory: {} } }) });
  assert.equal(unrelatedWrite.status, 200, 'PDF rendering holds no SQLite write transaction');
  releasePdf(); pdfGate = null; signalPdfStarted = null;
  assert.equal((await waitingPdf).status, 201);

  const staging = await json('/api/outputs/staging', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'staging-minimal', formats: ['html', 'pdf'] }),
  });
  assert.equal(staging.status, 201);
  assert.equal(staging.body.data.kind, 'staging');
  assert.deepEqual(
    { sourceVersion: staging.body.data.sourceVersion, templateVersion: staging.body.data.templateVersion, profileVersion: staging.body.data.profileVersion },
    { sourceVersion: 5, templateVersion: 'staging@1', profileVersion: null },
  );
  assert.deepEqual(staging.body.data.sections, ['console-setup', 'hardware-verification', 'staging-verification']);
  assert.equal('layers' in staging.body.data, false);
  assert.deepEqual(staging.body.data.formats, ['html', 'pdf']);
  assert.deepEqual(staging.body.data.files.map((file: any) => file.format), ['html', 'pdf']);
  const stagingHtml = await fetch(base + staging.body.data.files.find((file: any) => file.format === 'html').url);
  assert.match(await stagingHtml.text(), />Staging Sign-off</);   // the old generator's runbook (renderStagingRunbook)

  const customStaging = await json('/api/outputs/staging', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'staging-custom', formats: ['html'], sections: ['staging-verification', 'console-setup'] }),
  });
  assert.equal(customStaging.status, 201);
  assert.deepEqual(customStaging.body.data.sections, ['console-setup', 'staging-verification']);
  assert.equal('layers' in customStaging.body.data, false);

  stagingHostnameOverride = 'safe-host\nreload now';
  const unsafeStaging = await json('/api/outputs/staging', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'staging-custom', formats: ['html', 'pdf'], sections: ['config-backup-usb'] }),
  });
  stagingHostnameOverride = null;
  assert.equal(unsafeStaging.status, 400);
  assert.equal(unsafeStaging.body.code, 'INVALID_COMMAND_DATA');
  assert.equal(unsafeStaging.body.message, 'Staging command data is invalid');
  assert.equal(unsafeStaging.body.data.status, 'failed');
  assert.deepEqual(unsafeStaging.body.data.files, []);
  assert.equal(JSON.stringify(unsafeStaging.body).includes('reload now'), false);
  const recordedUnsafeStaging = await json(`/api/outputs/${unsafeStaging.body.data.id}`);
  assert.equal(recordedUnsafeStaging.status, 200);
  assert.deepEqual(recordedUnsafeStaging.body.data.files, []);
  assert.equal(JSON.stringify(recordedUnsafeStaging.body).includes('reload now'), false);

  // The old dialog's shipment preset and section are gone (shipments aren't in the model).
  for (const body of [
    { siteId: sites.body.data.items[0].id, scope: 'staging-with-shipment', formats: ['html'] },
    { siteId: sites.body.data.items[0].id, scope: 'staging-custom', formats: ['html'], sections: ['shipment-bom'] },
  ]) {
    const refused = await json('/api/outputs/staging', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(refused.status, 400, body.scope);
  }
  for (const body of [
    { siteId: sites.body.data.items[0].id, scope: 'staging-custom', formats: ['html'], sections: [] },
    { siteId: sites.body.data.items[0].id, scope: 'staging-minimal', formats: ['html'], sections: ['console-setup'] },
    { siteId: sites.body.data.items[0].id, scope: 'staging-minimal', formats: ['html'], layers: ['rack'] },
  ]) {
    const invalid = await json('/api/outputs/staging', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(invalid.status, 400, JSON.stringify(body));
    assert.equal(invalid.body.code, 'INVALID_REQUEST');
  }

  const stagingSensitiveDetail = '/home/alice/.cache/ms-playwright/staging-secret-host:9222';
  stagingPdfFailure = new Error(stagingSensitiveDetail);
  const stagingFailure = await json('/api/outputs/staging', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'staging-minimal', formats: ['pdf'] }),
  });
  stagingPdfFailure = null;
  assert.equal(stagingFailure.status, 500);
  assert.equal(stagingFailure.body.code, 'GENERATION_FAILED');
  assert.equal(stagingFailure.body.message, 'Staging output generation failed');
  assert.equal(stagingFailure.body.data.kind, 'staging');
  assert.deepEqual(stagingFailure.body.data.sections, ['console-setup', 'hardware-verification', 'staging-verification']);
  assert.equal('layers' in stagingFailure.body.data, false);
  assert.deepEqual(stagingFailure.body.data.files, []);
  assert.equal(JSON.stringify(stagingFailure.body).includes(stagingSensitiveDetail), false);

  let newestSharedGenerationId = '';
  for (let i = 0; i < 15; i += 1) {
    const retained = await json('/api/outputs/staging', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'staging-minimal', formats: ['html'] }),
    });
    assert.equal(retained.status, 201);
    newestSharedGenerationId = retained.body.data.id;
  }
  assert.equal((await json(`/api/outputs/${installation.body.data.id}`)).status, 200, 'history is not capped at twenty generations');
  assert.equal((await json(`/api/outputs/${newestSharedGenerationId}`)).status, 200);

  const invalidBodies = [
    { siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', format: 'html' },
    { siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', formats: [] },
    { siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', formats: ['html', 'html'] },
    { siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', formats: ['html'], connections: [] },
    { siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', formats: ['html'], connections: ['one', 'one'] },
    { siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', formats: ['html'], extra: true },
    { siteId: sites.body.data.items[0].id, scope: '__proto__', formats: ['html'] },
    { siteId: sites.body.data.items[0].id, scope: 'constructor', formats: ['html'] },
    { siteId: sites.body.data.items[0].id, scope: 'toString', formats: ['html'] },
  ];
  for (const body of invalidBodies) {
    const invalid = await json('/api/outputs/installation', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(invalid.status, 400, JSON.stringify(body));
    assert.equal(invalid.body.code, 'INVALID_REQUEST');
  }

  const invalidInstallation = await json('/api/outputs/installation', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ siteId: 'missing', scope: 'rack-and-stack' }),
  });
  assert.equal(invalidInstallation.status, 400);
  assert.equal(invalidInstallation.body.code, 'INVALID_REQUEST');

  const selectionFailure = await json('/api/outputs/installation', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'patching', formats: ['html'] }),
  });
  assert.equal(selectionFailure.status, 400);
  assert.equal(selectionFailure.body.code, 'INVALID_SELECTION');
  assert.equal(selectionFailure.body.data.status, 'failed');
  assert.deepEqual(selectionFailure.body.data.files, []);
  const recordedSelectionFailure = await json(`/api/outputs/${selectionFailure.body.data.id}`);
  assert.equal(recordedSelectionFailure.status, 200);
  assert.equal(recordedSelectionFailure.body.data.status, 'failed');
  assert.deepEqual(recordedSelectionFailure.body.data.files, []);
  assert.equal('url' in recordedSelectionFailure.body.data, false);

  const sensitiveRuntimeDetail = '/home/alice/.cache/ms-playwright/chromium on renderer.internal:9222';
  pdfFailure = new Error(sensitiveRuntimeDetail);
  const browserFailure = await json('/api/outputs/installation', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId: sites.body.data.items[0].id, scope: 'rack-and-stack', formats: ['pdf'] }),
  });
  pdfFailure = null;
  assert.equal(browserFailure.status, 500);
  assert.equal(browserFailure.body.code, 'GENERATION_FAILED');
  assert.equal(browserFailure.body.message, 'Installation output generation failed');
  assert.equal(browserFailure.body.data.error.code, 'GENERATION_FAILED');
  assert.equal(browserFailure.body.data.error.message, 'Installation output generation failed');
  assert.equal(JSON.stringify(browserFailure.body).includes(sensitiveRuntimeDetail), false);
  assert.equal(browserFailure.body.data.status, 'failed');
  assert.deepEqual(browserFailure.body.data.files, []);
  const recordedBrowserFailure = await json(`/api/outputs/${browserFailure.body.data.id}`);
  assert.equal(recordedBrowserFailure.status, 200);
  assert.equal(recordedBrowserFailure.body.data.status, 'failed');
  assert.equal(recordedBrowserFailure.body.data.error.code, 'GENERATION_FAILED');
  assert.equal(recordedBrowserFailure.body.data.error.message, 'Installation output generation failed');
  assert.equal(JSON.stringify(recordedBrowserFailure.body).includes(sensitiveRuntimeDetail), false);
  assert.deepEqual(recordedBrowserFailure.body.data.files, []);

  // The site and fiber forms are refused over someone else's newer save, and the refusal changes nothing.
  const send = (path: string, method: string, body: unknown) => json(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const siteId = sites.body.data.items[0].id;
  const loaded = site.body.data.revision;
  assert.equal((await send(`/api/sites/${siteId}`, 'PATCH', { revision: loaded, metadata: { location: 'First' } })).status, 200);
  const logged = store.changeLog().length;
  const staleSite = await send(`/api/sites/${siteId}`, 'PATCH', { revision: loaded, metadata: { location: 'Second' } });
  assert.equal(staleSite.status, 409);
  assert.match(staleSite.body.message, /changed by someone else/);
  assert.equal(store.changeLog().length, logged);
  assert.equal((await json(`/api/sites/${siteId}`)).body.data.metadata.location, 'First');

  const put = await json('/api/settings/company-information', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ legal_name: 'Example LLC', short_name: 'EX', business_address: '', contact: { primary: {}, authorized_signatory: {} } }) });
  assert.equal(put.status, 200);
  assert.equal((await json('/api/settings/company-information')).body.data.legal_name, 'Example LLC');

  // A change request is all or nothing: the fiber is created, then its ID is refused, and nothing is kept.
  const circuits = () => store.snapshot().circuits.length;
  const before = circuits();
  const bad = await json('/api/fibers', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ metadata: { name: 'Bad', type: 'dzx' }, circuit: { circuit_id: '#123' }, endpoints: [] }) });
  assert.equal(bad.status, 400);
  assert.equal(circuits(), before);
  // …and the next request still works.
  const good = await json('/api/fibers', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ metadata: { name: 'Good', type: 'dzx', provider: 'Equinix' }, circuit: { circuit_id: 'GOOD-1' }, connection_relationship: { partner_company: 'Acme' }, endpoints: [] }) });
  assert.equal(good.status, 201);
  assert.equal(good.body.data.id, 'GOOD-1');
  assert.equal(circuits(), before + 1);
  const fiberForm = { metadata: { name: 'Good', type: 'dzx', provider: 'Equinix' }, circuit: { circuit_id: 'GOOD-1' }, connection_relationship: { partner_company: 'Acme' }, endpoints: [] };
  const fiberLoaded = (await json('/api/fibers/GOOD-1')).body.data.revision;
  assert.equal((await send('/api/fibers/GOOD-1', 'PUT', { ...fiberForm, revision: fiberLoaded, metadata: { ...fiberForm.metadata, provider: 'Zayo' } })).status, 200);
  const staleFiber = await send('/api/fibers/GOOD-1', 'PUT', { ...fiberForm, revision: fiberLoaded, metadata: { ...fiberForm.metadata, provider: 'Lumen' } });
  assert.equal(staleFiber.status, 409);
  assert.equal((await json('/api/fibers/GOOD-1')).body.data.metadata.provider, 'Zayo');

  const archivedSite = store.snapshot().sites.find(candidate => candidate.id === sites.body.data.items[0].id)!;
  store.write({ type: 'testFixture', payload: { siteId: archivedSite.id } }, ({ db }) => {
    db.prepare("UPDATE sites SET archived_at = '2026-01-01T00:00:00.000Z', archive_reason = 'Output boundary test' WHERE id = ?").run(archivedSite.id);
  }, { archiving: true });
  const archivedOutput = await json('/api/outputs/installation', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId: archivedSite.id, scope: 'rack-and-stack', formats: ['html'] }),
  });
  assert.equal(archivedOutput.status, 400);
  assert.match(archivedOutput.body.message, /siteId.*archived/i);

  assert.equal((await fetch(`${base}/api/missing`)).status, 404);
  // An unknown address inside a route group falls through to the app's 404, for any method.
  for (const [path, method] of [['/api/sites/AAA-1/nothing', 'GET'], ['/api/fibers/nothing/here', 'POST'], ['/api/warehouse/nothing', 'DELETE'], ['/api/system/nothing', 'GET']] as const) {
    const missing = await fetch(`${base}${path}`, method === 'GET' ? {} : { method, headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(missing.status, 404, `${method} ${path}`);
    assert.equal((await missing.json() as any).success, false);
  }
  assert.equal((await fetch(`${base}/api/users`, { method: 'POST', body: 'wrong' })).status, 415);
});
