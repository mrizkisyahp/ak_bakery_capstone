const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeClientIp, extractClientIp } = require('../../src/utils/ip.util');

describe('ip.util', () => {
    it('mempertahankan alamat IPv4 standar setelah trim', () => {
        assert.equal(normalizeClientIp('127.0.0.1'), '127.0.0.1');
        assert.equal(normalizeClientIp('  203.0.113.42  '), '203.0.113.42');
    });

    it('menormalisasi IPv4-mapped IPv6 ke IPv4 kanonis agar bucket identik', () => {
        assert.equal(normalizeClientIp('::ffff:203.0.113.10'), '203.0.113.10');
        assert.equal(normalizeClientIp('::FFFF:198.51.100.7'), '198.51.100.7');
        assert.equal(normalizeClientIp('0:0:0:0:0:ffff:cb00:710a'), '203.0.113.10');
        assert.equal(normalizeClientIp('[::ffff:198.51.100.7]%eth0'), '198.51.100.7');
    });

    it('menormalisasi alamat IPv6 ke prefix /64 dan melepas zone ID / bracket', () => {
        assert.equal(normalizeClientIp('2001:0db8:0000:0001::1'), '2001:db8:0:1::/64');
        assert.equal(
            normalizeClientIp('2001:db8:0:1:abcd:ef01:2345:6789'),
            '2001:db8:0:1::/64'
        );
        assert.equal(normalizeClientIp('[2001:DB8:0:1::99]%wlan0'), '2001:db8:0:1::/64');
        assert.notEqual(
            normalizeClientIp('2001:db8:0:2::1'),
            normalizeClientIp('2001:db8:0:1::1')
        );
        assert.equal(normalizeClientIp('::1'), '0:0:0:0::/64');
        assert.equal(normalizeClientIp('64:ff9b::203.0.113.1'), '64:ff9b:0:0::/64');
    });

    it('menangani input kosong/non-IP dan extractClientIp dari req dengan aman', () => {
        assert.equal(normalizeClientIp(''), 'unknown');
        assert.equal(normalizeClientIp(null), 'unknown');
        assert.equal(normalizeClientIp(undefined), 'unknown');
        assert.equal(extractClientIp({ ip: '2001:db8:aaaa:bbbb:1::2' }), '2001:db8:aaaa:bbbb::/64');
        assert.equal(
            extractClientIp({ socket: { remoteAddress: '::ffff:192.0.2.55' } }),
            '192.0.2.55'
        );
        assert.equal(
            extractClientIp({
                proxyGuardExempt: true,
                ip: '203.0.113.1',
                ips: ['203.0.113.1', '198.51.100.77'],
            }),
            '198.51.100.77'
        );
        assert.equal(
            extractClientIp({
                proxyGuardExempt: false,
                ip: '203.0.113.1',
                ips: ['203.0.113.1', '198.51.100.77'],
            }),
            '203.0.113.1'
        );
        assert.equal(extractClientIp({}), 'unknown');
    });
});
