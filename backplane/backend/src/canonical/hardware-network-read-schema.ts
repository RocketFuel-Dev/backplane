import { z } from "zod";
import { hnId, hnRev as hnRevision } from "./hardware-inputs";
import { childIdSchema as childId } from "./network-inputs";
import { hardwareProfileId } from "./hardware-definitions";
import {
  generationModelScope as generationScope,
  hardwareDefinition,
} from "./hardware-definitions";
const slotKeys = hardwareDefinition.slots.map((s) => s.key) as [
  string,
  ...string[],
];
// Non-transforming validation of every new read scalar, including nested event facts.
// Keep this contract aligned with frontend hardwareNetworkRead; old projections are untouched.
const text = z
  .string()
  .refine((s) => !s.includes("\0") && !/[\uD800-\uDFFF]/u.test(s));
const name = text
  .refine((s) => s === s.trim())
  .pipe(z.string().min(1).max(200));
const timestamp = z.string().datetime();
const family = z.enum(["ipv4", "ipv6"]);
const ip = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[\x01-\x7f]+$/);
const cidr = z
  .string()
  .min(1)
  .max(68)
  .regex(/^[\x01-\x7f]+$/);
const routeScope = z
  .object({
    kind: z.enum(["unknown", "default", "vrf"]),
    vrfName: name.nullable(),
  })
  .strict();
const netInterface = z
  .object({
    id: childId,
    label: name,
    kind: z.enum(["physical", "logical", "unresolved"]),
    devicePortId: hnId.nullable(),
    addresses: z.array(z.object({ family, cidr }).strict()).max(256),
  })
  .strict();
const route = z
  .object({
    id: childId,
    family,
    destination: cidr.nullable(),
    nextHop: ip.nullable(),
    egressInterfaceId: childId.nullable(),
  })
  .strict();
const path = z
  .object({
    id: childId,
    name,
    intent: z.enum(["oob", "inband", "unknown"]),
    interfaceIds: z.array(childId).max(256),
    circuitId: hnId.nullable(),
  })
  .strict();
const factsShape = {
  name,
  routeScope,
  interfaces: z.array(netInterface).max(256),
  routes: z.array(route).max(256),
  managementPaths: z.array(path).max(256),
  notes: text.pipe(z.string().max(1000)).nullable(),
};
export const readNetworkFacts = z.object(factsShape).strict();
export const networkContext = z
  .object({
    id: hnId,
    deviceId: hnId,
    revision: hnRevision,
    ...factsShape,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
  .strict();
const definition = z
  .object({
    id: z.literal(hardwareProfileId),
    manufacturer: z.literal("Arista"),
    model: z.literal("7280CR3A-32S"),
    documentationStatus: z.literal("vendor-documented"),
    representationMode: z.literal("whole-cage"),
    configurationGeneration: z.literal(true),
    breakoutSelection: z.literal(false),
    sources: z.array(
      z
        .object({
          id: z.enum(["V1", "V2"]),
          url: z.string(),
          sha256: z.string(),
        })
        .strict(),
    ),
    limitations: z.array(
      z.object({ code: text, message: text }).strict(),
    ),
    slots: z.array(
      z
        .object({
          key: z.enum(slotKeys),
          ordinal: z.number().int(),
          defaultLabel: z.string(),
          kind: z.enum(["front-cage", "management-ethernet"]),
          frontPanelNumber: z.number().int().nullable(),
          pairKey: z.string().nullable(),
          pairRole: z.enum(["primary", "secondary"]).nullable(),
          documentedConnector: z.string(),
          documentedModeGroup: z.enum([
            "front-1-12",
            "front-13-28",
            "front-29-32",
            "management",
          ]),
        })
        .strict(),
    ),
    documentedModeGroups: z.array(
      z
        .object({
          id: z.string(),
          sourceIds: z.array(z.string()),
          statements: z.array(z.string()),
        })
        .strict(),
    ),
  })
  .strict()
  .refine(
    (d) => JSON.stringify(d) === JSON.stringify(hardwareDefinition),
    "Unsupported hardware definition",
  );
const scope = z.discriminatedUnion("model", [
  z
    .object({
      manufacturer: z.literal("Arista"),
      model: z.literal("7280CR3A-32P"),
      identityStatus: z.literal("unverified"),
      hardwareDefinitionId: z.null(),
      configurationGeneration: z.literal(false),
      blockers: z.tuple([
        z.literal("EXACT_MODEL_IDENTITY_UNRESOLVED"),
        z.literal("OUTPUT_ADAPTER_UNIMPLEMENTED"),
        z.literal("DEPLOYMENT_POLICY_UNRESOLVED"),
      ]),
    })
    .strict(),
  z
    .object({
      manufacturer: z.literal("Arista"),
      model: z.literal("7280CR3A-32S"),
      identityStatus: z.literal("vendor-documented"),
      hardwareDefinitionId: z.literal(hardwareProfileId),
      configurationGeneration: z.literal(true),
      blockers: z.tuple([]),
    })
    .strict(),
]);
export const hnRead = {
  hardwareDefinitions: z.array(definition).length(1),
  generationModelScope: z
    .array(scope)
    .refine((s) => JSON.stringify(s) === JSON.stringify(generationScope)),
  deviceHardwareProfiles: z.array(
    z
      .object({
        deviceId: hnId,
        profileId: z.literal(hardwareProfileId),
        createdAt: timestamp,
        updatedAt: timestamp,
      })
      .strict(),
  ),
  deviceHardwareSlots: z.array(
    z
      .object({ deviceId: hnId, slotKey: z.enum(slotKeys), devicePortId: hnId })
      .strict(),
  ),
  hardwareWarnings: z.array(
    z
      .object({
        code: text,
        deviceId: hnId,
        relatedIds: z.array(hnId),
        message: text,
      })
      .strict(),
  ),
  networkContexts: z.array(networkContext),
  networkChildIdentities: z.array(
    z
      .object({
        id: childId,
        contextId: hnId,
        kind: z.enum(["interface", "route", "managementPath"]),
        createdRevision: hnRevision,
        retiredRevision: hnRevision.nullable(),
      })
      .strict(),
  ),
  networkWarnings: z.array(
    z
      .object({
        code: text,
        contextId: hnId,
        relatedIds: z.array(hnId),
        message: text,
      })
      .strict(),
  ),
};
