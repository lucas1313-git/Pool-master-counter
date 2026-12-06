// What a per-IP rate limit counts by. An IPv4 address is one subject. An IPv6 address is counted by
// its /64 network: one home connection or one cloud server gets a whole /64 (2^64 addresses), so
// counting single IPv6 addresses would let anyone step around every per-IP limit by changing the
// last 64 bits. IPv4-mapped IPv6 (::ffff:1.2.3.4) counts as the IPv4 address.

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function ipv4Parts(value: string): number[] | null {
  const m = IPV4.exec(value);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

function parseGroups(part: string): number[] | null {
  if (part === '') return [];
  const out: number[] = [];
  for (const g of part.split(':')) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

/** The eight 16-bit groups of an IPv6 address, or null if it isn't one. */
function ipv6Groups(value: string): number[] | null {
  let text = value;
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1);
  const zone = text.indexOf('%'); // fe80::1%en0
  if (zone !== -1) text = text.slice(0, zone);
  if (!text.includes(':') || !/^[0-9a-fA-F:.]+$/.test(text)) return null;

  // A trailing dotted IPv4 part (::ffff:1.2.3.4, 64:ff9b::1.2.3.4) stands for the last two groups.
  const lastColon = text.lastIndexOf(':');
  const last = text.slice(lastColon + 1);
  if (last.includes('.')) {
    const p = ipv4Parts(last);
    if (!p) return null;
    const [a = 0, b = 0, c = 0, d = 0] = p;
    text = `${text.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }

  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = parseGroups(halves[0] ?? '');
  const tail = halves.length === 2 ? parseGroups(halves[1] ?? '') : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const known = head.length + tail.length;
  if (known > 7) return null;
  return [...head, ...new Array<number>(8 - known).fill(0), ...tail];
}

/**
 * The subject a per-IP rate limit counts: "1.2.3.4" for IPv4 (and IPv4-mapped IPv6),
 * "2001:db8:1:2::/64" for IPv6, the value as it is (lower-cased) if it is neither, "unknown" if missing.
 */
export function rateLimitIpSubject(ip: string | null | undefined): string {
  const value = ip?.trim();
  if (!value) return 'unknown';
  const v4 = ipv4Parts(value);
  if (v4) return v4.join('.');
  const groups = ipv6Groups(value);
  if (!groups) return value.toLowerCase();
  const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  if (mapped) {
    const g6 = groups[6] ?? 0;
    const g7 = groups[7] ?? 0;
    return [g6 >> 8, g6 & 255, g7 >> 8, g7 & 255].join('.');
  }
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(':')}::/64`;
}

/**
 * The network a second, wider per-IP limit counts: an IPv6 address's /48 ("2001:db8:1::/48"), or null
 * for IPv4 (and IPv4-mapped IPv6) and anything that isn't an address - those have only the per-IP limit.
 *
 * Why (security review 2026-12-06): a /48 holds 65,536 /64s, and anyone can get one for free from an
 * IPv6 tunnel broker (many servers come with one too). Counting by /64 alone, one attacker could step
 * around every per-IP limit 65,536 times over: spray passwords across every account, keep every
 * account's sign-in total used up, and fill the database with failed attempts. A /48 is normally one
 * site or one customer.
 */
export function rateLimitNetworkSubject(ip: string | null | undefined): string | null {
  const value = ip?.trim();
  if (!value || ipv4Parts(value)) return null;
  const groups = ipv6Groups(value);
  if (!groups) return null;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) return null; // IPv4-mapped
  return `${groups.slice(0, 3).map((g) => g.toString(16)).join(':')}::/48`;
}
