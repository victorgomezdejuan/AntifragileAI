/**
 * Rate-limit key of a client address. An IPv6 client usually controls a whole /64, so its key is that
 * prefix; an IPv4-mapped IPv6 address is the IPv4 one. Anything else stays as it is.
 */
export function rateLimitAddress(address: string): string {
  if (!address.includes(':') || !/^[0-9a-f:.]+$/i.test(address)) return address;
  let canonical: string;
  try {
    // The URL parser validates the address and gives it one spelling (lowercase, compressed, no dots).
    canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  } catch {
    return address;
  }
  const [head, tail] = canonical.split('::').map((part) => (part === '' ? [] : part.split(':')));
  const groups = tail ? [...head, ...Array<string>(8 - head.length - tail.length).fill('0'), ...tail] : head;
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    return groups
      .slice(6)
      .map((group) => parseInt(group, 16))
      .flatMap((value) => [value >> 8, value & 0xff])
      .join('.');
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}
