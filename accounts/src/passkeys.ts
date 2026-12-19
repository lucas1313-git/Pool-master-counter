// 🔑 Passkeys (2026-12-08, the owner: "yes to passkey"): sign in with Face ID, Touch ID, the device's PIN or a
// security key - no password, no email typed (discoverable credentials) - and a synced passkey (iCloud Keychain,
// Google Password Manager) works on every device of that keychain: the owner's iPhone, iPad and Mac. The contract and
// its security review: docs/passkeys.md. SQL: src/passkey-store.ts. Schema: migrations/0007_passkeys.sql.
//
// WebAuthn's own checks are @simplewebauthn/server's (MIT, maintained, used widely; on Workers and Node it runs on
// WebCrypto, no node: modules): the challenge, the origin, the rpId hash, the flags (user present AND verified - Face
// ID, Touch ID or a PIN, never a bare tap), the signature (ES256, RS256) and the counter. Around it, this file adds
// what is ours:
//   - challenges single-use and of one kind (passkey-store.ts takeChallenge), five minutes, a registration's only for
//     the user it was given to;
//   - the rpId from APP_ORIGIN (poolmastercounter.com; localhost in development) - never from the request's Host -
//     and the one origin a ceremony may come from: the request's own Origin, which the CSRF check allowed, on that
//     host over https (http only for localhost in development);
//   - no ceremony from inside another site's frame (clientData crossOrigin);
//   - the user handle a sign-in gives back must be the passkey's owner's;
//   - the counter written only while it still moves forward (two sign-ins at once from a cloned key: one passes);
//   - "Add a passkey" asks for the account's password first: a passkey outlives a password change or reset, so a
//     stolen session (or a script injected into one of our pages) must not be able to plant one - and the address
//     gets an email saying a passkey was added;
//   - a passkey sign-in gives exactly what a password sign-in gives: the same session, the same refusal for an address
//     not confirmed yet (after the passkey is checked, as after the password), the same audit trail ('login', detail
//     "passkey").
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import type { Hono } from 'hono';
import type { AppEnv, Ctx, Deps } from './app.ts';
import { isAllowedOrigin, type Config } from './config.ts';
import { isId, isWellFormedToken } from './crypto.ts';
import { passkeyAddedEmail } from './email.ts';
import { ApiError, emailNotVerified, invalidInput, notFound } from './errors.ts';
import { MAX_PASSWORD_LENGTH } from './password-policy.ts';
import {
  deletePasskey,
  findPasskeyByCredentialId,
  insertPasskey,
  listPasskeys,
  PASSKEY_CHALLENGE_TTL_MS,
  PASSKEYS_PER_USER,
  recordPasskeyUse,
  renamePasskey,
  saveChallenge,
  takeChallenge,
  type PasskeyRow,
} from './passkey-store.ts';
import type { RateLimitBucket } from './rate-limit.ts';
import { joinInvitedSpaces } from './spaces.ts';
import { findUserById, publicUser, type AuthEvent, type SessionWithUser, type UserRow } from './store.ts';
import { allowOnly, CONTROL, NAME_INVISIBLE, readPassword, type JsonObject } from './validate.ts';

/** What app.ts lends these routes (its session, rate-limit, audit and sign-in helpers). */
export interface PasskeyRouteHelpers {
  deps(c: Ctx): Deps;
  body(c: Ctx): Promise<JsonObject>;
  requireSession(c: Ctx): Promise<SessionWithUser>;
  limit(c: Ctx, ...checks: Array<[RateLimitBucket, string]>): Promise<void>;
  ipSubject(c: Ctx): string;
  netSubject(c: Ctx): string | null;
  audit(c: Ctx, event: AuthEvent): Promise<void>;
  /** A fresh session for this browser (its old one dropped) and the cookie - what a password sign-in does. */
  startSession(c: Ctx, user: UserRow): Promise<void>;
  /** A sign-in that worked: the per-email-from-this-IP password counter starts again (as after the right password). */
  signedInHere(c: Ctx, user: UserRow): Promise<void>;
  afterAnswer(c: Ctx, what: string, task: () => Promise<void>): void;
}

const RP_NAME = 'Pool Master Counter';
/** COSE algorithms: ES256 (every platform passkey, security keys), RS256 (older Windows Hello). */
const ALGORITHMS = [-7, -257];
// Sizes a real answer stays well under (the body itself is at most 16 KB: app.ts bodyLimit).
const MAX_CREDENTIAL_ID_CHARS = 1366; // 1,023 bytes, the spec's longest credential id, in base64url
const MAX_CLIENT_DATA_CHARS = 4096;
const MAX_ATTESTATION_CHARS = 12_000;
const MAX_AUTH_DATA_CHARS = 4096;
const MAX_SIGNATURE_CHARS = 1024; // an RS256 signature of a 4096-bit key: 683
const MAX_USER_HANDLE_CHARS = 128; // 64 bytes, the spec's longest
export const MAX_PASSKEY_NAME_LENGTH = 60;
const TRANSPORTS = new Set(['ble', 'cable', 'hybrid', 'internal', 'nfc', 'smart-card', 'usb']);
const B64URL = /^[A-Za-z0-9_-]+$/;

// The passkey providers whose name the account page shows when the person gave none - by the AAGUID their passkeys
// carry (the community list at github.com/passkeydeveloper/passkey-authenticator-aaguids, checked 2026-12-08). Brand names: not
// translated. A browser may hide the AAGUID (all zeros): the page then says "Passkey".
const PROVIDERS: Record<string, string> = {
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'Apple Passwords', // (iCloud Keychain's passkeys; the app's name since iOS 18)
  'dd4ec289-e01d-41c9-bb89-70fa845d4bf2': 'iCloud Keychain',
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Google Password Manager',
  'adce0002-35bc-c60a-648b-0b25f1f05503': 'Chrome on Mac',
  '08987058-cadc-4b81-b6e1-30de50dcbe96': 'Windows Hello',
  '9ddd1817-af5a-4672-a2b9-3e3dd95000a9': 'Windows Hello',
  '6028b017-b1d4-4c02-b4b3-afcdafc96bb2': 'Windows Hello',
  'bada5566-a7aa-401f-bd96-45619a55120d': '1Password',
  'd548826e-79b4-db40-a3d8-11116f7e8349': 'Bitwarden',
  '531126d6-e717-415c-9320-3d9aa6981239': 'Dashlane',
  '53414d53-554e-4700-0000-000000000000': 'Samsung Pass',
  '50726f74-6f6e-5061-7373-50726f746f6e': 'Proton Pass',
};

export function providerName(aaguid: string | null): string | null {
  return (aaguid && PROVIDERS[aaguid.toLowerCase()]) || null;
}

// ---- the relying party -------------------------------------------------------------------------

/** The rpId this deployment's passkeys belong to: APP_ORIGIN's host (from the configuration, never a request). */
export function configuredRpId(config: Config): string | null {
  try {
    return new URL(config.appOrigin).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

export interface RelyingParty {
  rpId: string;
  /** The one origin this request's ceremony may come from. */
  origin: string;
}

/**
 * The rpId, and the origin a ceremony must come from: this request's Origin (the CSRF check allowed it already) when
 * it is the rpId's host or under it, over https - http only for localhost in development (browsers allow WebAuthn
 * there; 127.0.0.1 can't be an rpId). Otherwise null: passkeys can't work from that address.
 */
export function relyingParty(config: Config, origin: string | undefined | null): RelyingParty | null {
  const rpId = configuredRpId(config);
  if (!rpId || !origin || !isAllowedOrigin(config, origin)) return null;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host !== rpId && !host.endsWith(`.${rpId}`)) return null;
  const secure = url.protocol === 'https:' || (config.dev && url.protocol === 'http:' && host === 'localhost');
  if (!secure || url.origin !== origin) return null;
  return { rpId, origin };
}

/** The WebAuthn user handle of a user: their (random, not personal) id's bytes - the same for all their passkeys. */
export function userHandleOf(userId: string): string {
  return Buffer.from(userId, 'utf8').toString('base64url');
}

// ---- answers and refusals ----------------------------------------------------------------------

/** What the API says about a passkey (the account page's list). */
export function passkeyJson(row: PasskeyRow) {
  return {
    id: row.id,
    name: row.name,
    provider: providerName(row.aaguid),
    synced: row.backed_up === 1,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    // (for the browser's "these are the passkeys this account still has": PublicKeyCredential.signalAllAcceptedCredentials)
    credentialId: row.credential_id,
  };
}

const passkeyUnavailable = () =>
  new ApiError(400, 'passkey_unavailable', "Passkeys don't work on this address of the site. Open it at its usual address.");
/** Sign-in: the same answer for a bad signature, a used or unknown challenge, a counter gone back, a disabled account. */
const signInFailed = () => new ApiError(401, 'passkey_failed', "That passkey didn't work. Try again, or sign in with your password.");
const addFailed = () => new ApiError(400, 'passkey_failed', "The passkey couldn't be added. Please try again.");
const tooSlow = () => new ApiError(400, 'passkey_expired', 'That took too long. Please try again.');
const unknownPasskey = () =>
  new ApiError(401, 'passkey_unknown', "This passkey isn't on an account any more. Sign in with your password - and remove the passkey from your device.");
const badCredential = () => invalidInput('credential', "That isn't a passkey answer from the browser. Please try again.");

// ---- reading what the browser sent -------------------------------------------------------------

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function b64Field(o: Record<string, unknown>, key: string, max: number): string {
  const v = o[key];
  if (typeof v !== 'string' || v.length === 0 || v.length > max || !B64URL.test(v)) throw badCredential();
  return v;
}

/** The parts every answer has: the id (twice, the same), the type, the response object. */
function credentialBase(body: JsonObject): { id: string; response: Record<string, unknown>; attachment: 'platform' | 'cross-platform' | undefined } {
  const raw = body.credential;
  if (!isObject(raw)) throw badCredential();
  const id = b64Field(raw, 'id', MAX_CREDENTIAL_ID_CHARS);
  if (b64Field(raw, 'rawId', MAX_CREDENTIAL_ID_CHARS) !== id || raw.type !== 'public-key' || !isObject(raw.response)) throw badCredential();
  const a = raw.authenticatorAttachment;
  return { id, response: raw.response, attachment: a === 'platform' || a === 'cross-platform' ? a : undefined };
}

/**
 * navigator.credentials.create()'s answer, as a fresh object of the fields the check needs (anything else the browser
 * adds is left out - new browsers add fields; the body's own top level is strict).
 */
function readRegistration(body: JsonObject): RegistrationResponseJSON {
  const { id, response: r, attachment } = credentialBase(body);
  const clientDataJSON = b64Field(r, 'clientDataJSON', MAX_CLIENT_DATA_CHARS);
  const attestationObject = b64Field(r, 'attestationObject', MAX_ATTESTATION_CHARS);
  let transports: string[] | undefined;
  if (r.transports !== undefined && r.transports !== null) {
    if (!Array.isArray(r.transports) || r.transports.length > 16) throw badCredential();
    transports = [...new Set(r.transports.filter((t): t is string => typeof t === 'string' && TRANSPORTS.has(t)))];
  }
  return {
    id,
    rawId: id,
    type: 'public-key',
    response: { clientDataJSON, attestationObject, ...(transports ? { transports } : {}) },
    clientExtensionResults: {},
    ...(attachment ? { authenticatorAttachment: attachment } : {}),
  };
}

/** navigator.credentials.get()'s answer, the same way. */
function readAssertion(body: JsonObject): AuthenticationResponseJSON {
  const { id, response: r, attachment } = credentialBase(body);
  const clientDataJSON = b64Field(r, 'clientDataJSON', MAX_CLIENT_DATA_CHARS);
  const authenticatorData = b64Field(r, 'authenticatorData', MAX_AUTH_DATA_CHARS);
  const signature = b64Field(r, 'signature', MAX_SIGNATURE_CHARS);
  const userHandle = r.userHandle === undefined || r.userHandle === null || r.userHandle === '' ? undefined : b64Field(r, 'userHandle', MAX_USER_HANDLE_CHARS);
  return {
    id,
    rawId: id,
    type: 'public-key',
    response: { clientDataJSON, authenticatorData, signature, ...(userHandle ? { userHandle } : {}) },
    clientExtensionResults: {},
    ...(attachment ? { authenticatorAttachment: attachment } : {}),
  };
}

interface ClientData {
  type: string;
  challenge: string;
  crossOrigin: boolean;
}

/** The parts of clientDataJSON looked at before the library: which challenge to take, and no foreign frame. */
function readClientData(b64: string): ClientData | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
    if (!isObject(parsed) || typeof parsed.type !== 'string' || typeof parsed.challenge !== 'string') return null;
    return { type: parsed.type, challenge: parsed.challenge, crossOrigin: parsed.crossOrigin === true };
  } catch {
    return null;
  }
}

/** The signature counter in authenticator data (bytes 33-36, after the rpId hash and the flags), or null. */
function counterOf(authenticatorData: string): number | null {
  const bytes = Buffer.from(authenticatorData, 'base64url');
  return bytes.length >= 37 ? bytes.readUInt32BE(33) : null;
}

/** A passkey's name as typed (the account page's rename): trimmed, at most 60 characters, no control or invisible ones; "" is none. */
export function readPasskeyName(body: JsonObject, field = 'name'): string | null {
  const raw = body[field];
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw invalidInput(field, 'The name must be text.');
  if (raw.length > MAX_PASSKEY_NAME_LENGTH * 8) throw invalidInput(field, `Use at most ${MAX_PASSKEY_NAME_LENGTH} characters for the name.`);
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (name === '') return null;
  if ([...name].length > MAX_PASSKEY_NAME_LENGTH) throw invalidInput(field, `Use at most ${MAX_PASSKEY_NAME_LENGTH} characters for the name.`);
  if (CONTROL.test(name) || NAME_INVISIBLE.test(name)) throw invalidInput(field, 'The name contains characters that are not allowed.');
  return name;
}

function newChallenge(): Uint8Array<ArrayBuffer> {
  return new Uint8Array(randomBytes(32));
}

// ---- the routes ------------------------------------------------------------------------------

export function registerPasskeyRoutes(app: Hono<AppEnv, any, any>, h: PasskeyRouteHelpers): void {
  /** The per-/48 check that goes before a per-IP one (none for IPv4). */
  const netCheck = (c: Ctx, bucket: RateLimitBucket): Array<[RateLimitBucket, string]> => {
    const net = h.netSubject(c);
    return net ? [[bucket, net]] : [];
  };

  async function input(c: Ctx, allowed: readonly string[]): Promise<JsonObject> {
    const body = await h.body(c);
    allowOnly(body, allowed);
    return body;
  }

  function rp(c: Ctx): RelyingParty {
    const found = relyingParty(h.deps(c).config, c.req.header('origin'));
    if (!found) throw passkeyUnavailable();
    return found;
  }

  // Every state-changing request here is JSON, said so in its Content-Type (as the spaces' are - spaces.ts): a form
  // or a "simple" cross-site request can't produce it. (The Origin check every POST has comes first, in app.ts.)
  app.use('/passkeys/*', async (c, next) => {
    const method = c.req.method;
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      if (!/^application\/json\s*(;|$)/i.test(c.req.header('content-type') ?? '')) {
        throw new ApiError(415, 'unsupported_media_type', 'Send the request as JSON (Content-Type: application/json).');
      }
    }
    await next();
  });

  // ---- signed in: the account page's 🔑 Passkeys card ----

  // GET /passkeys - my passkeys (oldest first), the cap, and what the browser's "these are still mine" signal needs.
  app.get('/passkeys', async (c) => {
    const session = await h.requireSession(c);
    const d = h.deps(c);
    const rows = await listPasskeys(d.db, session.user.id);
    return c.json({
      passkeys: rows.map(passkeyJson),
      max: PASSKEYS_PER_USER,
      rpId: configuredRpId(d.config),
      userHandle: userHandleOf(session.user.id),
    });
  });

  // POST /passkeys/register/options { currentPassword } - "Add a passkey": the account's password first (a passkey
  // outlives a password change, so a stolen session alone mustn't plant one), then the options for
  // navigator.credentials.create(): a discoverable credential (no email typed at sign-in), user verification required,
  // ES256 / RS256, no attestation, this user's passkeys excluded (the same device twice says so).
  app.post('/passkeys/register/options', async (c) => {
    const d = h.deps(c);
    const session = await h.requireSession(c);
    const user = session.user;
    const body = await input(c, ['currentPassword']);
    const password = readPassword(body, 'currentPassword');
    await h.limit(c, ['passkeyRegisterUser', user.id]);
    const relying = rp(c);

    const ok = [...password].length <= MAX_PASSWORD_LENGTH && (await d.hasher.verify(password, user.password_hash));
    if (!ok) {
      await h.audit(c, { type: 'passkey_add_failed', userId: user.id, accountId: user.account_id, detail: 'wrong_password' });
      throw new ApiError(401, 'invalid_credentials', 'Your current password is not right.', { field: 'currentPassword' });
    }
    const existing = await listPasskeys(d.db, user.id);
    if (existing.length >= PASSKEYS_PER_USER) {
      throw new ApiError(409, 'limit_reached', `You have ${PASSKEYS_PER_USER} passkeys already. Remove one first.`);
    }
    const challenge = newChallenge();
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: relying.rpId,
      userName: user.email,
      userID: new Uint8Array(Buffer.from(user.id, 'utf8')),
      userDisplayName: user.name ?? user.email,
      challenge,
      timeout: PASSKEY_CHALLENGE_TTL_MS,
      attestationType: 'none',
      excludeCredentials: existing.map((p) => ({ id: p.credential_id, ...(p.transports ? { transports: JSON.parse(p.transports) as string[] } : {}) })),
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      supportedAlgorithmIDs: ALGORITHMS,
    });
    await saveChallenge(d.db, 'register', options.challenge, user.id, d.now());
    return c.json({ options });
  });

  // POST /passkeys/register/verify { credential, name? } - the browser's answer: checked, then stored (at most 10).
  app.post('/passkeys/register/verify', async (c) => {
    const d = h.deps(c);
    const session = await h.requireSession(c);
    const user = session.user;
    const body = await input(c, ['credential', 'name']);
    await h.limit(c, ['passkeyRegisterUser', user.id]);
    const relying = rp(c);
    const credential = readRegistration(body);
    const name = readPasskeyName(body);
    const fail = async (detail: string): Promise<never> => {
      await h.audit(c, { type: 'passkey_add_failed', userId: user.id, accountId: user.account_id, detail });
      throw addFailed();
    };

    const client = readClientData(credential.response.clientDataJSON);
    if (!client || client.type !== 'webauthn.create' || client.crossOrigin || !isWellFormedToken(client.challenge)) return fail('client_data');
    const taken = await takeChallenge(d.db, 'register', client.challenge);
    if (!taken || taken.userId !== user.id) return fail('challenge');
    if (taken.expiresAt <= d.now()) {
      await h.audit(c, { type: 'passkey_add_failed', userId: user.id, accountId: user.account_id, detail: 'expired' });
      throw tooSlow();
    }

    let info;
    try {
      const result = await verifyRegistrationResponse({
        response: credential,
        expectedChallenge: client.challenge,
        expectedOrigin: relying.origin,
        expectedRPID: relying.rpId,
        requireUserPresence: true,
        requireUserVerification: true,
        supportedAlgorithmIDs: ALGORITHMS,
      });
      if (!result.verified) return fail('not_verified');
      info = result.registrationInfo;
    } catch {
      // (the library's message names values from the request: not logged)
      return fail('invalid');
    }
    // (the id the browser gave must be the one inside the signed-for authenticator data)
    if (info.credential.id !== credential.id || info.credential.id.length > MAX_CREDENTIAL_ID_CHARS) return fail('credential_id');

    const stored = await insertPasskey(d.db, {
      userId: user.id,
      credentialId: info.credential.id,
      publicKey: Buffer.from(info.credential.publicKey).toString('base64url'),
      signCount: info.credential.counter,
      transports: credential.response.transports ?? null,
      name,
      aaguid: info.aaguid,
      backedUp: info.credentialBackedUp,
      now: d.now(),
    });
    if (stored === 'limit') throw new ApiError(409, 'limit_reached', `You have ${PASSKEYS_PER_USER} passkeys already. Remove one first.`);
    if (stored === 'duplicate') throw new ApiError(409, 'conflict', 'This passkey is saved already.');
    await h.audit(c, { type: 'passkey_added', userId: user.id, accountId: user.account_id, detail: info.credentialBackedUp ? 'synced' : 'device' });
    const link = `${d.config.appOrigin}/account#passkeys`; // (the account page, scrolled to its 🔑 Passkeys card)
    h.afterAnswer(c, 'passkey notice', () => d.email.send(passkeyAddedEmail(user.email, link)));
    return c.json({ passkey: passkeyJson(stored) }, 201);
  });

  // POST /passkeys/:passkeyId/rename { name } - "" or null: no name (the page shows the provider's, or "Passkey").
  app.post('/passkeys/:passkeyId/rename', async (c) => {
    const d = h.deps(c);
    const session = await h.requireSession(c);
    const body = await input(c, ['name']);
    if (body.name === undefined) throw invalidInput('name', 'Enter a name for the passkey.');
    const name = readPasskeyName(body);
    await h.limit(c, ['passkeyManageUser', session.user.id]);
    const id = c.req.param('passkeyId');
    const row = isId(id) ? await renamePasskey(d.db, session.user.id, id, name) : null;
    if (!row) throw notFound('passkey');
    await h.audit(c, { type: 'passkey_renamed', userId: session.user.id, accountId: session.user.account_id });
    return c.json({ passkey: passkeyJson(row) });
  });

  // POST /passkeys/:passkeyId/delete {} - removes it here (the device keeps its copy until removed there: the page
  // asks the browser to forget it too, where the browser can).
  app.post('/passkeys/:passkeyId/delete', async (c) => {
    const d = h.deps(c);
    const session = await h.requireSession(c);
    await input(c, []);
    await h.limit(c, ['passkeyManageUser', session.user.id]);
    const id = c.req.param('passkeyId');
    if (!isId(id) || !(await deletePasskey(d.db, session.user.id, id))) throw notFound('passkey');
    await h.audit(c, { type: 'passkey_removed', userId: session.user.id, accountId: session.user.account_id });
    return c.body(null, 204);
  });

  // ---- anyone: 🔑 Sign in with a passkey ----

  // POST /passkeys/login/options {} - a challenge for navigator.credentials.get(): any passkey of this site (empty
  // allowCredentials - nobody is known yet, so nothing here can say whether an address has an account), user
  // verification required.
  app.post('/passkeys/login/options', async (c) => {
    const d = h.deps(c);
    await input(c, []);
    await h.limit(c, ...netCheck(c, 'passkeyChallengeNet'), ['passkeyChallengeIp', h.ipSubject(c)]);
    const relying = rp(c);
    const options = await generateAuthenticationOptions({
      rpID: relying.rpId,
      challenge: newChallenge(),
      allowCredentials: [],
      userVerification: 'required',
      timeout: PASSKEY_CHALLENGE_TTL_MS,
    });
    await saveChallenge(d.db, 'login', options.challenge, null, d.now());
    return c.json({ options });
  });

  // POST /passkeys/login/verify { credential } - the browser's answer: checked, then a session exactly as POST /login
  // gives one (only for a confirmed address: 403 email_not_verified otherwise, said after the passkey is checked).
  app.post('/passkeys/login/verify', async (c) => {
    const d = h.deps(c);
    const body = await input(c, ['credential']);
    await h.limit(c, ...netCheck(c, 'passkeyLoginNet'), ['passkeyLoginIp', h.ipSubject(c)]);
    const relying = rp(c);
    const credential = readAssertion(body);
    const refuse = async (detail: string, user: UserRow | null, error: ApiError = signInFailed()): Promise<never> => {
      await h.audit(c, { type: 'login_failed', userId: user?.id ?? null, accountId: user?.account_id ?? null, detail });
      throw error;
    };

    const client = readClientData(credential.response.clientDataJSON);
    if (!client || client.type !== 'webauthn.get' || client.crossOrigin || !isWellFormedToken(client.challenge)) return refuse('passkey_client_data', null);
    // (used up whatever happens next: one try per challenge)
    const taken = await takeChallenge(d.db, 'login', client.challenge);
    if (!taken) return refuse('passkey_challenge', null);
    if (taken.expiresAt <= d.now()) return refuse('passkey_expired', null, tooSlow());

    const passkey = await findPasskeyByCredentialId(d.db, credential.id);
    if (!passkey) return refuse('passkey_unknown', null, unknownPasskey());
    const user = await findUserById(d.db, passkey.user_id);
    if (!user) return refuse('passkey_unknown', null, unknownPasskey());
    // (a discoverable credential gives back the user handle it was made with: it must be this passkey's owner's)
    if (credential.response.userHandle !== undefined && credential.response.userHandle !== userHandleOf(user.id)) {
      return refuse('passkey_user_handle', user);
    }
    // (said apart in the audit trail: a counter that doesn't move forward is a cloned authenticator)
    const counter = counterOf(credential.response.authenticatorData);
    if (counter === null) return refuse('passkey_invalid', user);
    if ((counter > 0 || passkey.sign_count > 0) && counter <= passkey.sign_count) return refuse('passkey_counter', user);

    let verified = false;
    let backedUp = passkey.backed_up === 1;
    try {
      const result = await verifyAuthenticationResponse({
        response: credential,
        expectedChallenge: client.challenge,
        expectedOrigin: relying.origin,
        expectedRPID: relying.rpId,
        credential: {
          id: passkey.credential_id,
          publicKey: new Uint8Array(Buffer.from(passkey.public_key, 'base64url')),
          counter: passkey.sign_count,
          ...(passkey.transports ? { transports: JSON.parse(passkey.transports) as string[] } : {}),
        },
        requireUserVerification: true,
      });
      verified = result.verified && result.authenticationInfo.newCounter === counter;
      backedUp = result.authenticationInfo.credentialBackedUp;
    } catch {
      verified = false; // (the library's message names values from the request: not logged)
    }
    if (!verified) return refuse('passkey_invalid', user);
    if (user.disabled_at !== null) return refuse('passkey_disabled', user);
    if (!(await recordPasskeyUse(d.db, passkey.id, counter, backedUp, d.now()))) return refuse('passkey_counter', user);

    // Said only now, after the passkey is checked (as /login says it after the password): no session.
    if (user.email_verified_at === null) return refuse('passkey_email_not_verified', user, emailNotVerified());
    await h.signedInHere(c, user);
    await h.startSession(c, user);
    await h.audit(c, { type: 'login', userId: user.id, accountId: user.account_id, detail: 'passkey' });
    // Email invitations to this (confirmed) address become memberships now, as at a password sign-in.
    await joinInvitedSpaces(d, user);
    return c.json({ user: publicUser(user) });
  });
}
