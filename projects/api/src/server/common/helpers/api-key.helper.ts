import { createHash } from 'crypto';

/** Header that carries an API key; the key can also come as `Authorization: Bearer dp-…` */
export const API_KEY_HEADER = 'dp-api-token';

/** Longest validity of a scoped API key */
export const SCOPED_API_KEY_MAX_LIFETIME_MS = 366 * 24 * 60 * 60 * 1000;

/** Hash under which a scoped API key is stored (SHA-256, hex). The keys are random, so no salt is needed. */
export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/**
 * Whether a key has expired. A key without expiry never expires; an expiry that is no valid date counts as expired.
 */
export function isApiKeyExpired(apiKey: { expiredAt?: Date | number | string | null }, now = Date.now()): boolean {
  if (apiKey?.expiredAt === undefined || apiKey.expiredAt === null) {
    return false;
  }
  const time = new Date(apiKey.expiredAt).getTime();
  return Number.isNaN(time) || time <= now;
}

/**
 * Whether a string can be an API key at all. Anything else is never looked up in the database.
 */
export function isApiKeyCandidate(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 8 && value.length <= 256 && /^[\x21-\x7e]+$/.test(value);
}

/**
 * API keys a request presents: the `dp-api-token` header and a bearer token that starts with `dp-` (a JWT never
 * does). Every key found counts, so a key cannot hide behind another one.
 */
export function apiKeysFromHeaders(headers: Record<string, string | string[] | undefined> | undefined): string[] {
  const keys = new Set<string>();
  const values = (value: string | string[] | undefined) => (Array.isArray(value) ? value : [value]);

  for (const value of values(headers?.[API_KEY_HEADER])) {
    if (typeof value === 'string' && value.trim()) {
      keys.add(value.trim());
    }
  }
  for (const value of values(headers?.authorization)) {
    const bearer = typeof value === 'string' ? /^Bearer\s+(dp-\S+)\s*$/i.exec(value.trim()) : null;
    if (bearer) {
      keys.add(bearer[1]);
    }
  }

  return [...keys];
}
