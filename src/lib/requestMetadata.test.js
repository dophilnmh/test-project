import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getRequestMetadata } from './requestMetadata.js';

function headers(values) {
  return { get: (name) => values[name] || null };
}

describe('request audit metadata', () => {
  it('prefers the trusted edge IP header to forwarded client values', () => {
    assert.deepEqual(
      getRequestMetadata({
        headers: headers({
          'cf-connecting-ip': '203.0.113.8',
          'x-forwarded-for': '198.51.100.44',
          'user-agent': 'Audit test',
        }),
      }),
      { ipAddress: '203.0.113.8', userAgent: 'Audit test' }
    );
  });

  it('uses the first valid forwarded address and sanitizes the user agent', () => {
    assert.deepEqual(
      getRequestMetadata({
        headers: headers({
          'x-forwarded-for': 'not-an-ip, 2001:db8::1, 198.51.100.44',
          'user-agent': 'Browser\r\nInjected',
        }),
      }),
      { ipAddress: '2001:db8::1', userAgent: 'BrowserInjected' }
    );
  });

  it('leaves unavailable addresses empty', () => {
    assert.deepEqual(
      getRequestMetadata({
        headers: headers({ 'x-forwarded-for': 'spoofed' }),
      }),
      { ipAddress: '', userAgent: '' }
    );
  });
});
