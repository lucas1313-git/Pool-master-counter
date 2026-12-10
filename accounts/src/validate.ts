// Input validation for request bodies. Everything that comes in is checked here before use.
import { invalidInput } from './errors.ts';
import { mixedScriptsError, mixedScriptWord } from './name-lookalikes.ts';

export type JsonObject = Record<string, unknown>;

// Control characters (C0, DEL, C1), plus line/paragraph separators and bidi overrides.
export const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]+$/;
// Invisible characters an address never has (soft hyphen, zero-width space/joiners, LRM/RLM, word
// joiner, BOM): they would make a second account that looks exactly like someone else's address.
const INVISIBLE = /[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/;

export const MAX_NAME_LENGTH = 100;

/** Parses the body as a JSON object. An empty body counts as {}. */
export function parseJsonObject(text: string): JsonObject {
  if (text.trim() === '') return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw invalidInput('body', 'The request body must be JSON.');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidInput('body', 'The request body must be a JSON object.');
  }
  return value as JsonObject;
}

/**
 * Why a JSON text's shape is too much to parse, or null - checked BEFORE JSON.parse, in one pass that
 * skips over strings. `maxDepth`: objects/arrays nested deeper than this; `maxContainers`: more objects
 * and arrays than this in all. (Security review 2026-12-06: an 8 MiB write body of tiny objects - "{},"
 * repeated - takes ~170 MB once parsed, more than a Worker isolate's 128 MB; and a value nested deeper
 * than SQLite's JSON limit of 1000 failed the database's json_valid check and came back as 503 busy.)
 * Malformed text is left to JSON.parse to refuse.
 */
export function jsonShapeProblem(text: string, maxDepth: number, maxContainers: number): 'too_deep' | 'too_many' | null {
  let depth = 0;
  let containers = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (inString) {
      if (ch === 0x5c) i++; // backslash: skip the escaped character
      else if (ch === 0x22) inString = false;
    } else if (ch === 0x22) {
      inString = true;
    } else if (ch === 0x7b || ch === 0x5b) {
      // { [
      if (++depth > maxDepth) return 'too_deep';
      if (++containers > maxContainers) return 'too_many';
    } else if (ch === 0x7d || ch === 0x5d) {
      depth--;
    }
  }
  return null;
}

/** A plausible email address, trimmed and lower-cased. */
export function readEmail(body: JsonObject, field = 'email'): string {
  const raw = body[field];
  if (typeof raw !== 'string' || raw.trim() === '') throw invalidInput(field, 'Enter your email address.');
  const email = raw.trim().toLowerCase();
  const local = email.split('@')[0] ?? '';
  if (email.length > 254 || local.length > 64 || CONTROL.test(email) || INVISIBLE.test(email) || !EMAIL.test(email)) {
    throw invalidInput(field, 'Enter a valid email address.');
  }
  return email;
}

// A phone number as people type it: an optional "+" first, then digits with spaces, dashes, dots or brackets
// between them (2026-12-07, the owner: "I need the email and the phone number of the person registering").
const PHONE_TYPED = /^\+?[0-9 ().-]+$/;
export const MIN_PHONE_DIGITS = 7;
export const MAX_PHONE_DIGITS = 15; // (E.164's longest)

/**
 * A phone number as a phone gives it, made plain (2026-12-08, the owner: "when I try to post all my phone numbers missed
 * a number" - a number copied from a phone's contacts carries characters nobody sees): the invisible direction and
 * format marks iOS Contacts puts around it (U+200E/F, U+202A-202E, U+2066-2069...) gone; any kind of space (no-break,
 * narrow, thin...) a plain space; any kind of dash (‐ ‑ ‒ – — −, the full-width one) a "-"; full-width digits plain
 * (NFKC); an extension at the end ("x12", "ext. 12", "#12") dropped - a text or a call goes to the number itself.
 */
export function cleanPhone(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '')
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
    .replace(/\s*(?:ext\.?|x|#)\s*\d{1,6}\s*$/i, '')
    .trim();
}

/**
 * A phone number, normalised to what is stored: "+" if it was typed first, then its digits only
 * ("+1 (555) 123-4567" → "+15551234567"). 7-15 digits, made plain first (cleanPhone); letters and anything else refused.
 */
export function readPhone(body: JsonObject, field = 'phone'): string {
  const raw = body[field];
  if (typeof raw !== 'string' || raw.trim() === '') throw invalidInput(field, 'Enter your phone number.');
  const typed = cleanPhone(raw);
  const bad = () => invalidInput(field, `Enter a phone number with ${MIN_PHONE_DIGITS} to ${MAX_PHONE_DIGITS} digits (a + first if you like; spaces, dashes, dots and brackets are fine).`);
  if (typed.length > 40 || !PHONE_TYPED.test(typed)) throw bad();
  const digits = typed.replace(/[^0-9]/g, '');
  if (digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS) throw bad();
  return (typed.startsWith('+') ? '+' : '') + digits;
}

/** A password as typed: must be a non-empty string (the strength rules are in password-policy.ts). */
export function readPassword(body: JsonObject, field: string): string {
  const raw = body[field];
  if (typeof raw !== 'string' || raw === '') throw invalidInput(field, 'Enter a password.');
  if (raw.length > 4096) throw invalidInput(field, 'That password is far too long.');
  return raw;
}

/** Optional display name: trimmed, at most 100 characters, no control characters. Empty means none. */
export function readOptionalName(body: JsonObject, field = 'name'): string | null {
  const raw = body[field];
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw invalidInput(field, 'The name must be text.');
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (name === '') return null;
  if ([...name].length > MAX_NAME_LENGTH) throw invalidInput(field, `Use at most ${MAX_NAME_LENGTH} characters for the name.`);
  if (CONTROL.test(name)) throw invalidInput(field, 'The name contains characters that are not allowed.');
  return name;
}

/** An optional string (e.g. turnstileToken); null when absent. */
export function readOptionalString(body: JsonObject, field: string, maxLength: number): string | null {
  const raw = body[field];
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string' || raw.length > maxLength) throw invalidInput(field, `${field} is not valid.`);
  return raw;
}

/** A link token as sent by the page: any string; well-formedness is checked by the caller. */
export function readTokenField(body: JsonObject, field = 'token'): unknown {
  return body[field];
}

// ---- spaces (shared sessions) ----------------------------------------------------------------

export const MAX_SPACE_NAME_LENGTH = 80;
export const MAX_PLAYER_NAME_LENGTH = 80;
/** Document keys: what the app's localStorage keys look like. Anything else is encoded by the client. */
export const DOC_KEY = /^[A-Za-z0-9._:-]{1,200}$/;
/**
 * Keys that look like they hold a credential (API keys, tokens, client secrets, passwords). A space is
 * read by every player in it, so these are refused: the app keeps them on the device.
 */
const SECRET_KEY = /api[-_.]?key|secret|token|password|passwd|credential/i;
/** "__proto__" anywhere, or a key that is exactly "constructor" / "prototype" (any case). */
const PROTOTYPE_KEY = /__proto__|^(constructor|prototype)$/i;
// Characters a typed name never needs: the invisible ones of INVISIBLE, except the zero-width
// (non-)joiners U+200C / U+200D, which emoji sequences and some scripts use.
export const NAME_INVISIBLE = /[­​‎‏⁠-⁤﻿]/;

/** Refuses any field outside `allowed` (no mass assignment: a role, owner or id field is an error, not ignored). */
export function allowOnly(body: JsonObject, allowed: readonly string[]): void {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) throw invalidInput(key.slice(0, 40), `Unexpected field "${key.slice(0, 40)}".`);
  }
}

function readLabel(body: JsonObject, field: string, max: number, what: string): string {
  const raw = body[field];
  if (typeof raw !== 'string') throw invalidInput(field, `Enter the ${what}.`);
  if (raw.length > max * 8) throw invalidInput(field, `Use at most ${max} characters for the ${what}.`);
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (name === '') throw invalidInput(field, `Enter the ${what}.`);
  if ([...name].length > max) throw invalidInput(field, `Use at most ${max} characters for the ${what}.`);
  if (CONTROL.test(name) || NAME_INVISIBLE.test(name)) {
    throw invalidInput(field, `The ${what} contains characters that are not allowed.`);
  }
  return name;
}

/** A space's name: trimmed, 1-80 characters, no control or invisible characters. Stored as given. */
export function readSpaceName(body: JsonObject, field = 'name'): string {
  return readLabel(body, field, MAX_SPACE_NAME_LENGTH, 'session name');
}

/**
 * A roster player's name, same rules - and no word mixing Latin letters with Cyrillic or Greek ones (🔤 2026-12-09, the
 * signed-in night test: "Zое", a Cyrillic о and е, sat next to "Zoe" on the Leaderboard - src/name-lookalikes.ts).
 */
export function readPlayerName(body: JsonObject, field = 'playerName'): string {
  const name = readPlayerNameAsTyped(body, field);
  if (mixedScriptWord(name) !== null) throw mixedScriptsError(field);
  return name;
}

/** The same, its alphabets not checked yet: for a route that says "Zое looks like Zoe" before "it mixes alphabets". */
export function readPlayerNameAsTyped(body: JsonObject, field = 'playerName'): string {
  return readLabel(body, field, MAX_PLAYER_NAME_LENGTH, 'player name');
}

/** The same, optional: null when the field is absent or null. */
export function readOptionalPlayerName(body: JsonObject, field = 'playerName'): string | null {
  return body[field] === undefined || body[field] === null ? null : readPlayerName(body, field);
}

/** One of `allowed` (e.g. a role); `fallback` when the field is absent (if given). */
export function readChoice<T extends string>(body: JsonObject, field: string, allowed: readonly T[], fallback?: T): T {
  const raw = body[field];
  if (raw === undefined && fallback !== undefined) return fallback;
  if (typeof raw !== 'string' || !(allowed as readonly string[]).includes(raw)) {
    throw invalidInput(field, `${field} must be one of: ${allowed.join(', ')}.`);
  }
  return raw as T;
}

/** A document key, or why not (null when fine). */
export function docKeyProblem(key: unknown): string | null {
  if (typeof key !== 'string' || !DOC_KEY.test(key)) {
    return 'A key is 1-200 characters of letters, digits and . _ : - only.';
  }
  if (SECRET_KEY.test(key)) return 'This key looks like it holds a password, token or API key; those stay on the device.';
  // A client copying documents into a plain object by key (cache[doc.key] = doc.value) would have its
  // prototype replaced by a document called __proto__ (security review 2026-12-06). No app key is one.
  if (PROTOTYPE_KEY.test(key)) return 'This key is a reserved JavaScript name; encode it (e.g. b64:...).';
  return null;
}
