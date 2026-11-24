import { DatabaseSync } from 'node:sqlite';
import { CanonicalError, type Tx } from './store';
import { hardwareDefinition, hardwareProfileId, compare } from './hardware-definitions';
import { createDevice } from './physical-store';
import { z } from 'zod';
import { parseInput } from './input';
import { hardwareInputs } from './hardware-inputs';

export function hnFailure(phase: 'C' | 'E' | 'F'): never {
  const [code, message, status] = (
    {
      C: ['NOT_FOUND', 'Referenced record does not exist', 404],
      E: ['DEPENDENCY_CONFLICT', 'Recorded relationships conflict; refresh and review', 409],
      F: ['INVALID_INPUT', 'Invalid hardware or network facts', 400],
    } as const
  )[phase];
  throw new CanonicalError(code, message, status);
}
export function hnRequire(db: DatabaseSync, table: string, id: string) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
  if (!row) hnFailure('C');
  return row;
}

/**
 * Registers an Arista 7280CR3A-32S with the documented port layout: its 33 ports, each mapped to its slot. Only
 * that exact model may carry the profile; nothing is inferred from a similar name.
 */
export function createProfiledDevice(tx: Tx, input: z.input<typeof hardwareInputs.createProfiledDevice>): string {
  const p = parseInput(hardwareInputs.createProfiledDevice, input);
  const { db } = tx;
  const part = p.partModelId === null ? null : hnRequire(db, 'part_models', p.partModelId);
  if (p.locationId !== null) hnRequire(db, 'inventory_locations', p.locationId);
  if (part && (part.kind !== 'switch' || part.manufacturer !== 'Arista' || part.model !== '7280CR3A-32S')) hnFailure('F');
  const id = createDevice(tx, {
    name: p.name, kind: 'switch', partModelId: p.partModelId, serial: p.serial, locationId: p.locationId,
    profile: 'manual-physical@1', portLabels: PROFILE_PORT_LABELS, reason: p.reason,
  });
  profileDevice(tx, id);
  return id;
}

/** The 32S's ports, in its profile's order: a device given these ports can then be profiled. */
export const PROFILE_PORT_LABELS = hardwareDefinition.slots.map(s => s.defaultLabel);

/** Gives a device with the 32S's ports (PROFILE_PORT_LABELS) the 32S hardware profile, mapping each port to its slot. */
export function profileDevice({ db }: Tx, id: string): void {
  const now = new Date().toISOString();
  db.prepare('INSERT INTO device_hardware_profiles(device_id,profile_id,created_at,updated_at) VALUES(?,?,?,?)').run(id, hardwareProfileId, now, now);
  const mappings = db.prepare('SELECT id,ordinal FROM device_ports WHERE device_id=? ORDER BY ordinal').all(id)
    .map(row => ({ portId: String(row.id), slotKey: hardwareDefinition.slots[Number(row.ordinal)]!.key }))
    .sort((a, b) => compare(a.slotKey, b.slotKey) || compare(a.portId, b.portId));
  for (const m of mappings) db.prepare('INSERT INTO device_hardware_slots(device_id,slot_key,device_port_id) VALUES(?,?,?)').run(id, m.slotKey, m.portId);
}
