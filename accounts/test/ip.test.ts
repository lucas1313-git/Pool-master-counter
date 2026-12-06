import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rateLimitIpSubject } from '../src/ip.ts';

describe('rateLimitIpSubject', () => {
  it('keeps an IPv4 address as it is', () => {
    assert.equal(rateLimitIpSubject('203.0.113.9'), '203.0.113.9');
    assert.equal(rateLimitIpSubject(' 10.0.0.1 '), '10.0.0.1');
  });

  it('counts an IPv6 address by its /64 network, however it is written', () => {
    const net = '2001:db8:aa:bb::/64';
    for (const ip of [
      '2001:db8:aa:bb::1',
      '2001:0DB8:00AA:00BB:ffff:ffff:ffff:fffe',
      '2001:db8:aa:bb:1:2:3:4',
      '[2001:db8:aa:bb::5]',
      '2001:db8:aa:bb::1%en0',
      '2001:db8:aa:bb:0:0:1.2.3.4',
    ]) {
      assert.equal(rateLimitIpSubject(ip), net, ip);
    }
    assert.equal(rateLimitIpSubject('2001:db8:aa:bc::1'), '2001:db8:aa:bc::/64');
    assert.equal(rateLimitIpSubject('::1'), '0:0:0:0::/64');
    assert.equal(rateLimitIpSubject('2001:db8::'), '2001:db8:0:0::/64');
  });

  it('counts an IPv4-mapped IPv6 address as the IPv4 address', () => {
    assert.equal(rateLimitIpSubject('::ffff:198.51.100.7'), '198.51.100.7');
    assert.equal(rateLimitIpSubject('::ffff:c633:6407'), '198.51.100.7');
  });

  it('keeps anything else as it is, lower-cased, and "unknown" when missing', () => {
    assert.equal(rateLimitIpSubject(null), 'unknown');
    assert.equal(rateLimitIpSubject(''), 'unknown');
    assert.equal(rateLimitIpSubject('Not-An-IP'), 'not-an-ip');
    assert.equal(rateLimitIpSubject('198.51.100.256'), '198.51.100.256');
    assert.equal(rateLimitIpSubject('1:2:3:4:5:6:7:8:9'), '1:2:3:4:5:6:7:8:9');
    assert.equal(rateLimitIpSubject('1::2::3'), '1::2::3');
  });
});
