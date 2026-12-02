import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { getSMSBalance, hasSMSCredits } from './smsBalance.js';

const originalFetch = globalThis.fetch;
const originalApiKey = process.env.API_KEY;
const originalPartnerId = process.env.PARTNER_ID;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalApiKey === undefined) delete process.env.API_KEY;
  else process.env.API_KEY = originalApiKey;
  if (originalPartnerId === undefined) delete process.env.PARTNER_ID;
  else process.env.PARTNER_ID = originalPartnerId;
});

describe('SMS balance', () => {
  it('reads numeric credit from the provider response', async () => {
    process.env.API_KEY = 'test-api-key';
    process.env.PARTNER_ID = 'test-partner-id';
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ 'response-code': 200, credit: '12.5' }), {
        status: 200,
      });

    assert.equal(await getSMSBalance(), 12.5);
  });

  it('rejects unavailable or invalid provider balances', async () => {
    process.env.API_KEY = 'test-api-key';
    process.env.PARTNER_ID = 'test-partner-id';
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ 'response-code': 400, credit: 10 }), {
        status: 200,
      });

    await assert.rejects(getSMSBalance(), /could not return the current balance/);
  });

  it('only considers a positive balance usable', () => {
    assert.equal(hasSMSCredits(1), true);
    assert.equal(hasSMSCredits('0'), false);
    assert.equal(hasSMSCredits(-1), false);
    assert.equal(hasSMSCredits(Number.NaN), false);
  });
});
