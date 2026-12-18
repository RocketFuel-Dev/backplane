import type { Browser } from 'playwright';

type TerminableBrowser = Browser & { terminate?: () => Promise<void> };

export type PdfBrowserProvider = () => Promise<TerminableBrowser>;

interface BrowserPool {
  provider: PdfBrowserProvider;
  generation: BrowserGeneration | null;
  retirement: Promise<void> | null;
}

interface BrowserGeneration {
  pool: BrowserPool;
  browserPromise: Promise<TerminableBrowser>;
  browser?: TerminableBrowser;
  leases: number;
  retired: boolean;
  /** Set by a retirement waiting for the leases still out to be released. */
  onDrained?: () => void;
  retirement?: Promise<void>;
}

let active = 0;
interface Waiter {
  resolve: () => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}
const waiters: Waiter[] = [];
const MAX_CONCURRENT_PDFS = 2;
const DEFAULT_TIMEOUT_MS = 30_000;
const GENERATION_DRAIN_TIMEOUT_MULTIPLIER = 6;
const browserClosers = new WeakMap<Browser, () => Promise<void>>();
const browserTerminators = new WeakMap<Browser, () => Promise<void>>();

const launchBrowser: PdfBrowserProvider = async () => {
  const { chromium } = await import('playwright');
  const server = await chromium.launchServer({ headless: true });
  try {
    const browser = await chromium.connect(server.wsEndpoint());
    browserClosers.set(browser, () => server.close());
    browserTerminators.set(browser, async () => {
      const process = server.process();
      if (process.exitCode !== null || process.signalCode !== null) return;
      await server.kill();
    });
    return browser;
  } catch (error) {
    await server.kill();
    throw error;
  }
};
const sharedPool: BrowserPool = { provider: launchBrowser, generation: null, retirement: null };
const providerPools = new WeakMap<PdfBrowserProvider, BrowserPool>();

async function bounded<T>(operation: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function acquire(timeoutMs: number): Promise<void> {
  if (active < MAX_CONCURRENT_PDFS) {
    active += 1;
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const waiter: Waiter = {
      resolve,
      reject,
      timer: setTimeout(() => {
        const index = waiters.indexOf(waiter);
        if (index !== -1) waiters.splice(index, 1);
        reject(new Error(`PDF capacity wait timed out after ${timeoutMs}ms`));
      }, timeoutMs),
    };
    waiters.push(waiter);
  });
}

function release(): void {
  const waiter = waiters.shift();
  if (waiter) {
    clearTimeout(waiter.timer);
    waiter.resolve();
    return;
  }
  active -= 1;
}

function poolFor(provider: PdfBrowserProvider | undefined): BrowserPool {
  if (!provider) return sharedPool;
  const existing = providerPools.get(provider);
  if (existing) return existing;
  const pool: BrowserPool = { provider, generation: null, retirement: null };
  providerPools.set(provider, pool);
  return pool;
}

function newGeneration(pool: BrowserPool): BrowserGeneration {
  const generation: BrowserGeneration = {
    pool,
    browserPromise: pool.provider(),
    leases: 0,
    retired: false,
  };
  generation.browserPromise.then(
    browser => { generation.browser = browser; },
    () => { if (pool.generation === generation) pool.generation = null; },
  );
  pool.generation = generation;
  return generation;
}

async function leaseBrowser(
  provider: PdfBrowserProvider | undefined,
  timeoutMs: number,
): Promise<{ browser: TerminableBrowser; generation: BrowserGeneration }> {
  const pool = poolFor(provider);
  if (pool.retirement) {
    await bounded(pool.retirement, timeoutMs, 'PDF browser generation retirement');
  }
  const generation = pool.generation ?? newGeneration(pool);
  generation.leases += 1;
  try {
    const browser = await bounded(generation.browserPromise, timeoutMs, 'PDF browser startup');
    return { browser, generation };
  } catch (error) {
    releaseGeneration(generation);
    throw error;
  }
}

function releaseGeneration(generation: BrowserGeneration): void {
  generation.leases -= 1;
  if (generation.leases === 0) generation.onDrained?.();
}

/** Resolves when the leases out now are released. A warm generation's count has been 0 before, so this is asked at retirement. */
function drained(generation: BrowserGeneration): Promise<void> {
  if (generation.leases === 0) return Promise.resolve();
  return new Promise<void>(resolve => { generation.onDrained = resolve; });
}

function retireGeneration(generation: BrowserGeneration, timeoutMs: number): Promise<void> {
  if (generation.retirement) return generation.retirement;
  generation.retired = true;
  if (generation.pool.generation === generation) generation.pool.generation = null;
  const retirement = (async () => {
    await bounded(
      drained(generation),
      timeoutMs * GENERATION_DRAIN_TIMEOUT_MULTIPLIER,
      'PDF browser generation drain',
    );
    const browser = generation.browser ?? await bounded(
      generation.browserPromise,
      timeoutMs,
      'PDF browser startup during retirement',
    );
    try {
      const close = browserClosers.get(browser) ?? (() => browser.close());
      await bounded(close(), timeoutMs, 'PDF browser generation teardown');
    } catch (error) {
      const terminate = browserTerminators.get(browser) ??
        (browser.terminate ? () => browser.terminate!() : undefined);
      if (!terminate) throw error;
      await bounded(terminate(), timeoutMs, 'PDF browser generation forced teardown');
    }
  })();
  generation.retirement = retirement;
  generation.pool.retirement = retirement;
  retirement.then(
    () => { if (generation.pool.retirement === retirement) generation.pool.retirement = null; },
    () => undefined,
  );
  return retirement;
}

function cleanupLate<T>(
  pending: Promise<T>,
  cleanup: (resource: T) => Promise<unknown>,
  generation: BrowserGeneration,
  timeoutMs: number,
  label: string,
): void {
  void pending.then(async resource => {
    try {
      await bounded(cleanup(resource), timeoutMs, label);
    } catch {
      await retireGeneration(generation, timeoutMs);
    }
  }).catch(() => undefined);
}

async function closeSharedBrowser(timeoutMs = DEFAULT_TIMEOUT_MS): Promise<void> {
  const generation = sharedPool.generation;
  if (generation) {
    try {
      await retireGeneration(generation, timeoutMs);
    } catch {
      // Shutdown remains bounded and best effort; a failed retirement blocks relaunch.
    }
    return;
  }
  if (sharedPool.retirement) {
    try {
      await bounded(sharedPool.retirement, timeoutMs, 'PDF browser shutdown');
    } catch {
      // The owning retirement already attempted the one bounded browser teardown.
    }
  }
}

export async function renderHtmlPdf(
  html: string,
  options: { browserProvider?: PdfBrowserProvider; timeoutMs?: number } = {},
): Promise<Buffer> {
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  await acquire(timeout);
  let generation: BrowserGeneration | undefined;
  let context: Awaited<ReturnType<Browser['newContext']>> | undefined;
  let retirement: Promise<void> | undefined;
  try {
    const lease = await leaseBrowser(options.browserProvider, timeout);
    generation = lease.generation;
    const browser = lease.browser;
    const pendingContext = browser.newContext({
      javaScriptEnabled: false,
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    try {
      context = await bounded(pendingContext, timeout, 'PDF browser context creation');
    } catch (error) {
      cleanupLate(pendingContext, lateContext => lateContext.close(), generation, timeout, 'late PDF browser context cleanup');
      retirement = retireGeneration(generation, timeout);
      throw error;
    }
    const pendingPage = context.newPage();
    let page: Awaited<typeof pendingPage>;
    try {
      page = await bounded(pendingPage, timeout, 'PDF browser page creation');
    } catch (error) {
      cleanupLate(pendingPage, latePage => latePage.close(), generation, timeout, 'late PDF browser page cleanup');
      throw error;
    }
    page.setDefaultTimeout(timeout);
    await bounded(page.route('**/*', route => route.abort('blockedbyclient')), timeout, 'PDF browser request blocking');
    await bounded(page.setContent(html, { waitUntil: 'domcontentloaded', timeout }), timeout, 'PDF page content load');
    const pdf = await bounded(
      // Page footers come from the document's own @page margin boxes, as WeasyPrint drew the legacy LOA footer.
      page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true }),
      timeout,
      'PDF page rendering',
    );
    return Buffer.from(pdf);
  } finally {
    try {
      if (context) {
        try {
          await bounded(context.close(), timeout, 'PDF browser context cleanup');
        } catch (error) {
          if (generation) retirement = retireGeneration(generation, timeout);
          throw error;
        }
      }
    } finally {
      if (generation) releaseGeneration(generation);
      try {
        if (retirement) await retirement;
      } finally {
        release();
      }
    }
  }
}

export async function shutdownHtmlPdfBrowser(): Promise<void> {
  await closeSharedBrowser();
}
