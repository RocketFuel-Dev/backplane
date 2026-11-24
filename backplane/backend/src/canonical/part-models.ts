/** How a part's manufacturer, model and kind are told from what a form sends. */

/** The switch BackPlane writes production configs for, and its hardware profile. */
export const ARISTA_32S = { manufacturer: 'Arista', model: '7280CR3A-32S' };
export const PROFILE_32S = 'arista-7280cr3a-32s-physical@1';

const PLACEHOLDER = /^(tbd|n\/a|na|none|unknown|-)$/i;
/** Trimmed text, or null when empty or a placeholder ("TBD", "N/A", …). */
const clean = (value: unknown): string | null => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  return text === '' || PLACEHOLDER.test(text) ? null : text;
};

/** What an inventory item is, by its type and model: a switch, a media converter, or other equipment. Rack-mount
 * chassis for converters are accessories, not converters. */
export function itemKind(type: unknown, model: string): 'switch' | 'converter' | 'other' {
  return type === 'switch' ? 'switch' : /converter/i.test(model) && !/rack|mount|chassis/i.test(model) ? 'converter' : 'other';
}

/** The manufacturer and model, with a manufacturer written in front of the model taken out of it ("Arista 7280…"). */
export function splitModel(manufacturer: unknown, model: unknown, fallback: string): { manufacturer: string | null; model: string } {
  let maker = clean(manufacturer);
  let name = clean(model) ?? fallback;
  if (!maker && /^arista\s+/i.test(name)) { maker = 'Arista'; name = name.replace(/^arista\s+/i, ''); }
  if (maker && name.toLowerCase().startsWith(maker.toLowerCase() + ' ')) name = name.slice(maker.length + 1);
  return { manufacturer: maker, model: name };
}
