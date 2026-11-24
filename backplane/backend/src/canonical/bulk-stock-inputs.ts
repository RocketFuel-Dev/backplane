import { z } from 'zod';
const input = z.string().refine(value => !value.includes('\u0000'), 'NUL is not supported');
const id = input.pipe(z.string().min(1).max(200));
const text = input.pipe(z.string().trim().min(1).max(1000));
const quantity = z.number().int().safe().positive();
const fact = { quantity, reason: text, sourceReference: text.nullable() };

/** Inputs of the cable stock functions. */
export const bulkStockInputs = {
  register: z.object({ partModelId: id, unit: z.literal('each'), partNumber: input.pipe(z.string().trim().min(1).max(200)).nullable().optional(), locationId: id, ...fact }).strict(),
  add: z.object({ stockId: id, locationId: id, ...fact }).strict(),
  move: z.object({ stockId: id, fromLocationId: id, toLocationId: id, ...fact }).strict(),
};
