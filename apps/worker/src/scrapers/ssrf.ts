// Захист від SSRF у парсері URL (розділ 13.2): лише http/https, без приватних адрес.
import dns from 'node:dns';
import net from 'node:net';
import { UserError } from '../errors';

function isPrivateV4(parts: number[]): boolean {
  const [a, b, c] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local, хмарні метадані
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224 // multicast і зарезервовані
  );
}

function parseV4(ip: string): number[] | null {
  const parts = ip.split('.').map(Number);
  return parts.length === 4 && parts.every((p) => Number.isInteger(p) && p >= 0 && p <= 255)
    ? parts
    : null;
}

/** Розгортає IPv6 у 8 груп по 16 біт. */
function expandV6(ip: string): number[] | null {
  let text = ip;
  const dotted = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted) {
    const v4 = parseV4(dotted[2]!);
    if (!v4) return null;
    text = `${dotted[1]}${((v4[0]! << 8) | v4[1]!).toString(16)}:${((v4[2]! << 8) | v4[3]!).toString(16)}`;
  }
  const [head, tail, ...extra] = text.split('::');
  if (extra.length > 0) return null;
  const left = head ? head.split(':') : [];
  const right = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const missing = 8 - left.length - right.length;
  if (tail === undefined ? left.length !== 8 : missing < 0) return null;
  const groups = [
    ...left,
    ...Array<string>(tail === undefined ? 0 : missing).fill('0'),
    ...right,
  ].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff)
    ? groups
    : null;
}

/** true для приватних, loopback, link-local та інших немаршрутизованих адрес. */
export function isPrivateAddress(ip: string): boolean {
  const address = ip.replace(/^\[|\]$/g, '').split('%')[0]!;
  if (net.isIPv4(address)) {
    const v4 = parseV4(address);
    return !v4 || isPrivateV4(v4);
  }
  if (!net.isIPv6(address)) return true;
  const g = expandV6(address);
  if (!g) return true;

  const embedded = [g[6]! >> 8, g[6]! & 0xff, g[7]! >> 8, g[7]! & 0xff];
  const leadingZeros = g.slice(0, 5).every((x) => x === 0);
  if (leadingZeros && g[5] === 0xffff) return isPrivateV4(embedded); // ::ffff:a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0))
    return isPrivateV4(embedded); // NAT64
  if (leadingZeros && g[5] === 0) return true; // ::, ::1 та IPv4-сумісні
  return (
    (g[0]! & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (g[0]! & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (g[0]! & 0xff00) === 0xff00 // multicast
  );
}

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa'];

/** Синтаксична перевірка URL; кидає UserError для недозволених адрес. */
export function assertHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UserError('Некоректне посилання');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UserError('Підтримуються лише посилання http і https');
  }
  if (url.username || url.password)
    throw new UserError('Посилання з логіном і паролем не підтримуються');

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const blockedName = host === 'localhost' || BLOCKED_SUFFIXES.some((s) => host.endsWith(s));
  if (blockedName || (net.isIP(host) !== 0 && isPrivateAddress(host))) {
    throw new UserError('Це посилання веде у приватну мережу і не може бути імпортоване');
  }
  return url;
}

/** Перевіряє, що ім'я резолвиться лише в публічні адреси. */
export async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) !== 0) {
    if (isPrivateAddress(host)) throw new UserError('Це посилання веде у приватну мережу');
    return;
  }
  let addresses: dns.LookupAddress[];
  try {
    addresses = await dns.promises.lookup(host, { all: true });
  } catch {
    throw new UserError('Не вдалося знайти сайт за цим посиланням');
  }
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new UserError('Це посилання веде у приватну мережу і не може бути імпортоване');
  }
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number,
) => void;

/**
 * dns.lookup для undici: перевірка адреси в момент з'єднання
 * (захист від DNS rebinding між перевіркою і запитом).
 */
export function guardedLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: LookupCallback,
): void {
  dns.lookup(hostname, { ...options, all: true }, (err, result) => {
    if (err) return callback(err, []);
    const addresses = result as dns.LookupAddress[];
    if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
      const blocked: NodeJS.ErrnoException = new Error(`Blocked private address for ${hostname}`);
      blocked.code = 'ESSRF';
      return callback(blocked, []);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
}
