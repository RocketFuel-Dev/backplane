import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isValidCIDR, isGatewayInSubnet } from '../src/utils/ipValidation';

test('CIDR validators reject malformed suffixes instead of truncating them', () => {
  for (const value of ['192.0.2.2/24oops','192.0.2.2/24/extra','192.0.2.2/33','192.0.2.2/-1','192.0.2.2/','192.0.2.2','192.0.2.2/0']) {
    assert.equal(isValidCIDR(value), false, value);
    assert.equal(isGatewayInSubnet(value, '192.0.2.2'), false, value);
  }
});

test('subnet checks retain valid boundary behavior', () => {
  for (const [address,gateway,expected] of [
    ['192.0.2.2/31','192.0.2.3',true], ['192.0.2.2/31','192.0.2.4',false],
    ['192.0.2.2/32','192.0.2.2',true], ['192.0.2.2/32','192.0.2.3',false],
    ['192.0.2.2/24','192.0.2.254',true], ['192.0.2.2/24','192.0.3.1',false],
    ['192.0.2.2/24','999.0.2.1',false],
  ] as const) assert.equal(isGatewayInSubnet(address,gateway),expected);
});
