import type { DatabaseSync } from 'node:sqlite';

/**
 * Migration 21: fields the documents and screens show that the first model didn't have (a site's template, a
 * connection's fiber count, an item's code and notes, …). Imported databases also got their list order from here.
 */
export function migrateImportedFields(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE site_details ADD COLUMN template TEXT;
    ALTER TABLE site_details ADD COLUMN patch_matrix_description TEXT;
    ALTER TABLE circuit_details ADD COLUMN partner_company TEXT;
    ALTER TABLE connection_details ADD COLUMN fiber_count INTEGER CHECK(fiber_count IS NULL OR fiber_count >= 0);
    ALTER TABLE connection_details ADD COLUMN breakout_notes TEXT;
    ALTER TABLE endpoints ADD COLUMN location TEXT;
    ALTER TABLE endpoints ADD COLUMN datacenter TEXT;
    ALTER TABLE endpoints ADD COLUMN cable_type TEXT;
    ALTER TABLE assets ADD COLUMN code TEXT;
    ALTER TABLE assets ADD COLUMN notes TEXT;
    ALTER TABLE assets ADD COLUMN import_position INTEGER;
    ALTER TABLE bulk_stock_balances ADD COLUMN code TEXT;
    ALTER TABLE bulk_stock_balances ADD COLUMN import_position INTEGER;
    ALTER TABLE allocations ADD COLUMN assigned_date TEXT;
    CREATE TABLE import_source (
      id INTEGER PRIMARY KEY NOT NULL CHECK(id = 1),
      source_sha256 TEXT,
      imported_at TEXT NOT NULL
    );
  `);
}

/** Migration 25: the legacy import is gone; drop the records it kept and the hash of the file it read. */
export function migrateDropImportTables(db: DatabaseSync): void {
  db.exec('DROP TABLE IF EXISTS legacy_records; DROP TABLE IF EXISTS import_source;');
}
