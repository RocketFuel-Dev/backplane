import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { physicalSnapshot } from './physical-read';
import { inventorySnapshot } from './inventory-read';
import { bulkStockSnapshot } from './bulk-stock-read';
import { allocationSnapshot } from './allocation-read';
import { hardwareSnapshot } from './hardware-read';
import { networkSnapshot } from './network-read';
import { listSecrets, readSecret, secretKeyFingerprints, writeSecrets } from './secrets';
import { siteDetails as siteDetailStore } from './site-details';
import { circuitDetails as circuitDetailStore } from './circuit-details';
import { settingsSnapshot } from './settings-store';
import { archivedRecords, guardArchived } from './archive-store';
import { connectionDetails as connectionDetailStore, readDnsServers, readExtraPrefixes } from './connection-details';
import { SCHEMA_VERSION, createSchema } from './schema';
import { migrateImportedFields, migrateDropImportTables } from './imported-fields';
import { migratePartNumbers } from './inventory-store';
import { migrateDropLoginMethod, migrateRunbookContact } from './settings-store';
import type { SealedSecret } from '../secrets/crypto';
import {
  deleteOutputFile, failOutputGeneration, finalizeOutputGeneration, getOutputFile, getOutputGeneration,
  insertFailedOutputGeneration, insertOutputGeneration, listOutputGenerations, migrateDropLayersAndShipment, migrateMarkdownFiles, migrateOutputHistory, outputFileIsIntact,
  recoverPendingOutputGenerations, type OutputFileInput, type OutputGenerationInput,
  type FailedOutputGenerationInput, type OutputGenerationRecord, type OutputGenerationPage, type OutputFileRecord,
} from './output-history';

/** Migrations after the combined schema, as [version, migrate]; the next number follows the last one here. */
const MIGRATIONS: [number, (db: DatabaseSync) => void][] = [[20, migrateOutputHistory], [21, migrateImportedFields], [22, migrateMarkdownFiles], [23, migratePartNumbers], [24, migrateRunbookContact], [25, migrateDropImportTables], [26, migrateDropLayersAndShipment], [27, migrateDropLoginMethod]];

/** One change in progress: the database, and the change-log entry its rows refer to (inventory movements do). */
export interface Tx { readonly db: DatabaseSync; readonly changeId: string }
/** What a change is, for the change log: a type and what was changed, never a secret value. `id` gives it its own entry. */
export interface LoggedChange { id?: string | undefined; type: string; payload: Record<string, unknown> }
export interface SiteRecord { id: string; name: string; revision: number }

export class CanonicalError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number) {
    super(message);
  }
}

/** What people call each kind of record, for messages they see (no table names or internal IDs). */
const RECORD_NAMES: Record<string, string> = {
  assets: 'item', devices: 'device', inventory_locations: 'location', ports: 'panel port', device_ports: 'switch port', panels: 'panel',
  local_patches: 'connection', endpoints: 'fiber side', device_installations: 'installation', bulk_stock: 'cable stock',
  part_models: 'model', sites: 'site', circuits: 'fiber', allocations: 'inventory assignment', handoffs: 'handoff',
};
export const notFound = (table: string) => new CanonicalError('NOT_FOUND', `Referenced ${RECORD_NAMES[table] ?? 'record'} does not exist`, 404);
export const changedSince = (table: string) => new CanonicalError('STALE_REVISION', `This ${RECORD_NAMES[table] ?? 'record'} has changed; refresh and review`, 409);

/** The database, at an explicitly given path. */
export class CanonicalStore {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(readonly filename: string) {
    if (!filename) throw new Error('An explicit canonical database path is required');
    this.db = new DatabaseSync(filename);
    try {
      this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
      this.db.exec('BEGIN IMMEDIATE');
      this.db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
      const latest = Number(this.db.prepare('SELECT max(version) AS version FROM schema_migrations').get()?.version ?? 0);
      // The combined schema records only its own version, so any lower one means the old migration chain.
      const earliest = Number(this.db.prepare('SELECT min(version) AS version FROM schema_migrations').get()?.version ?? 0);
      const tables = Number(this.db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name != 'schema_migrations'").get()!.n);
      if (latest === 0 && tables === 0) {
        createSchema(this.db);
        this.db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(SCHEMA_VERSION, new Date().toISOString());
      } else if (earliest < SCHEMA_VERSION) {
        throw new Error(`This database is from before the combined schema (version ${SCHEMA_VERSION}) and can't be opened`);
      }
      // Changes after the combined schema are numbered migrations, applied in order.
      for (const [version, migrate] of MIGRATIONS) {
        if (version > Number(this.db.prepare('SELECT max(version) AS version FROM schema_migrations').get()!.version)) {
          migrate(this.db);
          this.db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(version, new Date().toISOString());
        }
      }
      const current = Number(this.db.prepare('SELECT max(version) AS version FROM schema_migrations').get()!.version);
      const known = MIGRATIONS.length ? MIGRATIONS[MIGRATIONS.length - 1]![0] : SCHEMA_VERSION;
      if (current > known) throw new Error('Database schema is newer than this application');
      this.db.exec('COMMIT');
    } catch (error) {
      try { this.db.exec('ROLLBACK'); } catch { /* BEGIN may have failed. */ }
      this.db.close();
      throw error;
    }
  }

  /** Open transactions on this connection: 1 is the outer transaction, deeper levels are savepoints. */
  private depth = 0;
  private begin(statement: 'BEGIN IMMEDIATE' | 'BEGIN' = 'BEGIN IMMEDIATE'): void {
    this.db.exec(this.depth === 0 ? statement : `SAVEPOINT sp${this.depth + 1}`);
    this.depth += 1;
  }
  private commit(): void {
    this.db.exec(this.depth === 1 ? 'COMMIT' : `RELEASE sp${this.depth}`);
    this.depth -= 1;
  }
  private rollback(): void {
    if (this.depth === 1) this.db.exec('ROLLBACK');
    else { this.db.exec(`ROLLBACK TO sp${this.depth}`); this.db.exec(`RELEASE sp${this.depth}`); }
    this.depth -= 1;
  }

  /**
   * Runs several commands and writes as one transaction: if any fails, none of them is kept. Commands and
   * writes inside become savepoints of it. Used by the API so one request is all or nothing.
   */
  /** Opens one API request's transaction (see app.ts); refused while another is open on this connection. */
  openRequest(): void {
    if (this.depth !== 0) throw new CanonicalError('DATABASE_BUSY', 'Another change is being saved; try again', 409);
    this.begin();
  }
  /** Commits or rolls back the request's transaction. */
  closeRequest(commit: boolean): void {
    if (this.depth !== 1) return;
    if (!commit) { this.rollback(); return; }
    try { this.commit(); } catch (error) { this.rollback(); throw error; }
  }

  transaction<T>(fn: () => T): T {
    this.begin();
    try {
      const result = fn();
      this.commit();
      return result;
    } catch (error) { this.rollback(); throw error; }
  }

  snapshot() {
    this.begin('BEGIN');
    try {
    // code: the ID people use for a site or fiber (URLs, document references). Null only when nothing set one.
    const sites = this.db.prepare('SELECT id, code, name, revision FROM sites ORDER BY id').all().map(row => ({
      id: String(row.id), code: row.code === null ? null : String(row.code), name: String(row.name), revision: Number(row.revision),
    }));
    const details = siteDetailStore.readAll(this.db);
    const siteDetails = sites.map(site => ({ siteId: site.id, ...(details.get(site.id) ?? siteDetailStore.empty()) }));
    const panels = this.db.prepare('SELECT id, site_id AS siteId, name FROM panels ORDER BY id').all().map(row => ({
      id: String(row.id), siteId: String(row.siteId), name: String(row.name),
    }));
    const ports = this.db.prepare('SELECT id, panel_id AS panelId, label FROM ports ORDER BY id').all().map(row => ({
      id: String(row.id), panelId: String(row.panelId), label: String(row.label),
    }));
    const circuits = this.db.prepare('SELECT * FROM circuits ORDER BY id').all().map(row => ({
      id: String(row.id), code: row.code === null ? null : String(row.code), type: String(row.type) as 'wave' | 'dia' | 'dzx', name: String(row.name), revision: Number(row.revision),
    }));
    const endpoints = this.db.prepare('SELECT * FROM endpoints ORDER BY id').all().map(row => ({
      id: String(row.id), circuitId: String(row.circuit_id), slot: String(row.slot) as 'A' | 'Z',
      ownership: String(row.ownership) as 'owned' | 'external',
      siteId: row.site_id === null ? null : String(row.site_id),
      externalName: row.external_name === null ? null : String(row.external_name),
    }));
    const handoffs = this.db.prepare('SELECT * FROM handoffs ORDER BY id').all().map(row => ({
      id: String(row.id), endpointId: String(row.endpoint_id),
      portIds: this.db.prepare('SELECT port_id FROM handoff_ports WHERE handoff_id = ? ORDER BY port_id').all(String(row.id)).map(port => String(port.port_id)),
    }));
    const physical = physicalSnapshot(this.db);
    const allCircuitDetails = circuitDetailStore.readAll(this.db);
    const circuitDetails = circuits.map(c => ({ circuitId: c.id, ...(allCircuitDetails.get(c.id) ?? circuitDetailStore.empty()) }));
    const allConnectionDetails = connectionDetailStore.readAll(this.db);
    const dnsServers = readDnsServers(this.db); const extraPrefixes = readExtraPrefixes(this.db);
    const connectionDetails = physical.localPatches.map(p => ({
      patchId: p.id, ...(allConnectionDetails.get(p.id) ?? connectionDetailStore.empty()),
      dnsServers: dnsServers.get(p.id) ?? [], extraPrefixes: extraPrefixes.get(p.id) ?? [],
    }));
    const result = { sites, siteDetails, panels, ports, circuits, circuitDetails, endpoints, handoffs, ...settingsSnapshot(this.db), archivedRecords: archivedRecords(this.db), ...physical, connectionDetails, ...inventorySnapshot(this.db, physical), ...bulkStockSnapshot(this.db), ...allocationSnapshot(this.db), ...hardwareSnapshot(this.db), ...networkSnapshot(this.db) };
    this.commit();
    return result;
    } catch (error) { this.rollback(); throw error; }
  }

  /** Every committed change, in commit order: user actions and stored secrets (by name only). */
  changeLog(): { id: string; type: string; payload: Record<string, unknown>; createdAt: string | null }[] {
    return this.db.prepare('SELECT id, request, created_at FROM change_log ORDER BY rowid').all().map(r => {
      const request = JSON.parse(String(r.request)) as { type: string; payload: Record<string, unknown> };
      return { id: String(r.id), type: request.type, payload: request.payload, createdAt: r.created_at === null ? null : String(r.created_at) };
    });
  }

  /** Encrypted secrets; values never leave the store unencrypted except via the secret resolver. Logged by name. */
  storeSecrets(secrets: SealedSecret[]): void {
    if (secrets.length === 0) return;
    this.write({ id: randomUUID(), type: 'storeSecrets', payload: { names: secrets.map(s => s.name) } }, ({ db }) => writeSecrets(db, secrets));
  }

  /**
   * Stores one secret if its owner still exists, checked in the same transaction (an owner deleted meanwhile
   * would otherwise leave an orphan). `owner` is a query returning a row when the owner exists. Logged by name.
   */
  storeOwnedSecret(sealed: SealedSecret, owner: { sql: string; params: string[] }, missing: CanonicalError): void {
    this.write({ id: randomUUID(), type: 'storeSecret', payload: { name: sealed.name } }, ({ db }) => {
      if (!db.prepare(owner.sql).get(...owner.params)) throw missing;
      writeSecrets(db, [sealed]);
    });
  }

  /** Reads one row for a settings check outside a command (the secrets endpoint). */
  settingsRow(sql: string, ...params: string[]): Record<string, unknown> | undefined {
    return this.db.prepare(sql).get(...params) as Record<string, unknown> | undefined;
  }

  sealedSecret(name: string): SealedSecret | null {
    return readSecret(this.db, name);
  }

  secretKeyFingerprints(): string[] {
    return secretKeyFingerprints(this.db);
  }

  secretNames(): { name: string; updatedAt: string }[] {
    return listSecrets(this.db);
  }

  /** Read-only rows for the API's read routes and views (the screens). */
  rows(sql: string, ...params: (string | number | null)[]): Record<string, unknown>[] {
    return this.db.prepare(sql).all(...params) as Record<string, unknown>[];
  }

  /** Output history deliberately bypasses write(): snapshots, options and BLOBs never enter change_log. */
  createOutputGeneration(input: OutputGenerationInput): void { insertOutputGeneration(this.db, input); }

  /**
   * Marks the generations a previous process left pending as interrupted. The server calls it once it holds its port
   * and before it answers a request, so a second process started on the same database by mistake, which can't get the
   * port, leaves the running one's generations alone.
   */
  recoverInterruptedOutputGenerations(at = new Date().toISOString()): void {
    this.transaction(() => recoverPendingOutputGenerations(this.db, at));
  }
  createFailedOutputGeneration(input: FailedOutputGenerationInput): void { insertFailedOutputGeneration(this.db, input); }
  finalizeOutputGeneration(id: string, status: 'completed' | 'incomplete', issues: unknown[], files: OutputFileInput[], at: string): void {
    finalizeOutputGeneration(this.db, id, status, issues, files, at);
  }
  failOutputGeneration(id: string, code: string, message: string, issues: unknown[], at: string): void {
    failOutputGeneration(this.db, id, code, message, issues, at);
  }
  outputGenerations(siteId: string | undefined, limit: number, cursor: string | undefined): OutputGenerationPage {
    return listOutputGenerations(this.db, siteId, limit, cursor);
  }
  outputGeneration(id: string, includeSource = false): OutputGenerationRecord | null { return getOutputGeneration(this.db, id, includeSource); }
  outputFile(generationId: string, fileId: string): OutputFileRecord | null { return getOutputFile(this.db, generationId, fileId); }
  outputFileIsIntact(file: OutputFileRecord): boolean { return outputFileIsIntact(file); }
  deleteOutputFile(generationId: string, fileId: string): boolean { return deleteOutputFile(this.db, generationId, fileId); }

  private current: Tx | null = null;

  /**
   * Runs one change: a user action. It is a savepoint inside the request's
   * transaction (or a transaction of its own), checked by the archive guard (nothing may gain a reference to an
   * archived record) and logged once in `change_log` with `change` and what `fn` returned (a new record's ID).
   * A write inside another joins it, unless `change` brings its own `id`. Archiving changes which references
   * count, so it says so with `archiving` and isn't guarded.
   */
  write<T>(change: LoggedChange, fn: (tx: Tx) => T, options: { archiving?: boolean } = {}): T {
    const outer = this.current;
    const own = !outer || change.id !== undefined;
    const tx: Tx = own ? { db: this.db, changeId: change.id ?? randomUUID() } : outer!;
    this.begin();
    this.current = tx;
    try {
      const check = own && !options.archiving ? guardArchived(this.db) : null;
      const result = fn(tx);
      check?.();
      if (own) {
        this.db.prepare('INSERT INTO change_log (id, request, result, created_at) VALUES (?, ?, ?, ?)')
          .run(tx.changeId, JSON.stringify({ type: change.type, payload: change.payload }), JSON.stringify(result ?? null), new Date().toISOString());
      }
      this.commit();
      return result;
    } catch (error) { this.rollback(); throw error; }
    finally { this.current = outer; }
  }

  close(): void {
    if (!this.closed) { this.db.close(); this.closed = true; }
  }
}
