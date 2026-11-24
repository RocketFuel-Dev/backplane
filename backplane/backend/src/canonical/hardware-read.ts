import { hnId } from "./hardware-inputs";
import { hnRead } from "./hardware-network-read-schema";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  hardwareDefinition,
  generationModelScope,
  compare,
} from "./hardware-definitions";
import { utcTimestampSchema } from "./network-inputs";
export function hardwareSnapshot(db: DatabaseSync) {
  const deviceHardwareProfiles = db
    .prepare("SELECT * FROM device_hardware_profiles ORDER BY device_id")
    .all()
    .map((r) => ({
      deviceId: hnId.parse(r.device_id),
      profileId: r.profile_id,
      createdAt: utcTimestampSchema.parse(r.created_at),
      updatedAt: utcTimestampSchema.parse(r.updated_at),
    }));
  const deviceHardwareSlots = db
    .prepare("SELECT * FROM device_hardware_slots")
    .all()
    .map((r) => ({
      deviceId: hnId.parse(r.device_id),
      slotKey: z.string().parse(r.slot_key),
      devicePortId: hnId.parse(r.device_port_id),
    }))
    .sort(
      (a, b) =>
        compare(a.deviceId, b.deviceId) ||
        hardwareDefinition.slots.findIndex((s) => s.key === a.slotKey) -
          hardwareDefinition.slots.findIndex((s) => s.key === b.slotKey),
    );
  const generationSupported = new Set(
    db
      .prepare(
        "SELECT d.id FROM devices d JOIN assets a ON a.id=d.id JOIN part_models p ON p.id=a.part_model_id JOIN device_hardware_profiles hp ON hp.device_id=d.id WHERE d.kind='switch' AND p.kind='switch' AND p.manufacturer='Arista' AND p.model='7280CR3A-32S' AND hp.profile_id=?",
      )
      .all(hardwareDefinition.id)
      .map((row) => String(row.id)),
  );
  const hardwareWarnings = deviceHardwareProfiles.map((p) => ({
    code: "DOCUMENTED_LAYOUT_ONLY",
    deviceId: p.deviceId,
    relatedIds: [] as string[],
    message: generationSupported.has(p.deviceId)
      ? "Documented cage layout is attached; installed hardware, optics, EOS version and active L1 profile remain unverified."
      : "Documented cage layout is attached; installed hardware and operating modes remain unverified. Configuration generation is unavailable.",
  }));
  for (const r of db
    .prepare(
      "SELECT d.id,a.part_model_id FROM devices d JOIN assets a ON a.id=d.id JOIN part_models p ON p.id=a.part_model_id WHERE p.manufacturer='Arista' AND p.model='7280CR3A-32P'",
    )
    .all())
    hardwareWarnings.push({
      code: "MODEL_IDENTITY_UNRESOLVED",
      deviceId: hnId.parse(r.id),
      relatedIds: [hnId.parse(r.part_model_id)],
      message:
        "The recorded 7280CR3A-32P model identity is unverified; no validated hardware definition or configuration generation is available.",
    });
  hardwareWarnings.sort(
    (a, b) => compare(a.deviceId, b.deviceId) || compare(a.code, b.code),
  );
  return z
    .object({
      hardwareDefinitions: hnRead.hardwareDefinitions,
      generationModelScope: hnRead.generationModelScope,
      deviceHardwareProfiles: hnRead.deviceHardwareProfiles,
      deviceHardwareSlots: hnRead.deviceHardwareSlots,
      hardwareWarnings: hnRead.hardwareWarnings,
    })
    .strict()
    .parse({
      hardwareDefinitions: structuredClone([hardwareDefinition]),
      generationModelScope: structuredClone(generationModelScope),
      deviceHardwareProfiles,
      deviceHardwareSlots,
      hardwareWarnings,
    });
}
