// Password hashing: scrypt (memory-hard) through node:crypto, which both Node and Cloudflare Workers
// (nodejs_compat) provide natively. Passwords are never stored or encrypted, only hashed.
//
// Stored form (PHC-style string, so the algorithm and cost can be raised later):
//     $scrypt$ln=15,r=8,p=3$<salt, base64 no padding>$<32-byte key, base64 no padding>
//     $scrypt$ln=15,r=8,p=3,pep=1$...      <- the password went through HMAC-SHA256(PASSWORD_PEPPER) first
//
// Default cost: N = 2^15, r = 8, p = 3 - one of OWASP's recommended scrypt settings (equivalent to
// their N = 2^17, r = 8, p = 1 baseline). It needs 32 MiB per hash, which fits in a Worker's 128 MB;
// the 2^17 variant would need all 128 MiB. See README "Password hashing" for the reasoning.
//
// needsRehash() tells the caller (sign-in) that a hash was made with other settings, so it is
// re-hashed with the current ones while the plain password is at hand.
import { createHmac, randomBytes, scrypt } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { equalBytes } from './crypto.ts';

export interface ScryptParams {
  /** log2 of the CPU/memory cost N */
  logN: number;
  /** block size */
  r: number;
  /** parallelism */
  p: number;
}

export const DEFAULT_SCRYPT_PARAMS: ScryptParams = { logN: 15, r: 8, p: 3 };

const KEY_LENGTH = 32;
const SALT_LENGTH = 16;

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, stored: string): Promise<boolean>;
  /** True if `stored` was made with other settings (cost or pepper) than the current ones. */
  needsRehash(stored: string): boolean;
  /** Spends the same time as verify() of a real account; used when the email is unknown. */
  verifyDummy(password: string): Promise<void>;
}

interface ParsedHash {
  params: ScryptParams;
  peppered: boolean;
  salt: Buffer;
  key: Buffer;
}

function scryptAsync(password: Buffer, salt: Buffer, params: ScryptParams): Promise<Buffer> {
  const N = 2 ** params.logN;
  // Node refuses when 128 * N * r goes over maxmem (32 MiB by default); allow twice that.
  const maxmem = 256 * N * params.r;
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, { N, r: params.r, p: params.p, maxmem }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

function b64(buf: Buffer): string {
  return buf.toString('base64').replace(/=+$/, '');
}

function parse(stored: string): ParsedHash | null {
  const parts = stored.split('$');
  if (parts.length !== 5 || parts[0] !== '' || parts[1] !== 'scrypt') return null;
  const fields = new Map<string, string>();
  for (const pair of (parts[2] ?? '').split(',')) {
    const [k, v] = pair.split('=');
    if (k && v !== undefined) fields.set(k, v);
  }
  const logN = Number(fields.get('ln'));
  const r = Number(fields.get('r'));
  const p = Number(fields.get('p'));
  const pep = fields.get('pep') ?? '0';
  // Bounds stop a corrupted row from asking for absurd amounts of memory or time.
  if (!Number.isInteger(logN) || logN < 10 || logN > 20) return null;
  if (!Number.isInteger(r) || r < 1 || r > 32) return null;
  if (!Number.isInteger(p) || p < 1 || p > 16) return null;
  if (pep !== '0' && pep !== '1') return null;
  const salt = Buffer.from(parts[3] ?? '', 'base64');
  const key = Buffer.from(parts[4] ?? '', 'base64');
  if (salt.length < 16 || key.length !== KEY_LENGTH) return null;
  return { params: { logN, r, p }, peppered: pep === '1', salt, key };
}

export function createPasswordHasher(options: { params?: ScryptParams; pepper?: string | null } = {}): PasswordHasher {
  const params = options.params ?? DEFAULT_SCRYPT_PARAMS;
  const pepper = options.pepper ? options.pepper : null;

  // NFKC so the same password typed on different devices (composed / decomposed accents) matches.
  function input(password: string, peppered: boolean): Buffer {
    const normalized = password.normalize('NFKC');
    if (!peppered) return Buffer.from(normalized, 'utf8');
    if (!pepper) throw new Error('password hash needs PASSWORD_PEPPER, which is not set');
    return createHmac('sha256', pepper).update(normalized, 'utf8').digest();
  }

  async function hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_LENGTH);
    const peppered = pepper !== null;
    const key = await scryptAsync(input(password, peppered), salt, params);
    const settings = `ln=${params.logN},r=${params.r},p=${params.p}${peppered ? ',pep=1' : ''}`;
    return `$scrypt$${settings}$${b64(salt)}$${b64(key)}`;
  }

  async function verify(password: string, stored: string): Promise<boolean> {
    const parsed = parse(stored);
    if (!parsed) return false;
    if (parsed.peppered && !pepper) {
      // Configuration mistake (the pepper secret was removed). Fail closed; never log the password.
      console.error('[accounts] a password hash uses PASSWORD_PEPPER but it is not set');
      return false;
    }
    const key = await scryptAsync(input(password, parsed.peppered), parsed.salt, parsed.params);
    return equalBytes(key, parsed.key);
  }

  function needsRehash(stored: string): boolean {
    const parsed = parse(stored);
    if (!parsed) return true;
    return (
      parsed.params.logN !== params.logN ||
      parsed.params.r !== params.r ||
      parsed.params.p !== params.p ||
      parsed.peppered !== (pepper !== null)
    );
  }

  // One scrypt run with the current settings, like verify() of an up-to-date hash. No cached dummy
  // hash: making one on first use would make the first unknown email of each isolate slower.
  async function verifyDummy(password: string): Promise<void> {
    const key = await scryptAsync(input(password, pepper !== null), randomBytes(SALT_LENGTH), params);
    equalBytes(key, key);
  }

  return { hash, verify, needsRehash, verifyDummy };
}
