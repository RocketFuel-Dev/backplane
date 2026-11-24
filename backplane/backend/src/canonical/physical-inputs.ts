import { z } from 'zod';

const name = z.string().trim().min(1).max(200);
const id = z.string().min(1).max(200);
const reason = z.string().trim().min(1).max(1000);
const kind = z.enum(['switch', 'converter', 'server', 'other']);
const position = name.nullable();
const end = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('panelPort'), portId: id }).strict(),
  z.object({ kind: z.literal('devicePort'), portId: id }).strict(),
]);

/** Inputs of the device and patch functions. */
export const physicalInputs = {
  createPartModel: z.object({ manufacturer: name.nullable(), model: name, kind }).strict(),
  createInventoryLocation: z.object({ kind: z.enum(['site', 'warehouse']), siteId: id.nullable(), name: name.nullable() }).strict(),
  renameDevice: z.object({ deviceId: id, name }).strict(),
  planDeviceInstallation: z.object({ deviceId: id, siteId: id, position }).strict(),
  installDevice: z.object({ deviceId: id, siteId: id, position, reason }).strict(),
  createDevice: z.object({
    name, kind, partModelId: id.nullable(), serial: name.nullable(), locationId: id.nullable(),
    profile: z.enum(['generic-converter-2port@1', 'manual-physical@1']),
    portLabels: z.array(name).max(10000).refine(labels => new Set(labels).size === labels.length, 'Port names must be unique'), reason,
  }).strict(),
  deviceFromAsset: z.object({
    assetId: id, name, kind, profile: z.enum(['generic-converter-2port@1', 'manual-physical@1']),
    portLabels: z.array(name).max(10000).refine(labels => new Set(labels).size === labels.length, 'Port names must be unique'),
  }).strict(),
  endDeviceInstallation: z.object({ deviceId: id, siteId: id, reason }).strict(),
  createLocalPatch: z.object({ siteId: id, endpointId: id.nullable(), a: end, b: end, state: z.enum(['planned', 'installed']), reason }).strict(),
  reassignLocalPatch: z.object({ patchId: id, endpointId: id.nullable(), a: end, b: end, reason }).strict(),
  setLocalPatchState: z.object({ patchId: id, state: z.enum(['installed', 'cancelled', 'removed']), reason }).strict(),
};
