import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { DetailGroup, DetailInput } from '../../../shared/details';
import { parseCIDR, parseIP } from './network-ip';

/**
 * Storage and validation for a record's detail fields (see shared/details.ts): one row per record in its own
 * table, a column per field (camelCase key → snake_case column), no row meaning everything unknown.
 */
type Validator = z.ZodType<string | null, unknown>;

const isoDate = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine(v => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), 'Not a real date');

/** An IP address with or without a prefix length. */
export const isAddress = (v: string) => !!parseIP(v) || !!parseCIDR(v, v.includes(':') ? 'ipv6' : 'ipv4');

export function detailValidator(input: DetailInput): Validator {
  if (input.kind === 'date') return isoDate.nullable();
  if (input.kind === 'number') {
    return z.union([z.string(), z.number()]).transform(v => String(v).trim())
      .refine(v => v === '' || (/^\d{1,7}(\.\d{1,3})?$/.test(v)), 'A number of at least zero, e.g. 1.25')
      .transform(v => (v === '' ? null : String(Number(v)))).nullable();
  }
  if (input.kind === 'address') {
    return z.string().trim().max(64).refine(v => v === '' || isAddress(v), 'An IP address, e.g. 10.0.0.1 or 10.0.0.1/31')
      .transform(v => (v === '' ? null : v)).nullable();
  }
  if (input.kind === 'choice') return z.enum(input.options as [string, ...string[]]).nullable();
  return z.string().trim().max(input.max).nullable().transform(v => (v === '' ? null : v));
}

const column = (field: string) => field.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);

export function detailStore<F extends string>(groups: readonly DetailGroup[], table: string, key: string) {
  const fields = groups.flatMap(g => g.fields.map(f => f.key)) as F[];
  type Values = Record<F, string | null>;
  const validators = Object.fromEntries(groups.flatMap(g => g.fields.map(f => [f.key, detailValidator(f.input)]))) as Record<F, Validator>;
  const empty = (): Values => Object.fromEntries(fields.map(f => [f, null])) as Values;
  const values = (row: Record<string, unknown>): Values =>
    Object.fromEntries(fields.map(f => [f, row[column(f)] == null ? null : String(row[column(f)])])) as Values;
  return {
    fields,
    validators,
    empty,
    /** Command payload: only the fields given change; null clears one. */
    patch: z.object(Object.fromEntries(fields.map(f => [f, validators[f].optional()])) as Record<F, z.ZodOptional<Validator>>).strict(),
    columns: fields.map(column),
    read(db: DatabaseSync, id: string): Values {
      const row = db.prepare(`SELECT * FROM ${table} WHERE ${key} = ?`).get(id);
      return row ? values(row) : empty();
    },
    readAll(db: DatabaseSync): Map<string, Values> {
      return new Map(db.prepare(`SELECT * FROM ${table}`).all().map(r => [String(r[key]), values(r)]));
    },
    /** Applies a patch; returns whether anything changed. */
    update(db: DatabaseSync, id: string, patch: Partial<Record<F, string | null | undefined>>): boolean {
      const before = this.read(db, id);
      const after = { ...before };
      for (const f of fields) if (patch[f] !== undefined) after[f] = patch[f] ?? null;
      if (fields.every(f => before[f] === after[f])) return false;
      const cols = fields.map(column);
      db.prepare(`
        INSERT INTO ${table} (${key}, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})
        ON CONFLICT(${key}) DO UPDATE SET ${cols.map(c => `${c} = excluded.${c}`).join(', ')}
      `).run(id, ...fields.map(f => after[f]));
      return true;
    },
  };
}
