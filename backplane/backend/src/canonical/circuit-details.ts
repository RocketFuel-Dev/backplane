import { DatabaseSync } from 'node:sqlite';
import { CIRCUIT_DETAIL_GROUPS, CircuitDetailField } from '../../../shared/circuitDetails';
import { detailStore } from './details';

/**
 * Circuit details beyond type, name and endpoints: reference, provider, bandwidth, status, installed date and
 * the partner contact. Our side (A or Z) is not stored here: it is which endpoint we own.
 */
export const circuitDetails = detailStore<CircuitDetailField>(CIRCUIT_DETAIL_GROUPS, 'circuit_details', 'circuit_id');

