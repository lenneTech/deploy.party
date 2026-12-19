import { createHash } from 'crypto';
import { apiKeysFromHeaders, hashApiKey, isApiKeyCandidate, isApiKeyExpired } from './api-key.helper';

describe('api key helper', () => {
  it('hashes with SHA-256', () => {
    expect(hashApiKey('dp-abc')).toBe(createHash('sha256').update('dp-abc').digest('hex'));
  });

  it('a key without expiry never expires', () => {
    expect(isApiKeyExpired({})).toBe(false);
    expect(isApiKeyExpired({ expiredAt: null })).toBe(false);
  });

  it('a key expires at its expiry', () => {
    const now = Date.now();
    expect(isApiKeyExpired({ expiredAt: new Date(now + 1000) }, now)).toBe(false);
    expect(isApiKeyExpired({ expiredAt: now + 1000 }, now)).toBe(false);
    expect(isApiKeyExpired({ expiredAt: new Date(now) }, now)).toBe(true);
    expect(isApiKeyExpired({ expiredAt: new Date(now - 1) }, now)).toBe(true);
  });

  it('an invalid expiry counts as expired', () => {
    expect(isApiKeyExpired({ expiredAt: 'not a date' })).toBe(true);
  });

  it('looks up only strings that can be a key', () => {
    expect(isApiKeyCandidate(`dp-${'a'.repeat(40)}`)).toBe(true);
    expect(isApiKeyCandidate('dp-')).toBe(false);
    expect(isApiKeyCandidate('x'.repeat(300))).toBe(false);
    expect(isApiKeyCandidate('dp-abc def')).toBe(false);
    expect(isApiKeyCandidate({ $ne: null })).toBe(false);
    expect(isApiKeyCandidate(undefined)).toBe(false);
  });

  it('reads keys from the dp-api-token header and from dp- bearer tokens', () => {
    expect(apiKeysFromHeaders(undefined)).toEqual([]);
    expect(apiKeysFromHeaders({})).toEqual([]);
    expect(apiKeysFromHeaders({ 'dp-api-token': ' dp-one ' })).toEqual(['dp-one']);
    expect(apiKeysFromHeaders({ authorization: 'Bearer dp-two' })).toEqual(['dp-two']);
    expect(apiKeysFromHeaders({ authorization: 'bearer dp-two' })).toEqual(['dp-two']);
    expect(apiKeysFromHeaders({ 'dp-api-token': 'dp-one', authorization: 'Bearer dp-two' })).toEqual([
      'dp-one',
      'dp-two',
    ]);
    expect(apiKeysFromHeaders({ 'dp-api-token': ['dp-one', 'dp-three'] })).toEqual(['dp-one', 'dp-three']);
  });

  it('ignores JWT bearer tokens', () => {
    expect(apiKeysFromHeaders({ authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.e30.x' })).toEqual([]);
    expect(apiKeysFromHeaders({ authorization: 'Basic ZHA6eA==' })).toEqual([]);
  });
});
