import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import type { SiteOutputView } from '../../shared/outputView';
import { renderHtmlPdf } from '../src/outputs/renderHtmlPdf';
import { InstallationRunbookError, renderInstallationRunbook } from '../src/outputs/renderInstallationRunbook';
import { renderInstallationRunbookPdf } from '../src/outputs/renderInstallationRunbookPdf';
import { closeServerRuntime, installServerShutdownHandlers } from '../src/server';

const generatedAt = '2026-10-07T12:00:00.000Z';

const within = async <T>(promise: Promise<T>, timeoutMs = 200): Promise<T> => Promise.race([
  promise,
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error('operation did not finish in time')), timeoutMs)),
]);

function pdfBrowser(contextClose: () => Promise<void>) {
  const page = {
    route: async () => undefined,
    setDefaultTimeout: () => undefined,
    setContent: async () => undefined,
    pdf: async () => Buffer.from('%PDF-bounded'),
  };
  const context = { newPage: async () => page, close: contextClose };
  return { newContext: async () => context };
}

function trackedPdfBrowserProvider(closeContext: (generation: number) => Promise<void>) {
  const liveBrowsers = new Set<number>();
  const liveContexts = new Set<string>();
  const livePages = new Set<string>();
  const events: string[] = [];
  let generations = 0;
  let contexts = 0;
  let maxLiveBrowsers = 0;

  const provider = async () => {
    const generation = ++generations;
    liveBrowsers.add(generation);
    maxLiveBrowsers = Math.max(maxLiveBrowsers, liveBrowsers.size);
    events.push(`browser:${generation}:open`);
    return {
      newContext: async () => {
        const contextId = `${generation}:${++contexts}`;
        liveContexts.add(contextId);
        events.push(`context:${contextId}:open`);
        const pageId = `${contextId}:page`;
        return {
          newPage: async () => {
            livePages.add(pageId);
            events.push(`page:${pageId}:open`);
            return {
              route: async () => undefined,
              setDefaultTimeout: () => undefined,
              setContent: async () => undefined,
              pdf: async () => Buffer.from('%PDF-tracked'),
              close: async () => { livePages.delete(pageId); },
            };
          },
          close: async () => {
            events.push(`context:${contextId}:close-start`);
            await closeContext(generation);
            livePages.delete(pageId);
            liveContexts.delete(contextId);
            events.push(`context:${contextId}:close-finish`);
          },
        };
      },
      close: async () => {
        events.push(`browser:${generation}:close`);
        for (const contextId of [...liveContexts]) {
          if (contextId.startsWith(`${generation}:`)) liveContexts.delete(contextId);
        }
        for (const pageId of [...livePages]) {
          if (pageId.startsWith(`${generation}:`)) livePages.delete(pageId);
        }
        liveBrowsers.delete(generation);
      },
    };
  };

  return {
    provider,
    resources: { liveBrowsers, liveContexts, livePages, events },
    generationCount: () => generations,
    maxLiveBrowserCount: () => maxLiveBrowsers,
  };
}

function trackedTeardownProvider(options: {
  closeContext: (generation: number) => Promise<void>;
  closeBrowser: (generation: number) => Promise<void>;
}) {
  const liveBrowsers = new Set<number>();
  const liveContexts = new Set<string>();
  const livePages = new Set<string>();
  const events: string[] = [];
  let generations = 0;
  let contexts = 0;
  let maxLiveBrowsers = 0;

  const dispose = (generation: number) => {
    for (const contextId of [...liveContexts]) {
      if (contextId.startsWith(`${generation}:`)) liveContexts.delete(contextId);
    }
    for (const pageId of [...livePages]) {
      if (pageId.startsWith(`${generation}:`)) livePages.delete(pageId);
    }
    liveBrowsers.delete(generation);
  };
  const provider = async () => {
    const generation = ++generations;
    liveBrowsers.add(generation);
    maxLiveBrowsers = Math.max(maxLiveBrowsers, liveBrowsers.size);
    events.push(`browser:${generation}:open`);
    return {
      newContext: async () => {
        const contextId = `${generation}:${++contexts}`;
        const pageId = `${contextId}:page`;
        liveContexts.add(contextId);
        events.push(`context:${contextId}:open`);
        return {
          newPage: async () => {
            livePages.add(pageId);
            events.push(`page:${pageId}:open`);
            return {
              route: async () => undefined,
              setDefaultTimeout: () => undefined,
              setContent: async () => undefined,
              pdf: async () => Buffer.from('%PDF-teardown'),
              close: async () => { livePages.delete(pageId); },
            };
          },
          close: async () => {
            events.push(`context:${contextId}:close-start`);
            await options.closeContext(generation);
            livePages.delete(pageId);
            liveContexts.delete(contextId);
            events.push(`context:${contextId}:close-finish`);
          },
        };
      },
      close: async () => {
        events.push(`browser:${generation}:close-start`);
        await options.closeBrowser(generation);
        dispose(generation);
        events.push(`browser:${generation}:close-finish`);
      },
      terminate: async () => {
        events.push(`browser:${generation}:terminate`);
        dispose(generation);
      },
    };
  };

  return {
    provider,
    resources: { liveBrowsers, liveContexts, livePages, events },
    generationCount: () => generations,
    maxLiveBrowserCount: () => maxLiveBrowsers,
  };
}

function fixture(): SiteOutputView {
  const panel = (id: string, name: string, portId: string, label: string) => ({
    kind: 'panelPort' as const,
    panel: { id, name },
    port: { id: portId, label },
  });
  const device = (id: string, name: string, _role: 'switch' | 'converter', portId: string, label: string) => ({
    kind: 'devicePort' as const,
    device: { id, name },
    port: { id: portId, label },
  });
  const planned = {
    id: 'path-planned', circuitId: 'circuit-dia', connectionType: 'dia' as const,
    description: 'Primary DIA', state: 'planned' as const,
    panel: panel('panel-a', 'Panel <A>', 'panel-a-1', 'A-01'),
    terminal: device('switch-a', 'Switch & Core', 'switch', 'switch-a-1', 'Ethernet 1/1'),
    segments: [
      { patchId: 'patch-panel-converter', state: 'planned' as const, inProgress: false, legacyStatus: null, a: panel('panel-a', 'Panel <A>', 'panel-a-1', 'A-01'), b: device('converter-a', 'Converter > One', 'converter', 'converter-a-1', 'Line 1'), connectorType: 'LC', cableType: 'SMF', mediaType: 'single-mode', latency: null, assignedItems: [] },
      { patchId: 'patch-converter-switch', state: 'planned' as const, inProgress: false, legacyStatus: null, a: device('converter-a', 'Converter > One', 'converter', 'converter-a-2', 'Line 2'), b: device('switch-a', 'Switch & Core', 'switch', 'switch-a-1', 'Ethernet 1/1'), connectorType: 'LC', cableType: 'SMF', mediaType: 'single-mode', latency: null, assignedItems: [] },
    ],
    switchInterface: 'Ethernet 1/1', ip: { address: '192.0.2.2/31', remoteAddress: null, gateway: '192.0.2.3', provider: null, providerCircuitId: null, circuitName: null, accessControl: null, dnsServers: [], extraPrefixes: [] },
  };
  const installed = {
    id: 'path-installed', circuitId: 'circuit-wave', connectionType: 'wave' as const,
    description: 'Existing wave', state: 'installed' as const,
    panel: panel('panel-b', 'Panel B', 'panel-b-1', 'B-01'),
    terminal: device('switch-a', 'Switch & Core', 'switch', 'switch-a-2', 'Ethernet 2/1'),
    segments: [
      { patchId: 'patch-installed', state: 'installed' as const, inProgress: false, legacyStatus: 'installed', a: panel('panel-b', 'Panel B', 'panel-b-1', 'B-01'), b: device('switch-a', 'Switch & Core', 'switch', 'switch-a-2', 'Ethernet 2/1'), connectorType: 'LC', cableType: 'SMF', mediaType: 'single-mode', latency: null, assignedItems: [] },
    ],
    switchInterface: 'Ethernet 2/1', ip: { address: '198.51.100.2/31', remoteAddress: '198.51.100.3', gateway: '198.51.100.3', provider: null, providerCircuitId: null, circuitName: null, accessControl: null, dnsServers: [], extraPrefixes: [] },
  };
  return {
    version: 5,
    source: { siteId: 'site-a' },
    organization: { legalName: 'Example Networks', shortName: 'EX', address: null, primaryContact: null, signatory: null },
    site: { name: 'Site <One>', code: null, displayName: 'Site <One>', location: null, rackLocation: null, rackDimensions: null, deployedDate: null, status: 'planned' },
    facility: { provider: null, facilityId: null, address: null, cage: null, cabinet: null, demarcPanel: null },
    power: null,
    device: { deviceId: 'switch-a', hostname: 'switch-a', manufacturer: 'Arista', model: '7280CR3A-32S', serial: null, hardwareProfile: 'arista-7280cr3a-32s-physical@1', position: null, installed: false, osVersion: null, osImageUrl: null, unsupportedTransceiver: null },
    panels: [{ panelId: 'panel-a', name: 'Panel <A>', portLabels: ['A-01'] }, { panelId: 'panel-b', name: 'Panel B', portLabels: ['B-01'] }],
    connections: [planned, installed],
    connectionDiagnostics: [{
      id: 'diagnostic-broken', patchIds: ['patch-broken'], segments: [{
        patchId: 'patch-broken', state: 'planned', inProgress: false, legacyStatus: null,
        a: panel('panel-a', 'Panel <A>', 'panel-a-2', 'A-02'),
        b: panel('panel-b', 'Panel B', 'panel-b-2', 'B-02'),
        connectorType: null, cableType: null, mediaType: null, latency: null, assignedItems: [],
      }], panels: [], reasons: ['disconnected'],
    }],
    circuits: [
      { circuitId: 'circuit-dia', code: null, type: 'dia', name: 'DIA', legacyType: null, reference: null, provider: 'Transit & Co', providerReference: null, bandwidth: null, status: null, installedDate: null, ourRole: 'a_side', partner: { company: null, contact: null }, endpoints: [] },
      { circuitId: 'circuit-wave', code: null, type: 'wave', name: 'Wave', legacyType: null, reference: null, provider: null, providerReference: null, bandwidth: null, status: null, installedDate: null, ourRole: null, partner: { company: null, contact: null }, endpoints: [] },
    ],
    management: { type: 'inband', routerIp: '192.0.2.1', oob: null },
    settings: { accounts: [{ username: 'operator', role: 'network-admin', privilegeLevel: 15, description: null, password: { kind: 'secret', key: 'fixture-account-hash' } }], allowlist: [], syslog: null, snmp: null },
    inventory: [],
  };
}

test('PDF generation applies browser isolation, bounded page lifecycle, and closes resources', async () => {
  const events: string[] = [];
  let suppliedHtml = '';
  const page = {
    route: async (pattern: string) => { events.push(`route:${pattern}`); },
    setDefaultTimeout: (value: number) => events.push(`timeout:${value}`),
    setContent: async (html: string) => { suppliedHtml = html; events.push('content'); },
    pdf: async () => { events.push('pdf'); return Buffer.from('%PDF-isolated'); },
    close: async () => { events.push('page-close'); },
  };
  const context = { newPage: async () => page, close: async () => { events.push('context-close'); } };
  const browser = { newContext: async (options: unknown) => { events.push(`context:${JSON.stringify(options)}`); return context; } };
  const pdf = await renderInstallationRunbookPdf(fixture(), {
    scope: 'rack-and-stack', generatedAt, browserProvider: async () => browser as never,
  });
  assert.equal(pdf.buffer.toString(), '%PDF-isolated');
  assert.ok(events.some(event => event.includes('"javaScriptEnabled":false')));
  assert.ok(events.includes('route:**/*'));
  assert.ok(events.includes('context-close'));
  assert.equal(suppliedHtml, renderInstallationRunbook(fixture(), { scope: 'rack-and-stack', generatedAt }).html, 'PDF receives the exact HTML document');
});

test('PDF generation classifies browser runtime details as a sanitized operational failure', async () => {
  const sensitive = '/home/alice/.cache/ms-playwright/chromium on renderer.internal';
  await assert.rejects(
    renderInstallationRunbookPdf(fixture(), {
      scope: 'rack-and-stack', generatedAt,
      browserProvider: async () => { throw new Error(sensitive); },
    }),
    (error: unknown) => error instanceof Error &&
      !(error instanceof InstallationRunbookError) &&
      (error as Error & { code?: string }).code === 'GENERATION_FAILED' &&
      error.message === 'Installation output generation failed' &&
      !error.message.includes(sensitive),
  );
});

test('a rejected context close cannot leak PDF capacity', async () => {
  const rejectingProvider = async () => pdfBrowser(async () => { throw new Error('close failed'); }) as never;
  await Promise.allSettled([
    renderHtmlPdf('<p>one</p>', { browserProvider: rejectingProvider, timeoutMs: 20 }),
    renderHtmlPdf('<p>two</p>', { browserProvider: rejectingProvider, timeoutMs: 20 }),
  ]);

  const buffer = await within(renderHtmlPdf('<p>recovered</p>', {
    browserProvider: async () => pdfBrowser(async () => undefined) as never,
    timeoutMs: 20,
  }));
  assert.equal(buffer.toString(), '%PDF-bounded');
});

test('a hung context close cannot leak PDF capacity indefinitely', async () => {
  let closeCalls = 0;
  let bothClosing!: () => void;
  const enteredClose = new Promise<void>(resolve => { bothClosing = resolve; });
  const hangingProvider = async () => pdfBrowser(async () => {
    closeCalls += 1;
    if (closeCalls === 2) bothClosing();
    return new Promise<void>(() => undefined);
  }) as never;
  const hanging = [
    renderHtmlPdf('<p>one</p>', { browserProvider: hangingProvider, timeoutMs: 20 }),
    renderHtmlPdf('<p>two</p>', { browserProvider: hangingProvider, timeoutMs: 20 }),
  ];
  await within(enteredClose);

  const buffer = await within(renderHtmlPdf('<p>recovered</p>', {
    browserProvider: async () => pdfBrowser(async () => undefined) as never,
    timeoutMs: 20,
  }));
  assert.equal(buffer.toString(), '%PDF-bounded');
  assert.deepEqual((await within(Promise.allSettled(hanging))).map(result => result.status), ['rejected', 'rejected']);
});

test('rejected cleanup retires one shared browser generation after concurrent renders drain', async () => {
  let closes = 0;
  const tracked = trackedPdfBrowserProvider(async generation => {
    closes += 1;
    if (generation === 1 && closes === 1) throw new Error('close failed');
  });

  const firstGeneration = await within(Promise.allSettled([
    renderHtmlPdf('<p>one</p>', { browserProvider: tracked.provider as never, timeoutMs: 20 }),
    renderHtmlPdf('<p>two</p>', { browserProvider: tracked.provider as never, timeoutMs: 20 }),
  ]));
  assert.deepEqual(firstGeneration.map(result => result.status), ['rejected', 'fulfilled']);
  assert.equal(tracked.resources.liveBrowsers.size, 0);
  assert.equal(tracked.resources.liveContexts.size, 0);
  assert.equal(tracked.resources.livePages.size, 0);
  assert.ok(
    tracked.resources.events.indexOf('context:1:2:close-finish') < tracked.resources.events.indexOf('browser:1:close'),
    'generation teardown waits for the concurrent render to release its browser lease',
  );

  const recovered = await within(renderHtmlPdf('<p>recovered</p>', {
    browserProvider: tracked.provider as never,
    timeoutMs: 20,
  }));
  assert.equal(recovered.toString(), '%PDF-tracked');
  assert.equal(tracked.generationCount(), 2);
  assert.equal(tracked.maxLiveBrowserCount(), 1);
  assert.equal(tracked.resources.liveContexts.size, 0);
  assert.equal(tracked.resources.livePages.size, 0);
});

test('a warmed generation still waits for concurrent renders before a failed cleanup retires it', async () => {
  let closes = 0;
  const tracked = trackedPdfBrowserProvider(async generation => {
    closes += 1;
    if (generation === 1 && closes === 2) throw new Error('close failed');
    // The other render is still closing its context when the failed one retires the generation.
    if (generation === 1 && closes === 3) await new Promise(resolve => setTimeout(resolve, 10));
  });
  // One render first: the generation's lease count reaches 0 once before the overlapping renders.
  const warm = await within(renderHtmlPdf('<p>warm</p>', { browserProvider: tracked.provider as never, timeoutMs: 20 }));
  assert.equal(warm.toString(), '%PDF-tracked');

  const overlapping = await within(Promise.allSettled([
    renderHtmlPdf('<p>one</p>', { browserProvider: tracked.provider as never, timeoutMs: 20 }),
    renderHtmlPdf('<p>two</p>', { browserProvider: tracked.provider as never, timeoutMs: 20 }),
  ]));
  assert.deepEqual(overlapping.map(result => result.status), ['rejected', 'fulfilled']);
  assert.ok(
    tracked.resources.events.indexOf('context:1:3:close-finish') < tracked.resources.events.indexOf('browser:1:close'),
    'teardown waits for the concurrent render to release its lease',
  );
  assert.equal(tracked.resources.liveBrowsers.size, 0);
  assert.equal(tracked.maxLiveBrowserCount(), 1);
});

test('hung cleanup retires the shared generation before relaunch without accumulating resources', async () => {
  const tracked = trackedPdfBrowserProvider(async generation => {
    if (generation === 1) return new Promise<void>(() => undefined);
  });

  const firstGeneration = await within(Promise.allSettled([
    renderHtmlPdf('<p>one</p>', { browserProvider: tracked.provider as never, timeoutMs: 20 }),
    renderHtmlPdf('<p>two</p>', { browserProvider: tracked.provider as never, timeoutMs: 20 }),
  ]));
  assert.deepEqual(firstGeneration.map(result => result.status), ['rejected', 'rejected']);
  assert.equal(tracked.resources.liveBrowsers.size, 0);
  assert.equal(tracked.resources.liveContexts.size, 0);
  assert.equal(tracked.resources.livePages.size, 0);

  const recovered = await within(renderHtmlPdf('<p>recovered</p>', {
    browserProvider: tracked.provider as never,
    timeoutMs: 20,
  }));
  assert.equal(recovered.toString(), '%PDF-tracked');
  assert.equal(tracked.generationCount(), 2);
  assert.equal(tracked.maxLiveBrowserCount(), 1);
  assert.equal(tracked.resources.liveContexts.size, 0);
  assert.equal(tracked.resources.livePages.size, 0);
});

test('a rejected browser close force-terminates its generation before a later render relaunches', async () => {
  const tracked = trackedTeardownProvider({
    closeContext: async generation => {
      if (generation === 1) throw new Error('context close failed');
    },
    closeBrowser: async generation => {
      if (generation === 1) throw new Error('browser close failed');
    },
  });

  await assert.rejects(
    renderHtmlPdf('<p>retire</p>', { browserProvider: tracked.provider as never, timeoutMs: 20 }),
    /context close failed/,
  );
  const recovered = await within(renderHtmlPdf('<p>recovered</p>', {
    browserProvider: tracked.provider as never,
    timeoutMs: 20,
  }));

  assert.equal(recovered.toString(), '%PDF-teardown');
  assert.equal(tracked.generationCount(), 2);
  assert.equal(tracked.maxLiveBrowserCount(), 1);
  assert.deepEqual(
    [tracked.resources.liveBrowsers.size, tracked.resources.liveContexts.size, tracked.resources.livePages.size],
    [1, 0, 0],
  );
  assert.ok(tracked.resources.events.includes('browser:1:terminate'));
});

test('forced browser teardown waits for concurrent leases to drain before relaunch', async () => {
  let contextCloses = 0;
  let releaseConcurrentClose!: () => void;
  const concurrentClose = new Promise<void>(resolve => { releaseConcurrentClose = resolve; });
  let concurrentCloseEntered!: () => void;
  const concurrentCloseStarted = new Promise<void>(resolve => { concurrentCloseEntered = resolve; });
  const tracked = trackedTeardownProvider({
    closeContext: async generation => {
      if (generation !== 1) return;
      contextCloses += 1;
      if (contextCloses === 1) throw new Error('context close failed');
      concurrentCloseEntered();
      await concurrentClose;
    },
    closeBrowser: async generation => {
      if (generation === 1) throw new Error('browser close failed');
    },
  });

  const firstGeneration = [
    renderHtmlPdf('<p>one</p>', { browserProvider: tracked.provider as never, timeoutMs: 20 }),
    renderHtmlPdf('<p>two</p>', { browserProvider: tracked.provider as never, timeoutMs: 20 }),
  ];
  await within(concurrentCloseStarted);
  assert.equal(tracked.resources.events.includes('browser:1:close-start'), false);
  releaseConcurrentClose();
  assert.deepEqual(
    (await within(Promise.allSettled(firstGeneration))).map(result => result.status),
    ['rejected', 'fulfilled'],
  );
  assert.ok(
    tracked.resources.events.indexOf('context:1:2:close-finish') <
      tracked.resources.events.indexOf('browser:1:terminate'),
  );

  const recovered = await within(renderHtmlPdf('<p>recovered</p>', {
    browserProvider: tracked.provider as never,
    timeoutMs: 20,
  }));
  assert.equal(recovered.toString(), '%PDF-teardown');
  assert.equal(tracked.generationCount(), 2);
  assert.equal(tracked.maxLiveBrowserCount(), 1);
});

test('hung and repeated browser teardown failures cannot accumulate resources or poison newer generations', async () => {
  let finishStaleClose!: () => void;
  const staleClose = new Promise<void>(resolve => { finishStaleClose = resolve; });
  const tracked = trackedTeardownProvider({
    closeContext: async generation => {
      if (generation <= 3) throw new Error(`context close failed ${generation}`);
    },
    closeBrowser: async generation => {
      if (generation === 1) return staleClose;
      if (generation <= 3) throw new Error(`browser close failed ${generation}`);
    },
  });

  for (let generation = 1; generation <= 3; generation += 1) {
    await assert.rejects(
      within(renderHtmlPdf(`<p>retire ${generation}</p>`, {
        browserProvider: tracked.provider as never,
        timeoutMs: 20,
      })),
      new RegExp(`context close failed ${generation}`),
    );
    assert.deepEqual(
      [tracked.resources.liveBrowsers.size, tracked.resources.liveContexts.size, tracked.resources.livePages.size],
      [0, 0, 0],
    );
  }

  const recovered = await within(renderHtmlPdf('<p>recovered</p>', {
    browserProvider: tracked.provider as never,
    timeoutMs: 20,
  }));
  assert.equal(recovered.toString(), '%PDF-teardown');
  assert.equal(tracked.generationCount(), 4);
  assert.equal(tracked.maxLiveBrowserCount(), 1);

  finishStaleClose();
  await new Promise<void>(resolve => setImmediate(resolve));
  const reused = await within(renderHtmlPdf('<p>reused</p>', {
    browserProvider: tracked.provider as never,
    timeoutMs: 20,
  }));
  assert.equal(reused.toString(), '%PDF-teardown');
  assert.equal(tracked.generationCount(), 4, 'late completion from generation 1 cannot retire generation 4');
  assert.deepEqual(
    [tracked.resources.liveBrowsers.size, tracked.resources.liveContexts.size, tracked.resources.livePages.size],
    [1, 0, 0],
  );
});

test('queued PDF requests fail within a bounded interval', async () => {
  const blockedProvider = async () => new Promise<never>(() => undefined);
  const holding = [
    renderHtmlPdf('<p>one</p>', { browserProvider: blockedProvider, timeoutMs: 20 }),
    renderHtmlPdf('<p>two</p>', { browserProvider: blockedProvider, timeoutMs: 20 }),
  ];

  await assert.rejects(
    within(renderHtmlPdf('<p>queued</p>', { browserProvider: blockedProvider, timeoutMs: 20 })),
    /PDF capacity wait timed out after 20ms/,
  );
  assert.deepEqual((await within(Promise.allSettled(holding))).map(result => result.status), ['rejected', 'rejected']);
});

test('hung context creation cannot leak PDF capacity', async () => {
  const stalledBrowser = {
    newContext: () => new Promise<never>(() => undefined),
    close: async () => undefined,
  } as never;
  const stalledProvider = async () => stalledBrowser;

  await Promise.all([
    assert.rejects(renderHtmlPdf('<p>one</p>', { browserProvider: stalledProvider, timeoutMs: 20 }), /PDF browser context creation timed out after 20ms/),
    assert.rejects(renderHtmlPdf('<p>two</p>', { browserProvider: stalledProvider, timeoutMs: 20 }), /PDF browser context creation timed out after 20ms/),
  ]);
  const pdf = await within(renderHtmlPdf('<p>after</p>', {
    browserProvider: async () => pdfBrowser(async () => undefined) as never,
    timeoutMs: 20,
  }));
  assert.equal(pdf.toString(), '%PDF-bounded');
});

test('context creation timeout retires the damaged generation before the same provider relaunches', async () => {
  const liveBrowsers = new Set<number>();
  const pendingContexts = new Map<number, Set<(error: Error) => void>>();
  const events: string[] = [];
  let generations = 0;
  let maxLiveBrowsers = 0;
  const provider = async () => {
    const generation = ++generations;
    liveBrowsers.add(generation);
    maxLiveBrowsers = Math.max(maxLiveBrowsers, liveBrowsers.size);
    events.push(`browser:${generation}:open`);
    return {
      newContext: () => {
        if (generation > 1) return pdfBrowser(async () => undefined).newContext();
        return new Promise<never>((_resolve, reject) => {
          const pending = pendingContexts.get(generation) ?? new Set();
          pending.add(reject);
          pendingContexts.set(generation, pending);
        });
      },
      close: async () => {
        events.push(`browser:${generation}:close`);
        for (const reject of pendingContexts.get(generation) ?? []) reject(new Error('browser generation retired'));
        pendingContexts.delete(generation);
        liveBrowsers.delete(generation);
      },
    };
  };

  assert.deepEqual(
    (await within(Promise.allSettled([
      renderHtmlPdf('<p>one</p>', { browserProvider: provider as never, timeoutMs: 20 }),
      renderHtmlPdf('<p>two</p>', { browserProvider: provider as never, timeoutMs: 20 }),
    ]))).map(result => result.status),
    ['rejected', 'rejected'],
  );
  const recovered = await within(renderHtmlPdf('<p>recovered</p>', {
    browserProvider: provider as never,
    timeoutMs: 20,
  }));

  assert.equal(recovered.toString(), '%PDF-bounded');
  assert.equal(generations, 2);
  assert.equal(maxLiveBrowsers, 1);
  assert.equal(pendingContexts.size, 0);
  assert.ok(events.indexOf('browser:1:close') < events.indexOf('browser:2:open'));
});

test('a context allocated after timeout is closed without reviving its retired generation', async () => {
  const liveBrowsers = new Set<number>();
  const liveContexts = new Set<string>();
  let generations = 0;
  let maxLiveBrowsers = 0;
  let resolveLateContext!: () => void;
  const provider = async () => {
    const generation = ++generations;
    liveBrowsers.add(generation);
    maxLiveBrowsers = Math.max(maxLiveBrowsers, liveBrowsers.size);
    return {
      newContext: () => {
        if (generation > 1) return pdfBrowser(async () => undefined).newContext();
        return new Promise<Awaited<ReturnType<ReturnType<typeof pdfBrowser>['newContext']>>>(resolveContext => {
          resolveLateContext = () => {
            liveContexts.add('late-1');
            resolveContext({
              newPage: async () => { throw new Error('late context must not be used'); },
              close: async () => { liveContexts.delete('late-1'); },
            } as never);
          };
        });
      },
      close: async () => { liveBrowsers.delete(generation); },
    };
  };

  await assert.rejects(
    renderHtmlPdf('<p>late</p>', { browserProvider: provider as never, timeoutMs: 20 }),
    /PDF browser context creation timed out after 20ms/,
  );
  resolveLateContext();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(liveContexts.size, 0);

  const recovered = await within(renderHtmlPdf('<p>recovered</p>', {
    browserProvider: provider as never,
    timeoutMs: 20,
  }));
  assert.equal(recovered.toString(), '%PDF-bounded');
  assert.equal(generations, 2);
  assert.equal(maxLiveBrowsers, 1);
});

test('repeated context creation failures retire each generation without overlap', async () => {
  const liveBrowsers = new Set<number>();
  let generations = 0;
  let maxLiveBrowsers = 0;
  const provider = async () => {
    const generation = ++generations;
    liveBrowsers.add(generation);
    maxLiveBrowsers = Math.max(maxLiveBrowsers, liveBrowsers.size);
    return {
      newContext: async () => {
        if (generation <= 3) throw new Error(`context startup failed ${generation}`);
        return pdfBrowser(async () => undefined).newContext();
      },
      close: async () => { liveBrowsers.delete(generation); },
    };
  };

  for (let generation = 1; generation <= 3; generation += 1) {
    await assert.rejects(
      within(renderHtmlPdf(`<p>${generation}</p>`, { browserProvider: provider as never, timeoutMs: 20 })),
      new RegExp(`context startup failed ${generation}`),
    );
    assert.equal(liveBrowsers.size, 0);
  }
  const recovered = await within(renderHtmlPdf('<p>recovered</p>', {
    browserProvider: provider as never,
    timeoutMs: 20,
  }));
  assert.equal(recovered.toString(), '%PDF-bounded');
  assert.equal(generations, 4);
  assert.equal(maxLiveBrowsers, 1);
});

test('hung page creation cannot leak PDF capacity', async () => {
  const stalledBrowser = {
    newContext: async () => ({
      newPage: () => new Promise<never>(() => undefined),
      close: async () => undefined,
    }),
  } as never;
  const stalledProvider = async () => stalledBrowser;

  await Promise.all([
    assert.rejects(within(renderHtmlPdf('<p>one</p>', { browserProvider: stalledProvider, timeoutMs: 20 })), /PDF browser page creation timed out after 20ms/),
    assert.rejects(within(renderHtmlPdf('<p>two</p>', { browserProvider: stalledProvider, timeoutMs: 20 })), /PDF browser page creation timed out after 20ms/),
  ]);
  const pdf = await within(renderHtmlPdf('<p>after</p>', {
    browserProvider: async () => pdfBrowser(async () => undefined) as never,
    timeoutMs: 20,
  }));
  assert.equal(pdf.toString(), '%PDF-bounded');
});

test('SIGTERM drains HTTP before closing the PDF browser and store exactly once', async () => {
  const events: string[] = [];
  let finishDrain!: () => void;
  let storeClosed!: () => void;
  const completed = new Promise<void>(resolve => { storeClosed = resolve; });
  const server = {
    close(callback: (error?: Error) => void) {
      events.push('http-drain-start');
      finishDrain = () => { events.push('http-drain-finish'); callback(); };
      return this;
    },
    closeIdleConnections() { events.push('idle-connections-closed'); },
  };
  const runtime = {
    close: () => closeServerRuntime(
      server,
      async () => { events.push('browser-closed'); },
      () => { events.push('store-closed'); storeClosed(); },
    ),
  };
  const signals = new EventEmitter();
  installServerShutdownHandlers(runtime, signals);

  signals.emit('SIGTERM');
  signals.emit('SIGINT');
  assert.deepEqual(events, ['http-drain-start', 'idle-connections-closed']);
  finishDrain();
  await within(completed);
  assert.deepEqual(events, [
    'http-drain-start',
    'idle-connections-closed',
    'http-drain-finish',
    'browser-closed',
    'store-closed',
  ]);
});

test('a hung HTTP drain cannot block browser and store shutdown', async () => {
  const events: string[] = [];
  const server = {
    close() { events.push('http-drain-start'); return this; },
    closeIdleConnections() { events.push('idle-connections-closed'); },
    closeAllConnections() { events.push('active-connections-forced-closed'); },
  };

  await assert.rejects(
    within(closeServerRuntime(
      server,
      async () => { events.push('browser-closed'); },
      () => { events.push('store-closed'); },
      20,
    )),
    /HTTP server drain timed out after 20ms/,
  );
  assert.deepEqual(events, [
    'http-drain-start',
    'idle-connections-closed',
    'active-connections-forced-closed',
    'browser-closed',
    'store-closed',
  ]);
});

test('a hung browser shutdown cannot block store shutdown', async () => {
  const events: string[] = [];
  const server = {
    close(callback: (error?: Error) => void) { callback(); return this; },
    closeIdleConnections() { events.push('idle-connections-closed'); },
  };

  await assert.rejects(
    within(closeServerRuntime(
      server,
      () => new Promise<never>(() => undefined),
      () => { events.push('store-closed'); },
      20,
    )),
    /PDF browser shutdown timed out after 20ms/,
  );
  assert.deepEqual(events, ['idle-connections-closed', 'store-closed']);
});
