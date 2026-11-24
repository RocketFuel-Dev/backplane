import type { SecretRef } from '../../../shared/outputView';

/**
 * Secrets in generated documents. A stored document holds a marker in each secret slot; the real value is put in
 * only when the file is downloaded (secrets/resolver.ts: never store a document with them filled in).
 */
const PREFIX = 'BACKPLANE_SECRET_REQUIRED__';

export const secretMarker = (ref: SecretRef): string => `${PREFIX}${ref.key.replace(/[^A-Za-z0-9_-]/g, '_')}`;

export const hasSecretMarkers = (text: string): boolean => text.includes(PREFIX);

/** Every secret reference in a document's source view. */
export function secretRefs(view: unknown): SecretRef[] {
  const found = new Map<string, SecretRef>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (value === null || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    if (record.kind === 'secret' && typeof record.key === 'string') { found.set(record.key, { kind: 'secret', key: record.key }); return; }
    Object.values(record).forEach(walk);
  };
  walk(view);
  return [...found.values()];
}

/**
 * Replaces each secret's marker with its value (`escape` for the document's format). A marker whose secret isn't
 * stored stays, so the reader sees which one is missing.
 */
export function fillSecrets(text: string, refs: SecretRef[], resolve: (ref: SecretRef) => string | null, escape: (value: string) => string = value => value): string {
  // Longest marker first, so no marker is replaced inside a longer one.
  const byMarker = refs.map(ref => [secretMarker(ref), ref] as const).sort((a, b) => b[0].length - a[0].length);
  let filled = text;
  for (const [marker, ref] of byMarker) {
    if (!filled.includes(marker)) continue;
    const value = resolve(ref);
    if (value !== null) filled = filled.split(marker).join(escape(value));
  }
  return filled;
}
