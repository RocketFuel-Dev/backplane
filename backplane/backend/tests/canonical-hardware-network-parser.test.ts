import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIP, parseCIDR, addressKey } from '../src/canonical/network-ip';

test('HN-21 pure literal parser: grammar, family, host bits and comparison-only equivalence', () => {
  for (const value of ['0.0.0.0', '192.0.2.1', '255.255.255.255']) assert.equal(parseIP(value)?.family, 'ipv4');
  for (const value of ['::', '::1', '2001:DB8::1', '1:2:3:4:5:6:7:8', '::ffff:192.0.2.1', '1:2:3:4:5:6:192.0.2.1'])
    assert.equal(parseIP(value)?.family, 'ipv6');
  for (const value of [
    '01.2.3.4',
    '256.0.0.1',
    '1.2.3',
    '+1.2.3.4',
    '1.2.3.4 ',
    ' 1.2.3.4',
    '0x7f000001',
    '127.1',
    'fe80::1%eth0',
    '[::1]',
    '1::2::3',
    '1:2:3:4:5:6:7',
    ':1:2:3:4:5:6:7',
    '1:2:3:4:5:6:7:',
    '1:2:3:4:5:6:7::8',
    '::ffff:192.00.2.1',
    '192.0.2.1::',
    '::g',
    'localhost',
    '::1/128',
    '::1\n',
    '192.0.2.1\n',
    '::1\0',
  ])
    assert.equal(parseIP(value), null, value);
  for (const [family, cidr] of [
    ['ipv4', '192.0.2.1/32'],
    ['ipv4', '192.0.2.0/31'],
    ['ipv4', '0.0.0.0/0'],
    ['ipv6', '2001:db8::1/128'],
    ['ipv6', '2001:db8::/64'],
    ['ipv6', '::/0'],
  ] as const)
    assert.ok(parseCIDR(cidr, family, true), cidr);
  for (const [family, cidr] of [
    ['ipv4', '192.0.2.1/31'],
    ['ipv4', '192.0.2.1/0'],
    ['ipv4', '0.0.0.0/33'],
    ['ipv6', '::/129'],
    ['ipv6', '2001:db8::1/64'],
    ['ipv6', '::/01'],
    ['ipv6', '::/+1'],
    ['ipv4', '::ffff:192.0.2.1/32'],
  ] as const)
    assert.equal(parseCIDR(cidr, family, true), null, cidr);
  assert.ok(parseCIDR('192.0.2.7/0', 'ipv4'));
  assert.ok(parseCIDR('2001:db8::1/64', 'ipv6'));
  assert.equal(
    addressKey(parseCIDR('::ffff:192.0.2.1/128', 'ipv6')!),
    addressKey(parseCIDR('0:0:0:0:0:FFFF:C000:0201/128', 'ipv6')!),
  );
  assert.notEqual(addressKey(parseCIDR('::/0', 'ipv6')!), addressKey(parseCIDR('::/128', 'ipv6')!));
  assert.notEqual(
    addressKey(parseCIDR('192.0.2.1/32', 'ipv4')!),
    addressKey(parseCIDR('::ffff:192.0.2.1/32', 'ipv6')!),
  );
});
