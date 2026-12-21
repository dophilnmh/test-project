import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { getRequestMetadata } from './requestMetadata.js';

function headers(values) {
  return { get: (name) => values[name] || null };
}

describe('request audit metadata', () => {
  it('hashes session tickets and accepts only trusted edge telemetry', () => {
    const browserId = 'c50217a5-eaab-4c62-9aa4-a1ecffb29767';
    const ticket = 'opaque-session-ticket';
    const metadata = getRequestMetadata({
      headers: headers({
        cookie: `nimbly_browser_id=${browserId}; next-auth.session-token=${ticket}`,
        'cf-connecting-ip': '203.0.113.8',
        'x-forwarded-for': '198.51.100.44',
        'x-vercel-ip-city': 'Nairobi',
        'x-vercel-ip-country': 'KE',
        'user-agent': 'Audit test',
      }),
    });

    assert.equal(metadata.ipAddress, '203.0.113.8');
    assert.equal(metadata.browserId, browserId);
    assert.equal(
      metadata.sessionIdHash,
      createHash('sha256').update(ticket).digest('hex')
    );
    assert.equal(metadata.location, 'IP estimate: Nairobi, KE');
    assert.equal(metadata.userAgent, 'Audit test');
  });

  it('does not trust client-forwarded addresses or use device fingerprints', () => {
    const metadata = getRequestMetadata({
      headers: headers({
        'x-forwarded-for': '198.51.100.44',
        'user-agent': 'Browser\r\nInjected',
      }),
    });

    assert.equal(metadata.ipAddress, 'Not available');
    assert.equal(metadata.browserId, 'Not available');
    assert.equal(metadata.sessionIdHash, 'Not available');
    assert.equal(metadata.location, 'Location not known');
    assert.equal(metadata.userAgent, 'BrowserInjected');
  });
});
