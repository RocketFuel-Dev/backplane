import { z } from 'zod';
// Reject NUL before trimming, never silently strip it.
const input = z.string().refine(value => !value.includes('\u0000'), 'NUL is not supported');
const id = input.pipe(z.string().min(1).max(200));
const label = input.pipe(z.string().trim().min(1).max(200));
const text = input.pipe(z.string().trim().min(1).max(1000));

/** Inputs of the item functions. */
export const inventoryInputs = {
  createAsset: z.object({ partModelId: id.nullable(), serial: label.nullable(), partNumber: label.nullable().optional(), locationId: id.nullable(), reason: text, sourceReference: text.nullable() }).strict(),
  moveAsset: z.object({ assetId: id, toLocationId: id, reason: text }).strict(),
  recordAssetCondition: z.object({ assetId: id, condition: text.nullable() }).strict(),
};
