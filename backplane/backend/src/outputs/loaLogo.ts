import { readFileSync, statSync } from 'node:fs';
import { DEFAULT_LOA_LOGO_PNG } from './defaultLoaLogo';

/**
 * The logo in the LOA letterhead. The built-in one is used unless BACKPLANE_LOA_LOGO names a PNG, JPEG or SVG file to
 * use instead, or is "none" for no logo. The server reads it once at start (server.ts), so a bad file stops it there
 * rather than at the first LOA.
 */
export interface LoaLogo { mimeType: 'image/png' | 'image/jpeg' | 'image/svg+xml'; base64: string }

export const DEFAULT_LOA_LOGO: LoaLogo = { mimeType: 'image/png', base64: DEFAULT_LOA_LOGO_PNG };
const MAX_BYTES = 1024 * 1024;

function imageType(bytes: Buffer): LoaLogo['mimeType'] | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  const start = bytes.subarray(0, 4096).toString('utf8').replace(/^﻿/, '').trimStart();
  if (start.startsWith('<') && /<svg[\s>]/i.test(start)) return 'image/svg+xml';
  return null;
}

/** Reads a logo file, or says what's wrong with it. */
export function readLoaLogo(file: string): LoaLogo {
  let size: number;
  try { size = statSync(file).size; } catch { throw new Error(`BACKPLANE_LOA_LOGO: can't read ${file}`); }
  if (size > MAX_BYTES) throw new Error(`BACKPLANE_LOA_LOGO: ${file} is larger than 1 MB`);
  const bytes = readFileSync(file);
  const mimeType = imageType(bytes);
  if (!mimeType) throw new Error(`BACKPLANE_LOA_LOGO: ${file} is not a PNG, JPEG or SVG image`);
  return { mimeType, base64: bytes.toString('base64') };
}

/** The logo BACKPLANE_LOA_LOGO asks for: the built-in one when it's unset, none for "none". */
export function loaLogoFromEnv(env: NodeJS.ProcessEnv = process.env): LoaLogo | null {
  const value = env.BACKPLANE_LOA_LOGO?.trim();
  if (!value) return DEFAULT_LOA_LOGO;
  if (value.toLowerCase() === 'none') return null;
  return readLoaLogo(value);
}

let current: LoaLogo | null = DEFAULT_LOA_LOGO;
/** The logo LOAs use. */
export const loaLogo = (): LoaLogo | null => current;
export function setLoaLogo(logo: LoaLogo | null): void { current = logo; }
