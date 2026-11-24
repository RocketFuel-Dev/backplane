import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { CONNECTION_DETAIL_GROUPS, ConnectionDetailField, DnsServer, ExtraPrefix, MAX_DNS_SERVERS, MAX_EXTRA_PREFIXES } from '../../../shared/connectionDetails';
import { detailStore, isAddress } from './details';
import { parseCIDR } from './network-ip';

/**
 * Details of a connection (a local patch): cabling, latency target, addressing extras, DNS servers and extra
 * prefixes. They have their own revision, starting at 1 with nothing recorded: a patch's revision follows its
 * placement history, which allocations guard, so editing details must not change it.
 */
export const connectionDetails = detailStore<ConnectionDetailField>(CONNECTION_DETAIL_GROUPS, 'connection_details', 'patch_id');

const optionalText = (max: number) => z.string().trim().max(max).nullable().transform(v => (v === '' ? null : v));
export const dnsServersSchema = z.array(z.object({
  ip: z.string().trim().refine(v => isAddress(v) && !v.includes('/'), 'An IP address'),
  hostname: optionalText(200),
}).strict()).max(MAX_DNS_SERVERS);
export const extraPrefixesSchema = z.array(z.object({
  prefix: z.string().trim().refine(v => !!parseCIDR(v, v.includes(':') ? 'ipv6' : 'ipv4', true), 'A network prefix, e.g. 192.0.2.0/28'),
  nextHop: z.string().trim().refine(v => v === '' || (isAddress(v) && !v.includes('/')), 'An IP address').nullable().transform(v => (v === '' ? null : v)),
  description: optionalText(200),
  vlan: z.number().int().min(1).max(4094).nullable(),
}).strict()).max(MAX_EXTRA_PREFIXES);

export function readDnsServers(db: DatabaseSync): Map<string, DnsServer[]> {
  const out = new Map<string, DnsServer[]>();
  for (const r of db.prepare('SELECT * FROM connection_dns_servers ORDER BY patch_id, ordinal').all()) {
    const list = out.get(String(r.patch_id)) ?? [];
    list.push({ ip: String(r.ip), hostname: r.hostname == null ? null : String(r.hostname) });
    out.set(String(r.patch_id), list);
  }
  return out;
}

export function readExtraPrefixes(db: DatabaseSync): Map<string, ExtraPrefix[]> {
  const out = new Map<string, ExtraPrefix[]>();
  for (const r of db.prepare('SELECT * FROM connection_extra_prefixes ORDER BY patch_id, ordinal').all()) {
    const list = out.get(String(r.patch_id)) ?? [];
    list.push({ prefix: String(r.prefix), nextHop: r.next_hop == null ? null : String(r.next_hop), description: r.description == null ? null : String(r.description), vlan: r.vlan == null ? null : Number(r.vlan) });
    out.set(String(r.patch_id), list);
  }
  return out;
}

/** Replaces a connection's DNS servers; returns whether they changed. */
export function writeDnsServers(db: DatabaseSync, patchId: string, servers: DnsServer[]): boolean {
  if (JSON.stringify(readDnsServers(db).get(patchId) ?? []) === JSON.stringify(servers)) return false;
  db.prepare('DELETE FROM connection_dns_servers WHERE patch_id = ?').run(patchId);
  const insert = db.prepare('INSERT INTO connection_dns_servers (patch_id, ordinal, ip, hostname) VALUES (?, ?, ?, ?)');
  servers.forEach((s, i) => insert.run(patchId, i, s.ip, s.hostname));
  return true;
}

/** Replaces a connection's extra prefixes; returns whether they changed. */
export function writeExtraPrefixes(db: DatabaseSync, patchId: string, prefixes: ExtraPrefix[]): boolean {
  if (JSON.stringify(readExtraPrefixes(db).get(patchId) ?? []) === JSON.stringify(prefixes)) return false;
  db.prepare('DELETE FROM connection_extra_prefixes WHERE patch_id = ?').run(patchId);
  const insert = db.prepare('INSERT INTO connection_extra_prefixes (patch_id, ordinal, prefix, next_hop, description, vlan) VALUES (?, ?, ?, ?, ?, ?)');
  prefixes.forEach((p, i) => insert.run(patchId, i, p.prefix, p.nextHop, p.description, p.vlan));
  return true;
}
