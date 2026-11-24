import { z } from 'zod';
import { CanonicalError } from './store';

/**
 * Checks a domain function's input against its schema. A rejected value is named by the field it's in and why,
 * using `labels` for field names (keys are the field, or a list name like `entries` for its items). The values
 * are operator-typed, never secrets, but they aren't echoed either.
 */
export function parseInput<S extends z.ZodTypeAny>(schema: S, input: unknown, labels: Record<string, string> = {}): z.output<S> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  throw new CanonicalError('INVALID_INPUT', describe(parsed.error, labels), 400);
}

const ITEMS: Record<string, string> = { entries: 'Entry', hosts: 'Host', servers: 'DNS server', prefixes: 'Prefix' };
const capital = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);

function describe(error: z.ZodError, labels: Record<string, string>): string {
  const issue = error.issues[0];
  if (!issue) return 'Invalid input';
  const path = issue.path.map(String);
  const label = (k: string) => labels[k] ?? k;
  const [key, index, field] = path;
  if (key === undefined) return `Invalid input: ${issue.message}`;
  let what = capital(label(key));
  if (key === 'details' && index !== undefined) what = capital(label(index));
  else if (ITEMS[key] && index !== undefined) what = `${ITEMS[key]} ${Number(index) + 1}${field === undefined ? '' : ` ${label(field)}`}`;
  return `${what}: ${issue.message}`;
}
