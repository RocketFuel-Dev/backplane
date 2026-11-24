/**
 * Editable detail fields of a record (site, circuit, connection): grouped, labelled, with their allowed input.
 * Every field is optional text; null means unknown. The backend validates and the forms render from these.
 */
export type DetailInput =
  | { kind: 'text'; max: number; placeholder?: string }
  | { kind: 'date' }
  | { kind: 'choice'; options: readonly string[] }
  /** A decimal number of at least zero, kept as text (e.g. "1.25"). */
  | { kind: 'number'; placeholder?: string }
  /** An IP address, with or without a prefix length (e.g. "10.0.0.1" or "10.0.0.1/31"). */
  | { kind: 'address'; placeholder?: string };

export interface DetailField { key: string; label: string; input: DetailInput }
export interface DetailGroup { title: string; fields: readonly DetailField[] }

export const text = (max: number, placeholder?: string): DetailInput => ({ kind: 'text', max, ...(placeholder ? { placeholder } : {}) });

/** Field keys of some groups, in order. */
export type FieldOf<G extends readonly DetailGroup[]> = G[number]['fields'][number]['key'];

export const detailFields = <G extends readonly DetailGroup[]>(groups: G): FieldOf<G>[] =>
  groups.flatMap(g => g.fields.map(f => f.key)) as FieldOf<G>[];

export const detailLabels = <G extends readonly DetailGroup[]>(groups: G): Record<FieldOf<G>, string> =>
  Object.fromEntries(groups.flatMap(g => g.fields.map(f => [f.key, f.label]))) as Record<FieldOf<G>, string>;
