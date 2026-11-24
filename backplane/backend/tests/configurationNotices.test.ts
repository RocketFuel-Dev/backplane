import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CanonicalStore, type Tx } from '../src/canonical/store';
import { createDevice, createPartModel } from '../src/canonical/physical-store';
import { createProfiledDevice } from '../src/canonical/hardware-store';
import {
  generationModelScope,
  hardwareDefinition,
  hardwareProfileId,
} from '../src/canonical/hardware-definitions';
import { hnRead } from '../src/canonical/hardware-network-read-schema';

const supportedPhysicalMessage =
  'Recorded physical representation is not hardware validated; installed hardware, optics, EOS version and active L1 profile remain unverified.';
const disabledPhysicalMessage =
  'Recorded physical representation is not hardware validated; configuration generation is disabled.';
const supportedLayoutMessage =
  'Documented cage layout is attached; installed hardware, optics, EOS version and active L1 profile remain unverified.';
const disabledLayoutMessage =
  'Documented cage layout is attached; installed hardware and operating modes remain unverified. Configuration generation is unavailable.';

function addModel(tx: Tx, manufacturer: string | null, model: string, kind: 'switch' | 'converter' | 'other') {
  return createPartModel(tx, { manufacturer, model, kind });
}

function addManualDevice(
  tx: Tx,
  name: string,
  kind: 'switch' | 'converter' | 'other',
  partModelId: string | null,
) {
  return createDevice(tx, {
    name,
    kind,
    partModelId,
    serial: null,
    locationId: null,
    profile: kind === 'converter' ? 'generic-converter-2port@1' : 'manual-physical@1',
    portLabels: kind === 'converter' ? ['A', 'B'] : [],
    reason: 'Synthetic configuration-notice test fixture',
  });
}

function attachProfile(tx: Tx, deviceId: string) {
  const now = '2026-10-15T00:00:00.000Z';
  tx.db
    .prepare('INSERT INTO device_hardware_profiles(device_id,profile_id,created_at,updated_at) VALUES(?,?,?,?)')
    .run(deviceId, hardwareProfileId, now, now);
}

function tableCounts(store: CanonicalStore) {
  return store
    .rows("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .map(({ name }) => [
      String(name),
      Number(store.rows(`SELECT count(*) AS count FROM "${String(name)}"`)[0]!.count),
    ]);
}

test('the exact 32S profile advertises its implemented adapter without weakening physical limitations', () => {
  assert.equal(hardwareDefinition.configurationGeneration, true);
  assert.equal(hardwareDefinition.breakoutSelection, false);
  assert.deepEqual(
    hardwareDefinition.limitations.map(limit => limit.code),
    ['WHOLE_CAGE_ONLY', 'INSTALLED_HARDWARE_UNVERIFIED', 'DOCUMENTATION_CONFLICT', 'NO_EOS_INTERFACE_MAPPING'],
  );
  assert.deepEqual(generationModelScope, [
    {
      manufacturer: 'Arista',
      model: '7280CR3A-32P',
      identityStatus: 'unverified',
      hardwareDefinitionId: null,
      configurationGeneration: false,
      blockers: ['EXACT_MODEL_IDENTITY_UNRESOLVED', 'OUTPUT_ADAPTER_UNIMPLEMENTED', 'DEPLOYMENT_POLICY_UNRESOLVED'],
    },
    {
      manufacturer: 'Arista',
      model: '7280CR3A-32S',
      identityStatus: 'vendor-documented',
      hardwareDefinitionId: hardwareProfileId,
      configurationGeneration: true,
      blockers: [],
    },
  ]);
});

test('the strict read schema accepts only the exact per-model generation claims', () => {
  assert.doesNotThrow(() => hnRead.hardwareDefinitions.parse(structuredClone([hardwareDefinition])));
  assert.doesNotThrow(() => hnRead.generationModelScope.parse(structuredClone(generationModelScope)));

  const staleDefinition: any = structuredClone(hardwareDefinition);
  staleDefinition.configurationGeneration = false;
  assert.throws(() => hnRead.hardwareDefinitions.parse([staleDefinition]));

  const stale32S: any = structuredClone(generationModelScope);
  stale32S[1].configurationGeneration = false;
  stale32S[1].blockers = ['OUTPUT_ADAPTER_UNIMPLEMENTED'];
  assert.throws(() => hnRead.generationModelScope.parse(stale32S));

  const overstated32P: any = structuredClone(generationModelScope);
  overstated32P[0].configurationGeneration = true;
  overstated32P[0].blockers = [];
  assert.throws(() => hnRead.generationModelScope.parse(overstated32P));
});

test('normal reads change notices only for an exact profiled 32S and remain read-only', () => {
  const store = new CanonicalStore(':memory:');
  try {
    const ids = store.write({ type: 'testFixture', payload: {} }, tx => {
      const supportedModel = addModel(tx, 'Arista', '7280CR3A-32S', 'switch');
      const supported = createProfiledDevice(tx, {
        name: 'supported-32s',
        partModelId: supportedModel,
        serial: null,
        locationId: null,
        hardwareProfileId,
        reason: 'Synthetic configuration-notice test fixture',
      });

      const missingProfileModel = addModel(tx, 'Arista', '7280CR3A-32S', 'switch');
      const missingProfile = addManualDevice(tx, 'missing-profile-32s', 'switch', missingProfileModel);

      const model32P = addModel(tx, 'Arista', '7280CR3A-32P', 'switch');
      const mismatchedProfile = addManualDevice(tx, 'mismatched-profile-32p', 'switch', model32P);
      attachProfile(tx, mismatchedProfile);

      const unknown = addManualDevice(tx, 'unknown-manual', 'switch', null);
      const otherMakerModel = addModel(tx, 'Juniper', '7280CR3A-32S', 'switch');
      const otherMaker = addManualDevice(tx, 'other-maker', 'switch', otherMakerModel);
      attachProfile(tx, otherMaker);
      const otherModelPart = addModel(tx, 'Arista', 'Other', 'switch');
      const otherModel = addManualDevice(tx, 'other-model', 'switch', otherModelPart);
      attachProfile(tx, otherModel);
      const converterModel = addModel(tx, 'Example', 'Two-port', 'converter');
      const converter = addManualDevice(tx, 'converter', 'converter', converterModel);

      return { supported, missingProfile, mismatchedProfile, unknown, otherMaker, otherModel, converter };
    });

    const before = {
      changes: store.changeLog(),
      history: store.outputGenerations(undefined, 100, undefined),
      tables: tableCounts(store),
    };
    const snapshot = store.snapshot();
    const after = {
      changes: store.changeLog(),
      history: store.outputGenerations(undefined, 100, undefined),
      tables: tableCounts(store),
    };
    assert.deepEqual(after, before, 'normal reads must not mutate history, the change log, or any table count');

    const physicalMessage = (deviceId: string) =>
      snapshot.warnings.find(warning => warning.code === 'HARDWARE_UNVERIFIED' && warning.entityId === deviceId)?.message;
    assert.equal(physicalMessage(ids.supported), supportedPhysicalMessage);
    for (const deviceId of [
      ids.missingProfile,
      ids.mismatchedProfile,
      ids.unknown,
      ids.otherMaker,
      ids.otherModel,
      ids.converter,
    ]) assert.equal(physicalMessage(deviceId), disabledPhysicalMessage);

    assert.equal(
      snapshot.hardwareWarnings.find(warning => warning.code === 'DOCUMENTED_LAYOUT_ONLY' && warning.deviceId === ids.supported)?.message,
      supportedLayoutMessage,
    );
    for (const deviceId of [ids.mismatchedProfile, ids.otherMaker, ids.otherModel]) {
      assert.equal(
        snapshot.hardwareWarnings.find(warning => warning.code === 'DOCUMENTED_LAYOUT_ONLY' && warning.deviceId === deviceId)?.message,
        disabledLayoutMessage,
      );
    }
    assert.equal(
      snapshot.hardwareWarnings.find(warning => warning.code === 'MODEL_IDENTITY_UNRESOLVED' && warning.deviceId === ids.mismatchedProfile)?.message,
      'The recorded 7280CR3A-32P model identity is unverified; no validated hardware definition or configuration generation is available.',
    );
    assert.equal(
      snapshot.warnings.filter(warning => warning.code === 'LOCATION_UNKNOWN').length,
      Object.keys(ids).length,
      'unrelated physical warnings stay unchanged',
    );
  } finally {
    store.close();
  }
});
