import { CanonicalStore, type Tx } from '../../src/canonical/store';

/** Runs a domain function as one change, as a service does for a user action. Returns what it returns. */
export function change<I extends object, R>(store: CanonicalStore, fn: (tx: Tx, input: I) => R, input: I): R {
  return store.write({ type: fn.name, payload: input as Record<string, unknown> }, tx => fn(tx, input));
}
