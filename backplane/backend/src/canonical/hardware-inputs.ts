import { z } from 'zod';
import { hardwareProfileId } from './hardware-definitions';
export const hnId = z
  .string()
  .min(1)
  .max(200)
  .refine((s) => !s.includes('\0') && !/[\uD800-\uDFFF]/u.test(s));
export const hnName = z
  .string()
  .refine((s) => !s.includes('\0') && !/[\uD800-\uDFFF]/u.test(s))
  .transform((s) => s.trim())
  .pipe(z.string().min(1).max(200));
export const hnReason = z
  .string()
  .refine((s) => !s.includes('\0') && !/[\uD800-\uDFFF]/u.test(s))
  .transform((s) => s.trim())
  .pipe(z.string().min(1).max(1000));
export const hnRev = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
/** Input of registering a profiled device. */
export const hardwareInputs = {
  createProfiledDevice: z
    .object({
      name: hnName,
      partModelId: hnId.nullable(),
      serial: hnName.nullable(),
      locationId: hnId.nullable(),
      hardwareProfileId: z.literal(hardwareProfileId),
      reason: hnReason,
    })
    .strict(),
};
