import http from 'node:http';
import path from 'node:path';
import { createApp } from './app';
import { openDatabase } from './database';
import { loaLogoFromEnv, setLoaLogo } from './outputs/loaLogo';
import { defaultWebDir } from './webApp';
import { shutdownHtmlPdfBrowser } from './outputs/renderHtmlPdf';

export interface ServerOptions { dbPath: string; port: number; host: string; webDir?: string | null; keyFile?: string }

interface ClosableServer {
  close(callback: (error?: Error) => void): unknown;
  closeIdleConnections?(): void;
  closeAllConnections?(): void;
}

interface ShutdownSignalTarget {
  once(event: 'SIGINT' | 'SIGTERM', listener: () => void): unknown;
}

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 30_000;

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

export async function closeServerRuntime(
  server: ClosableServer,
  closeBrowser: () => Promise<void>,
  closeStore: () => void,
  timeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS,
): Promise<void> {
  let closeError: Error | undefined;
  const drain = new Promise<void>(resolve => {
    server.close(error => {
      if (error) closeError = error;
      resolve();
    });
    server.closeIdleConnections?.();
  });
  try {
    await bounded(drain, timeoutMs, 'HTTP server drain');
  } catch (error) {
    closeError = error instanceof Error ? error : new Error(String(error));
    server.closeAllConnections?.();
  }
  try {
    await bounded(closeBrowser(), timeoutMs, 'PDF browser shutdown');
  } finally {
    closeStore();
  }
  if (closeError) throw closeError;
}

export function installServerShutdownHandlers(
  runtime: { close(): Promise<void> },
  signalTarget: ShutdownSignalTarget = process,
): void {
  let closing: Promise<void> | undefined;
  const shutdown = () => {
    closing ??= runtime.close();
    void closing.catch(error => {
      console.error('Server shutdown failed', error);
      if (signalTarget === process) process.exitCode = 1;
    });
  };
  signalTarget.once('SIGTERM', shutdown);
  signalTarget.once('SIGINT', shutdown);
}

export function serverOptions(env: NodeJS.ProcessEnv = process.env): ServerOptions {
  const dbPath = env.BACKPLANE_DB_PATH;
  if (!dbPath) throw new Error('BACKPLANE_DB_PATH is not set; point it at the SQLite database file (it is created if missing)');
  const port = Number(env.BACKPLANE_PORT ?? env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid BACKPLANE_PORT');
  const webDir = env.BACKPLANE_WEB_DIR === undefined ? defaultWebDir() : env.BACKPLANE_WEB_DIR === '' ? null : path.resolve(env.BACKPLANE_WEB_DIR);
  return {
    dbPath: path.resolve(dbPath), port, host: env.BACKPLANE_HOST ?? '127.0.0.1', webDir,
    ...(env.BACKPLANE_SECRET_KEY_FILE ? { keyFile: path.resolve(env.BACKPLANE_SECRET_KEY_FILE) } : {}),
  };
}

export async function startServer(options: ServerOptions): Promise<{ server: http.Server; close(): Promise<void> }> {
  const store = openDatabase(options.dbPath, options.keyFile);
  const server = http.createServer(createApp(store, {}, options.webDir ?? null));
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(options.port, options.host, () => {
        server.removeListener('error', reject);
        // Now the port is ours and no request has been read yet (this runs before the next turn of the event loop).
        try { store.recoverInterruptedOutputGenerations(); resolve(); } catch (error) { server.close(); reject(error); }
      });
    });
  } catch (error) { store.close(); throw error; }
  let closePromise: Promise<void> | undefined;
  return {
    server,
    close: () => closePromise ??= closeServerRuntime(server, shutdownHtmlPdfBrowser, () => store.close()),
  };
}

if (require.main === module) {
  let options: ServerOptions;
  try {
    options = serverOptions();
    setLoaLogo(loaLogoFromEnv());
  } catch (error) {
    console.error(`BackPlane failed to start: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  if (!options.keyFile) console.warn('BACKPLANE_SECRET_KEY_FILE is not set: secrets (device passwords, SNMP) cannot be stored.');
  startServer(options).then(runtime => {
    console.log(`BackPlane on http://${options.host}:${options.port} using ${options.dbPath}` +
      (options.webDir ? '' : process.env.BACKPLANE_WEB_DIR === '' ? ' (API only)' : ' (API only: the web app is not built; npm run build)'));
    installServerShutdownHandlers(runtime);
  }).catch(error => {
    console.error(`BackPlane failed to start: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
