// A software authenticator for the passkey tests (2026-12-08): a key made with node:crypto (EC P-256 for ES256, or
// RSA-2048 for RS256), and the browser's answers built by hand - attestation format "none" for a registration, a
// signed assertion for a sign-in - so every field the server checks can be bent one at a time (origin, rpId,
// challenge, type, flags, counter, signature, user handle, crossOrigin).
import { Buffer } from 'node:buffer';
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import type { Client, Reply } from './helpers.ts';

// ---- a tiny CBOR encoder (what attestation objects and COSE keys need: ints, bytes, text, maps) ----

type Cbor = number | string | Uint8Array | Map<Cbor, Cbor> | Cbor[];

function head(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 0x100) return Buffer.from([(major << 5) | 24, n]);
  if (n < 0x10000) {
    const b = Buffer.alloc(3);
    b[0] = (major << 5) | 25;
    b.writeUInt16BE(n, 1);
    return b;
  }
  const b = Buffer.alloc(5);
  b[0] = (major << 5) | 26;
  b.writeUInt32BE(n, 1);
  return b;
}

export function cbor(value: Cbor): Buffer {
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');
    return Buffer.concat([head(3, bytes.length), bytes]);
  }
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), Buffer.from(value)]);
  if (Array.isArray(value)) return Buffer.concat([head(4, value.length), ...value.map(cbor)]);
  const parts: Buffer[] = [head(5, value.size)];
  for (const [k, v] of value) parts.push(cbor(k), cbor(v));
  return Buffer.concat(parts);
}

const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest();
const b64 = (data: Uint8Array) => Buffer.from(data).toString('base64url');

export const FLAG_UP = 0x01;
export const FLAG_UV = 0x04;
export const FLAG_BE = 0x08;
export const FLAG_BS = 0x10;
const FLAG_AT = 0x40;

export interface Bend {
  /** clientDataJSON's origin (default: the origin the options came for, PROD_ORIGIN in the tests). */
  origin?: string;
  /** The rpId whose hash goes into the authenticator data (default: the options' rpId). */
  rpId?: string;
  /** clientDataJSON's challenge (default: the options' challenge). */
  challenge?: string;
  /** clientDataJSON's type (default webauthn.create / webauthn.get). */
  type?: string;
  crossOrigin?: boolean;
  /** The flags byte without AT (default UP | UV, plus BE | BS for a synced passkey). */
  flags?: number;
  /** The signature counter to say (default: the authenticator's next one). */
  counter?: number;
  /** The user handle given back at sign-in (default: the one it was registered with; null: none). */
  userHandle?: string | null;
  /** Sign something else than what the server will check. */
  badSignature?: boolean;
  /** Answer with another credential id than the authenticator's own. */
  credentialId?: string;
}

/** One passkey on one software "device". */
export class SoftAuthenticator {
  readonly alg: 'ES256' | 'RS256';
  readonly synced: boolean;
  readonly aaguid: Buffer;
  readonly credentialId: Buffer = randomBytes(16);
  private readonly privateKey: KeyObject;
  private readonly coseKey: Buffer;
  /** The counter the next answer says (a synced passkey's stays 0, as iCloud Keychain's and Google's do). */
  counter: number;
  userHandle: string | null = null;

  constructor(options: { alg?: 'ES256' | 'RS256'; synced?: boolean; aaguid?: string; counter?: number } = {}) {
    this.alg = options.alg ?? 'ES256';
    this.synced = options.synced ?? false;
    this.aaguid = Buffer.from((options.aaguid ?? '00000000-0000-0000-0000-000000000000').replace(/-/g, ''), 'hex');
    this.counter = options.counter ?? (this.synced ? 0 : 1);
    if (this.alg === 'ES256') {
      const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
      const jwk = publicKey.export({ format: 'jwk' });
      this.privateKey = privateKey;
      this.coseKey = cbor(
        new Map<Cbor, Cbor>([
          [1, 2], // kty: EC2
          [3, -7], // alg: ES256
          [-1, 1], // crv: P-256
          [-2, Buffer.from(jwk.x ?? '', 'base64url')],
          [-3, Buffer.from(jwk.y ?? '', 'base64url')],
        ]),
      );
    } else {
      const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      const jwk = publicKey.export({ format: 'jwk' });
      this.privateKey = privateKey;
      this.coseKey = cbor(
        new Map<Cbor, Cbor>([
          [1, 3], // kty: RSA
          [3, -257], // alg: RS256
          [-1, Buffer.from(jwk.n ?? '', 'base64url')],
          [-2, Buffer.from(jwk.e ?? '', 'base64url')],
        ]),
      );
    }
  }

  get id(): string {
    return b64(this.credentialId);
  }

  private flags(bend: Bend): number {
    return bend.flags ?? FLAG_UP | FLAG_UV | (this.synced ? FLAG_BE | FLAG_BS : 0);
  }

  private clientData(type: string, options: any, bend: Bend, origin: string): string {
    return b64(
      Buffer.from(
        JSON.stringify({
          type: bend.type ?? type,
          challenge: bend.challenge ?? options.challenge,
          origin: bend.origin ?? origin,
          crossOrigin: bend.crossOrigin ?? false,
        }),
      ),
    );
  }

  private nextCounter(bend: Bend): number {
    if (bend.counter !== undefined) return bend.counter;
    const n = this.counter;
    if (!this.synced) this.counter += 1;
    return n;
  }

  /** navigator.credentials.create()'s answer (as toJSON() gives it) to the options of POST /passkeys/register/options. */
  register(options: any, origin: string, bend: Bend = {}): any {
    const rpId = bend.rpId ?? options.rp.id;
    this.userHandle = options.user.id;
    const counter = bend.counter ?? 0; // (a new credential's counter starts at 0)
    const idLength = Buffer.alloc(2);
    idLength.writeUInt16BE(this.credentialId.length);
    const signCount = Buffer.alloc(4);
    signCount.writeUInt32BE(counter);
    const authData = Buffer.concat([
      sha256(rpId),
      Buffer.from([this.flags(bend) | FLAG_AT]),
      signCount,
      this.aaguid,
      idLength,
      this.credentialId,
      this.coseKey,
    ]);
    const attestationObject = cbor(new Map<Cbor, Cbor>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
    const id = bend.credentialId ?? this.id;
    return {
      id,
      rawId: id,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      clientExtensionResults: {},
      response: {
        clientDataJSON: this.clientData('webauthn.create', options, bend, origin),
        attestationObject: b64(attestationObject),
        transports: ['internal', 'hybrid'],
      },
    };
  }

  /** navigator.credentials.get()'s answer to the options of POST /passkeys/login/options. */
  assert(options: any, origin: string, bend: Bend = {}): any {
    const rpId = bend.rpId ?? options.rpId;
    const signCount = Buffer.alloc(4);
    signCount.writeUInt32BE(this.nextCounter(bend));
    const authData = Buffer.concat([sha256(rpId), Buffer.from([this.flags(bend)]), signCount]);
    const clientDataJSON = this.clientData('webauthn.get', options, bend, origin);
    const signed = Buffer.concat([authData, sha256(Buffer.from(clientDataJSON, 'base64url'))]);
    // (ES256: DER-encoded ECDSA, as authenticators send it; RS256: PKCS#1 v1.5)
    const signature = sign('sha256', bend.badSignature ? Buffer.concat([signed, Buffer.from('x')]) : signed, this.privateKey);
    const userHandle = bend.userHandle === undefined ? this.userHandle : bend.userHandle;
    const id = bend.credentialId ?? this.id;
    return {
      id,
      rawId: id,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      clientExtensionResults: {},
      response: {
        clientDataJSON,
        authenticatorData: b64(authData),
        signature: b64(signature),
        ...(userHandle ? { userHandle } : {}),
      },
    };
  }
}

/** "Add a passkey" from the account page: the options (with the password), the device's answer, the check. */
export async function addPasskey(
  client: Client,
  device: SoftAuthenticator,
  password: string,
  bend: Bend = {},
  extra: { name?: string } = {},
): Promise<{ options: Reply; verify: Reply }> {
  const options = await client.post('/passkeys/register/options', { currentPassword: password });
  if (options.status !== 200) return { options, verify: options };
  const credential = device.register(options.json.options, client.origin ?? '', bend);
  const verify = await client.post('/passkeys/register/verify', { credential, ...(extra.name !== undefined ? { name: extra.name } : {}) });
  return { options, verify };
}

/** 🔑 Sign in with a passkey: a challenge, the device's answer, the check. */
export async function passkeySignIn(client: Client, device: SoftAuthenticator, bend: Bend = {}): Promise<Reply> {
  const options = await client.post('/passkeys/login/options', {});
  if (options.status !== 200) return options;
  return client.post('/passkeys/login/verify', { credential: device.assert(options.json.options, client.origin ?? '', bend) });
}
