// The rack installation diagram, drawn on the server. The old Runbooks dialog drew its RackView component in the
// browser and uploaded it as a PNG before every generation; this draws the same picture from the site output view:
// the rack with its unit labels, the patch panel and switch at their units with the patches between them, the
// equipment card, the status legend, and enlarged patch panel and switch views with the patches between them.
// Layout, sizes and colours follow RackView, PatchPanelGrid, SimplifiedSwitchPortPanel and ConnectionCable,
// simplified: ports are plain squares, without the old components' hover and drag details.
import type { Connection, SiteEquipment, SiteOutputView } from '../../../shared/outputView';
import { esc, naturalOrder } from './runbookHtml';

const RU = 38, RAIL = 60, EQUIPMENT = 440, LEFT = 50, PANEL_WIDTH = 840, SCALE = 1.32;
const RACK_WIDTH = EQUIPMENT + RAIL * 2;
const CARD_TOP = 150;
const ENLARGED_X = LEFT + RACK_WIDTH + 100;
const FONT = 'font-family="system-ui, -apple-system, Segoe UI, sans-serif"';
const CABLE: Record<string, string> = { installed: '#22c55e', 'in-progress': '#3b82f6', planned: '#cbd5e1' };

const unit = (text: string | null | undefined): number | null => {
  const match = /(\d+)/.exec(text ?? '');
  return match ? Number(match[1]) : null;
};
const status = (connection: Connection) =>
  connection.state === 'installed' ? 'installed' : connection.segments.some(segment => segment.inProgress) ? 'in-progress' : 'planned';

/** About how wide a line of text is drawn (system-ui; bold is wider), to fit boxes and labels to their text. */
export const textWidth = (text: string, size: number, bold = false) => text.length * size * (bold ? 0.62 : 0.56);

/** Few ports with long names (over 15 characters) get PatchPanelGrid's wide layout. */
const wide = (ports: readonly string[]) => ports.length <= 6 && ports.some(name => name.length > 15);
/** A panel's drawn width: few ports with long names are spread wide (PatchPanelGrid), wider than the rack. */
const panelWidth = (ports: readonly string[]) => wide(ports) ? Math.max(PANEL_WIDTH, 80 + ports.length * 220 + 40) : PANEL_WIDTH;
/** Port centres inside a patch panel drawn at (x, y) with `scale`: PatchPanelGrid's grid. */
function patchPortAt(index: number, ports: readonly string[], x: number, y: number, scale: number) {
  const count = ports.length;
  const perRow = wide(ports) ? count : count <= 12 ? Math.min(count, 12) : count <= 24 ? 12 : 24;
  const spacing = wide(ports) ? 220 : perRow <= 6 ? 100 : perRow <= 12 ? 66 : 33;
  const left = wide(ports) ? 80 : 40;
  return { x: x + (left + (index % perRow) * spacing + 15) * scale, y: y + (40 + Math.floor(index / perRow) * 65 + 15) * scale };
}

/** Port centres inside a switch drawn at (x, y) with `scale`: odd ports on top, even below, Management1 at the end. */
function switchPortAt(name: string | null, x: number, y: number, scale: number) {
  if (/^Management/i.test(name ?? '')) return { x: x + (24 + 776 + 16) * scale, y: y + (24 + 24 + 20) * scale };
  const n = Number(/Ethernet\s*(\d+)/i.exec(name ?? '')?.[1] ?? 1);
  return { x: x + (24 + Math.floor((n - 1) / 2) * 48 + 20) * scale, y: y + (24 + (n % 2 === 0 ? 1 : 0) * 48 + 20) * scale };
}

function cable(start: { x: number; y: number }, end: { x: number; y: number }, state: string): string {
  const offset = Math.abs(end.x - start.x) * 0.3;
  const d = `M ${start.x} ${start.y} C ${start.x + offset} ${start.y}, ${end.x - offset} ${end.y}, ${end.x} ${end.y}`;
  return `<path d="${d}" stroke="#000" stroke-width="8" fill="none" opacity="0.1" transform="translate(2, 2)"/>` +
    `<path d="${d}" stroke="${CABLE[state]}" stroke-width="6" fill="none" stroke-linecap="round" opacity="${state === 'planned' ? 0.4 : 1}"/>`;
}

/**
 * The port labels as drawn, with their font size: on a crowded panel, "Port 1"…"Port 48" are shown as their numbers,
 * and other names get smaller until they fit between their neighbours.
 */
export function portLabels(ports: readonly string[]): { texts: string[]; size: number } {
  const base = wide(ports) ? 10 : 14;
  const room = ports.length > 1 ? Math.abs(patchPortAt(1, ports, 0, 0, 1).x - patchPortAt(0, ports, 0, 0, 1).x) - 4 : Infinity;
  const fits = (texts: string[], size: number) => texts.every(text => textWidth(text, size, true) <= room);
  if (fits([...ports], base)) return { texts: [...ports], size: base };
  const numbers = ports.map(name => /^Port\s+(\d+)$/i.exec(name)?.[1] ?? name);
  if (fits(numbers, base)) return { texts: numbers, size: base };
  const longest = Math.max(...numbers.map(text => text.length));
  return { texts: numbers, size: Math.max(6, Math.floor(room / (longest * 0.62))) };
}

function patchPanel(ports: string[], used: Set<string>, labels: boolean): string {
  const shown = portLabels(ports);
  const rows = Math.max(1, Math.ceil(ports.length / (wide(ports) || ports.length <= 12 ? Math.max(ports.length, 1) : ports.length <= 24 ? 12 : 24)));
  const height = 40 + rows * 65 + 10;
  const width = panelWidth(ports);
  let out = `<rect width="${width}" height="${height}" fill="white" stroke="#374151" stroke-width="3" rx="6"/>`;
  ports.forEach((name, i) => {
    const { x, y } = patchPortAt(i, ports, 0, 0, 1);
    const on = used.has(name);
    out += `<rect x="${x - 15}" y="${y - 15}" width="30" height="30" fill="${on ? '#22c55e' : '#94a3b8'}" stroke="${on ? '#15803d' : '#64748b'}" stroke-width="1.5" rx="2"/>` +
      `<line x1="${x}" y1="${y - 10}" x2="${x}" y2="${y + 10}" stroke="${on ? '#15803d' : '#475569'}" stroke-width="1"/>`;
    if (labels) out += `<text x="${x}" y="${y - 22}" text-anchor="middle" font-size="${shown.size}" font-weight="700" ${FONT} fill="#111827">${esc(shown.texts[i]!)}</text>`;
  });
  if (labels) out += `<text x="0" y="${height + 28}" font-size="10" font-weight="700" ${FONT} fill="#111827">Status: ${used.size} / ${ports.length} ports assigned</text>`;
  return out;
}

function switchPanel(used: Set<number>, labels: boolean): string {
  let out = `<rect width="${PANEL_WIDTH}" height="140" fill="white" stroke="#374151" stroke-width="2" rx="6"/>`;
  for (let n = 1; n <= 32; n++) {
    const { x, y } = switchPortAt(`Ethernet${n}/1`, 0, 0, 1);
    const on = used.has(n);
    out += `<rect x="${x - 20}" y="${y - 20}" width="40" height="40" fill="${on ? '#86efac' : '#e5e7eb'}" stroke="${on ? '#16a34a' : '#9ca3af'}" stroke-width="1.5" rx="3"/>`;
    if (on) out += `<circle cx="${x + 13}" cy="${y - 13}" r="3" fill="#16a34a"/>`;
    if (labels) out += `<text x="${x}" y="${y - 2}" text-anchor="middle" font-size="12" font-weight="700" ${FONT} fill="#111827">${n}</text>` +
      `<text x="${x}" y="${y + 12}" text-anchor="middle" font-size="8" ${FONT} fill="#374151">Eth${n}/1</text>`;
  }
  const mgmt = switchPortAt('Management1', 0, 0, 1);
  const on = used.has(0);
  out += `<rect x="${mgmt.x - 16}" y="${mgmt.y - 20}" width="32" height="40" fill="${on ? '#86efac' : '#e5e7eb'}" stroke="${on ? '#16a34a' : '#9ca3af'}" stroke-width="1.5" rx="3"/>`;
  if (labels) {
    out += `<text x="${mgmt.x}" y="${mgmt.y - 6}" text-anchor="middle" font-size="7" font-weight="700" ${FONT} fill="#111827">MGMT</text>` +
      `<text x="${mgmt.x}" y="${mgmt.y + 3}" text-anchor="middle" font-size="6" ${FONT} fill="#374151">Ma1</text>` +
      `<text x="${mgmt.x}" y="${mgmt.y + 11}" text-anchor="middle" font-size="5" ${FONT} fill="#374151">1G</text>` +
      `<text x="${PANEL_WIDTH / 2}" y="158" text-anchor="middle" font-size="10" ${FONT} fill="#374151">32-Port 100G QSFP28 Switch + Management</text>` +
      `<text x="0" y="180" font-size="10" font-weight="700" ${FONT} fill="#111827">Status: ${[...used].filter(n => n >= 1).length} / 32 ports assigned</text>`;
  }
  return out;
}

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };

/** A device without a drawing of its own: its ports spread over the box's right part, its name on the left. */
function genericPorts(device: SiteEquipment, box: Box): Record<string, Point> {
  const left = box.x + box.width * 0.5, span = box.width * 0.5 - 10;
  return Object.fromEntries(device.ports.map((label, i) => [label, { x: left + (i + 0.5) * (span / Math.max(device.ports.length, 1)), y: box.y + box.height / 2 + 4 }]));
}
/** Text cut to fit a width, with an ellipsis. */
const fit = (text: string, width: number, size: number, bold = false) => {
  const room = Math.floor(width / (size * (bold ? 0.62 : 0.56)));
  return text.length <= room ? text : `${text.slice(0, Math.max(1, room - 1))}…`;
};
function genericDevice(device: SiteEquipment, box: Box, used: Set<string>, portSize: number): string {
  const name = Math.max(10, Math.min(18, box.height * 0.32));
  const room = box.width * 0.48 - 12;
  const positions = genericPorts(device, box);
  return `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="4" fill="${device.kind === 'converter' ? '#eef2ff' : '#f8fafc'}" stroke="#475569" stroke-width="1.5"${device.installed ? '' : ' stroke-dasharray="6 4"'}/>` +
    `<text x="${box.x + 8}" y="${box.y + box.height / 2 - 2}" font-size="${name}" font-weight="700" ${FONT} fill="#111827">${esc(fit(device.name, room, name, true))}</text>` +
    `<text x="${box.x + 8}" y="${box.y + box.height / 2 + name * 0.9}" font-size="${name * 0.7}" ${FONT} fill="#4b5563">${esc(fit([device.model, device.installed ? null : 'planned'].filter(Boolean).join(' · '), room, name * 0.7))}</text>` +
    device.ports.map(label => {
      const p = positions[label]!, on = used.has(label);
      return `<rect x="${p.x - portSize / 2}" y="${p.y - portSize / 2}" width="${portSize}" height="${portSize}" rx="2" fill="${on ? '#22c55e' : '#94a3b8'}" stroke="${on ? '#15803d' : '#64748b'}" stroke-width="1"/>` +
        `<text x="${p.x}" y="${p.y - portSize / 2 - 3}" text-anchor="middle" font-size="${Math.max(7, portSize * 0.6)}" ${FONT} fill="#374151">${esc(label)}</text>`;
    }).join('');
}

/** The converter a connection runs through, and its two ports (the panel's side, the device's side). */
function throughConverter(connection: Connection): { deviceId: string; into: string; out: string } | null {
  if (connection.segments.length < 2) return null;
  const into = [connection.segments[0]!.a, connection.segments[0]!.b].find(end => end.kind === 'devicePort');
  if (!into || into.kind !== 'devicePort') return null;
  const out = [connection.segments[1]!.a, connection.segments[1]!.b].find(end => end.kind === 'devicePort' && end.device.id === into.device.id);
  return out && out.kind === 'devicePort' ? { deviceId: into.device.id, into: into.port.label, out: out.port.label } : null;
}

/** The diagram as an SVG data URI, for an <img> in the runbook. */
export function renderRackDiagram(view: SiteOutputView): string {
  const rackUnits = unit(view.site.rackDimensions?.height) ?? 42;
  const switchUnit = unit(view.device?.position) ?? 1;
  const panelUnit = unit(view.site.patchPanel?.rackUnit) ?? 46;
  // Custom port names in the order they were set up, others in port order ("Port 1", "Port 2", …).
  const custom = view.site.patchPanel?.customPorts ?? [];
  const rank = (name: string) => custom.includes(name) ? custom.indexOf(name) : custom.length;
  const ports = [...view.panels[0]?.portLabels ?? []].sort((a, b) => rank(a) - rank(b) || naturalOrder(a, b));
  const connections = view.connections.filter(c => ports.includes(c.panel.port.label));
  const usedPorts = new Set(connections.map(c => c.panel.port.label));
  const usedSwitch = new Set(connections.map(c => /^Management/i.test(c.switchInterface ?? '') ? 0 : Number(/Ethernet\s*(\d+)/i.exec(c.switchInterface ?? '')?.[1] ?? -1)));
  // Room for a wide panel's enlarged view, which can be wider than the switch's.
  const width = LEFT + RACK_WIDTH + 100 + Math.max(PANEL_WIDTH * SCALE + 380, panelWidth(ports) * SCALE + 40);
  // The site's other devices: in the rack at their unit, or in a tray under it; converters also in the enlarged view.
  const others = (view.devices ?? []).filter(d => d.deviceId !== view.device?.deviceId);
  const tray = others.filter(d => !unit(d.position));
  const trayY = 10 + rackUnits * RU + 40;
  const height = Math.max(rackUnits * RU + 100 + (tray.length ? 50 + Math.ceil(tray.length / 2) * 80 : 0), 1600);
  const rackBoxes: Record<string, Box> = Object.fromEntries(others.map(d => {
    const u = unit(d.position);
    if (u) return [d.deviceId, { x: LEFT + RAIL + 4, y: 10 + (rackUnits - u) * RU + 3, width: EQUIPMENT - 8, height: RU - 6 }];
    const i = tray.indexOf(d);
    return [d.deviceId, { x: LEFT + (i % 2) * (RACK_WIDTH / 2), y: trayY + 30 + Math.floor(i / 2) * 80, width: RACK_WIDTH / 2 - 10, height: 60 }];
  }));
  const converters = others.filter(d => d.kind === 'converter');
  const enlargedBoxes: Record<string, Box> = Object.fromEntries(converters.map((d, i) => {
    const width = 260, gap = (PANEL_WIDTH * SCALE - converters.length * width) / (converters.length + 1);
    return [d.deviceId, { x: ENLARGED_X + gap + i * (width + gap), y: 880, width, height: 80 }];
  }));
  const usedOn = (deviceId: string) => new Set(view.connections.map(throughConverter).filter(t => t?.deviceId === deviceId).flatMap(t => [t!.into, t!.out]));
  /** A connection's cable hop by hop: panel → converter → switch. */
  const hops = (c: Connection, panel: Point, sw: Point, boxes: Record<string, Box>): [Point, Point][] => {
    const t = throughConverter(c);
    const device = t ? others.find(d => d.deviceId === t.deviceId) : undefined;
    if (!t || !device || !boxes[t.deviceId]) return [[panel, sw]];
    const at = genericPorts(device, boxes[t.deviceId]!);
    return at[t.into] && at[t.out] ? [[panel, at[t.into]!], [at[t.out]!, sw]] : [[panel, sw]];
  };
  const y = (ru: number) => 10 + (rackUnits - ru) * RU;
  const mini = EQUIPMENT / PANEL_WIDTH;
  // The panel in the rack fits the rack's width, however wide it's drawn.
  const miniPanel = EQUIPMENT / panelWidth(ports);
  const model = view.device?.model ? [view.device.manufacturer, view.device.model].filter(Boolean).join(' ') : 'Arista 7280CR3A-32S';
  const kind = rackUnits <= 12 ? ' (Quarter-Rack)' : rackUnits <= 24 ? ' (Half-Rack)' : '';

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><pattern id="holes" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="10" cy="10" r="3" fill="#475569"/></pattern></defs>` +
    `<rect width="${width}" height="${height}" fill="#f9fafb"/>` +
    `<text x="${ENLARGED_X - 20}" y="58" font-size="48" font-weight="700" ${FONT} fill="#111827">${esc(view.site.location ?? '')}</text>` +
    `<text x="${ENLARGED_X - 20}" y="92" font-size="26" ${FONT} fill="#4b5563">${rackUnits}U Cabinet${kind} • Rack Location: ${esc(view.site.rackLocation ?? '')}</text>` +
    `<text x="${ENLARGED_X - 20}" y="120" font-size="20" ${FONT} fill="#6b7280">${view.facility.provider ? `${esc(view.facility.provider)} • ` : ''}Cage ${esc(view.facility.cage ?? '')}, Cabinet ${esc(view.facility.cabinet ?? '')}</text>` +
    `<rect x="${LEFT + RAIL}" y="10" width="${EQUIPMENT}" height="${rackUnits * RU}" fill="#f3f4f6" stroke="#9ca3af"/>` +
    `<rect x="${LEFT}" y="10" width="${RAIL}" height="${rackUnits * RU}" fill="url(#holes)" stroke="#334155" stroke-width="2"/>` +
    `<rect x="${LEFT + RACK_WIDTH - RAIL}" y="10" width="${RAIL}" height="${rackUnits * RU}" fill="url(#holes)" stroke="#334155" stroke-width="2"/>`;
  for (let ru = 1; ru <= rackUnits; ru++) {
    const equipment = ru === switchUnit || ru === panelUnit;
    const key = ru % 5 === 0 || ru === 1;
    if (key) svg += `<line x1="${LEFT - 5}" y1="${y(ru) + RU}" x2="${LEFT}" y2="${y(ru) + RU}" stroke="#64748b" stroke-width="2"/>`;
    svg += `<text x="${LEFT - 8}" y="${y(ru) + RU / 2 + 5}" text-anchor="end" font-size="${equipment ? 20 : key ? 17 : 15}" ${equipment ? 'font-weight="700"' : ''} ${FONT} fill="${equipment ? '#1d4ed8' : '#4b5563'}">${ru}U</text>`;
  }
  const centre = LEFT + RAIL + EQUIPMENT / 2;
  svg += `<text x="${centre}" y="${y(panelUnit) - 10}" text-anchor="middle" font-size="19" font-weight="700" ${FONT} fill="#111827">Fiber Patch Panel</text>` +
    `<g transform="translate(${LEFT + RAIL}, ${y(panelUnit)}) scale(${miniPanel})">${patchPanel(ports, usedPorts, false)}</g>` +
    `<text x="${centre}" y="${y(panelUnit) + 2 * RU + 16}" text-anchor="middle" font-size="16" ${FONT} fill="#4b5563">${ports.length}-PORT</text>` +
    `<text x="${centre}" y="${y(switchUnit) - 10}" text-anchor="middle" font-size="19" font-weight="700" ${FONT} fill="#111827">${esc(model)}</text>` +
    `<g transform="translate(${LEFT + RAIL}, ${y(switchUnit)}) scale(${mini})">${switchPanel(usedSwitch, false)}</g>`;
  if (tray.length) svg += `<text x="${LEFT}" y="${trayY + 16}" font-size="17" font-weight="700" ${FONT} fill="#374151">Not rack-mounted</text>`;
  for (const d of others) svg += genericDevice(d, rackBoxes[d.deviceId]!, usedOn(d.deviceId), unit(d.position) ? 12 : 14);
  for (const c of connections) {
    for (const [from, to] of hops(c, patchPortAt(ports.indexOf(c.panel.port.label), ports, LEFT + RAIL, y(panelUnit), miniPanel),
      switchPortAt(c.switchInterface, LEFT + RAIL, y(switchUnit), mini), rackBoxes)) svg += cable(from, to, status(c));
  }
  // The two cards: each line as [x, baseline, size, bold, colour, text], the card as tall and wide as its lines.
  type Line = [number, number, number, boolean, string, string];
  const card = (x: number, lines: Line[], extra = '', minWidth = 0) => {
    const width = Math.max(minWidth, ...lines.map(([lx, , size, bold, , text]) => lx + textWidth(text, size, bold) + 25));
    const height = Math.max(...lines.map(([, baseline]) => baseline)) + 26;
    const svgLines = lines.map(([lx, baseline, size, bold, colour, text]) =>
      `<text x="${lx}" y="${baseline}" font-size="${size}"${bold ? ' font-weight="700"' : ''} ${FONT} fill="${colour}">${esc(text)}</text>`).join('');
    return { width, height, svg: (left: number) => `<g transform="translate(${left}, ${CARD_TOP})"><rect width="${width}" height="${height}" fill="white" stroke="#d1d5db" stroke-width="2" rx="8"/>${extra}${svgLines}</g>` };
  };
  const equipment = card(25, [
    [25, 50, 34, true, '#111827', 'Equipment Configuration'],
    [25, 95, 26, true, '#374151', 'Switch:'],
    [45, 125, 22, false, '#4b5563', model],
    [45, 152, 22, false, '#4b5563', `Hostname: ${view.device?.hostname ?? ''}`],
    [45, 179, 22, true, '#1d4ed8', `Rack Unit: ${switchUnit}U`],
    [25, 220, 26, true, '#374151', 'Patch Panel:'],
    [45, 247, 22, false, '#4b5563', `${ports.length}-Port Fiber Panel`],
    [45, 274, 22, false, '#4b5563', `Connector: LC/PC • RU: ${panelUnit}U`],
  ], '', 450);
  const statuses = [['Installed', 'Existing Connections', CABLE.installed, 94], ['In Progress', 'New Connections', CABLE['in-progress'], 164], ['Planned', 'Future Connections', CABLE.planned, 234]] as const;
  const legend = card(25, [[25, 50, 34, true, '#111827', 'Connection Status'],
    ...statuses.flatMap(([label, note, , at]): Line[] => [[75, at + 7, 24, true, '#374151', label], [75, at + 31, 19, false, '#6b7280', note]])],
    statuses.map(([, , colour, at]) => `<line x1="25" y1="${at}" x2="63" y2="${at}" stroke="${colour}" stroke-width="8" stroke-linecap="round"/>`).join(''), 320);
  const panelHeading = CARD_TOP + Math.max(equipment.height, legend.height) + 40;
  svg += equipment.svg(ENLARGED_X - 20) + legend.svg(ENLARGED_X + PANEL_WIDTH * SCALE - legend.width) +
    `<text x="${ENLARGED_X + PANEL_WIDTH * SCALE / 2}" y="${panelHeading}" text-anchor="middle" font-size="22" font-weight="700" ${FONT} fill="#111827">Fiber Patch Panel</text>` +
    `<g transform="translate(${ENLARGED_X}, ${panelHeading + 60}) scale(${SCALE})">${patchPanel(ports, usedPorts, true)}</g>` +
    `<text x="${ENLARGED_X + PANEL_WIDTH * SCALE / 2}" y="1058" text-anchor="middle" font-size="22" font-weight="700" ${FONT} fill="#111827">${esc(model)}</text>` +
    `<g transform="translate(${ENLARGED_X}, 1080) scale(${SCALE})">${switchPanel(usedSwitch, true)}</g>`;
  for (const d of converters) svg += genericDevice(d, enlargedBoxes[d.deviceId]!, usedOn(d.deviceId), 20);
  for (const c of connections) {
    for (const [from, to] of hops(c, patchPortAt(ports.indexOf(c.panel.port.label), ports, ENLARGED_X, panelHeading + 60, SCALE),
      switchPortAt(c.switchInterface, ENLARGED_X, 1080, SCALE), enlargedBoxes)) svg += cable(from, to, status(c));
  }
  return `data:image/svg+xml;base64,${Buffer.from(`${svg}</svg>`).toString('base64')}`;
}
