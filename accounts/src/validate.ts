// Input validation for request bodies. Everything that comes in is checked here before use.
import { invalidInput } from './errors.ts';

export type JsonObject = Record<string, unknown>;

// Control characters (C0, DEL, C1), plus line/paragraph separators and bidi overrides.
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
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
