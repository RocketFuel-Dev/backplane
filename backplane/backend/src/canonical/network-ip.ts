export type Family = 'ipv4' | 'ipv6';
export interface ParsedIP {
  family: Family;
  value: bigint;
}
export interface ParsedCIDR extends ParsedIP {
  prefix: number;
}

function v4(text: string): bigint | null {
  const parts = text.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^(0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255)) return null;
  return parts.reduce((value, p) => (value << 8n) | BigInt(p), 0n);
}
/** Pure comparison parser. Never replaces authoritative input spelling. */
export function parseIP(text: string): ParsedIP | null {
  if (!/^[0-9a-fA-F:.]{1,64}$/.test(text)) return null;
  if (!text.includes(':')) {
    const value = v4(text);
    return value === null ? null : { family: 'ipv4', value };
  }
  let expanded = text;
  if (text.includes('.')) {
    const pos = text.lastIndexOf(':');
    const tail = v4(text.slice(pos + 1));
    if (tail === null) return null;
    expanded = text.slice(0, pos + 1) + (tail >> 16n).toString(16) + ':' + (tail & 65535n).toString(16);
  }
  const sides = expanded.split('::');
  if (sides.length > 2) return null;
  const left = sides[0] ? sides[0].split(':') : [];
  const right = sides.length === 2 && sides[1] ? sides[1].split(':') : [];
  if ([...left, ...right].some((p) => !/^[0-9a-fA-F]{1,4}$/.test(p))) return null;
  const missing = 8 - left.length - right.length;
  if (sides.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  return { family: 'ipv6', value: groups.reduce((value, p) => (value << 16n) | BigInt('0x' + p), 0n) };
}
export function parseCIDR(text: string, family: Family, route = false): ParsedCIDR | null {
  const parts = text.split('/');
  if (parts.length !== 2 || !/^(0|[1-9][0-9]*)$/.test(parts[1]!)) return null;
  const ip = parseIP(parts[0]!);
  const prefix = Number(parts[1]);
  const bits = family === 'ipv4' ? 32 : 128;
  if (!ip || ip.family !== family || !Number.isSafeInteger(prefix) || prefix > bits) return null;
  if (route && (ip.value & ((1n << BigInt(bits - prefix)) - 1n)) !== 0n) return null;
  return { ...ip, prefix };
}
export function addressKey(value: ParsedCIDR): string {
  return `${value.family}:${value.value.toString(16).padStart(value.family === 'ipv4' ? 8 : 32, '0')}/${value.prefix}`;
}
