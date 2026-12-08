import assert from 'node:assert/strict';
import test from 'node:test';
import { getLoginLocation } from './loginLocation.js';

test('formats available proxy-provided location parts', () => {
  const headers = new Headers({
    'x-vercel-ip-city': 'Nairobi%20City',
    'x-vercel-ip-country-region': 'Nairobi%20County',
    'x-vercel-ip-country': 'KE',
  });

  assert.equal(
    getLoginLocation(headers),
    'Nairobi City, Nairobi County, KE'
  );
});

test('uses the country fallback and handles unavailable location', () => {
  assert.equal(
    getLoginLocation(new Headers({ 'cf-ipcountry': 'KE' })),
    'KE'
  );
  assert.equal(getLoginLocation(new Headers()), 'Unavailable');
});

test('ignores malformed encoded city and bounds header values', () => {
  const headers = new Headers({
    'x-vercel-ip-city': '%E0%A4%A',
    'x-vercel-ip-country': 'K'.repeat(100),
  });

  assert.equal(getLoginLocation(headers), 'K'.repeat(80));
});
