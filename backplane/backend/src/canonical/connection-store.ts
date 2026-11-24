import { z } from 'zod';
import { notFound, type Tx } from './store';
import { parseInput } from './input';
import { connectionDetails, dnsServersSchema, extraPrefixesSchema, writeDnsServers, writeExtraPrefixes } from './connection-details';
import { CONNECTION_DETAIL_LABELS } from '../../../shared/connectionDetails';

/** A connection's (local patch's) details: cabling and addressing extras, DNS servers and extra prefixes. */

const id = z.string().min(1).max(200);
const LABELS = { ...CONNECTION_DETAIL_LABELS, ip: 'address', hostname: 'name', prefix: 'prefix', nextHop: 'next hop', vlan: 'VLAN', description: 'description' };
const schemas = {
  details: z.object({ patchId: id, details: connectionDetails.patch }).strict(),
  servers: z.object({ patchId: id, servers: dnsServersSchema }).strict(),
  prefixes: z.object({ patchId: id, prefixes: extraPrefixesSchema }).strict(),
};

function requirePatch(tx: Tx, patchId: string): void {
  if (!tx.db.prepare('SELECT 1 FROM local_patches WHERE id = ?').get(patchId)) throw notFound('local_patches');
}

/** Saves the details given; fields left out keep their value. */
export function updateConnectionDetails(tx: Tx, input: { patchId: string; details: Record<string, unknown> }): void {
  const p = parseInput(schemas.details, input, LABELS);
  requirePatch(tx, p.patchId);
  connectionDetails.update(tx.db, p.patchId, p.details);
}

/** Replaces the connection's DNS servers, in order. */
export function setConnectionDnsServers(tx: Tx, input: { patchId: string; servers: unknown[] }): void {
  const p = parseInput(schemas.servers, input, LABELS);
  requirePatch(tx, p.patchId);
  writeDnsServers(tx.db, p.patchId, p.servers);
}

/** Replaces the connection's extra prefixes, in order. */
export function setConnectionExtraPrefixes(tx: Tx, input: { patchId: string; prefixes: unknown[] }): void {
  const p = parseInput(schemas.prefixes, input, LABELS);
  requirePatch(tx, p.patchId);
  writeExtraPrefixes(tx.db, p.patchId, p.prefixes);
}
