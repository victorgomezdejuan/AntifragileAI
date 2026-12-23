// proxy-abuse-hardening, D5: the rate-limit key of an address.
import { rateLimitAddress } from '../clientIp';

describe('rateLimitAddress', () => {
  it.each([
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::1', '2001:db8:1:2::/64'],
    ['2001:0DB8:0001:0002::1', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['2001:db8:0:0:1::', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['::', '0:0:0:0::/64'],
    ['::1:2:3:4:5', '0:0:0:1::/64'],
    ['::ffff:198.51.100.23', '198.51.100.23'],
    ['::FFFF:c633:6417', '198.51.100.23'],
  ])('%s -> %s', (address, key) => {
    expect(rateLimitAddress(address)).toBe(key);
  });

  it.each(['198.51.100.23', 'unknown', '', 'a:b', '1:2:3', '::1]/x[', 'fe80::1%eth0', '1::2::3'])('%j stays as it is', (address) => {
    expect(rateLimitAddress(address)).toBe(address);
  });

  it('two prefixes that differ in the fourth group are different keys', () => {
    expect(rateLimitAddress('2001:db8:1:2::1')).not.toBe(rateLimitAddress('2001:db8:1:3::1'));
  });
});
