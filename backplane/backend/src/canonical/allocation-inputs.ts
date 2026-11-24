import { z } from 'zod';
const clean = z.string().refine(s => !s.includes('\0'));
const id = clean.pipe(z.string().min(1).max(200));
const text = clean.pipe(z.string().trim().min(1).max(1000));
const quantity = z.number().int().positive().safe();
export const resource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('asset'), assetId: id }).strict(),
  z.object({ kind: z.literal('bulkStock'), stockId: id, locationId: id, quantity }).strict(),
]);
/** Inputs of the inventory assignment functions. */
export const allocationInputs = {
  assign: z.object({ patchId: id, resource, reason: text }).strict(),
  release: z.object({ allocationId: id }).strict(),
};
export type Resource = z.infer<typeof resource>;
