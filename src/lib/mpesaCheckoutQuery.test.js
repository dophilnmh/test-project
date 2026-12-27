import assert from 'node:assert/strict';
import { it } from 'node:test';
import { mpesaQueryOutcome, mpesaTimestamp, queryMpesaCheckout, readMpesaAccessToken } from './mpesaCheckoutQuery.js';

it('only treats a successful provider query as payment confirmation', () => {
  for (const result of [null, {}, { ResultCode: null }, { ResultCode: 0 }, { ResponseCode: '1', ResultCode: '0' }]) {
    assert.equal(mpesaQueryOutcome(result), 'pending');
  }
  assert.equal(mpesaQueryOutcome({ ResponseCode: '0', ResultCode: 0 }), 'paid');
  assert.equal(mpesaQueryOutcome({ ResponseCode: '0', ResultCode: '1032' }), 'failed');
  assert.equal(mpesaQueryOutcome({ ResponseCode: '0', ResultCode: '9999' }), 'pending');
});

it('formats provider timestamps in East Africa time regardless of server timezone', () => {
  assert.equal(mpesaTimestamp(new Date('2026-12-23T21:59:58Z')), '20261224005958');
});

it('checks the exact checkout with an authenticated provider request', async (t) => {
  const config = {
    MPESA_CONSUMER_KEY: 'test-key',
    MPESA_CONSUMER_SECRET: 'test-secret',
    MPESA_SHORTCODE: '174379',
    MPESA_PASSKEY: 'test-passkey',
    MPESA_BASE_URL: 'https://sandbox.safaricom.co.ke/',
  };
  const previous = {};
  for (const [key, value] of Object.entries(config)) {
    previous[key] = process.env[key];
    process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      text: async () => JSON.stringify({ access_token: 'provider-token' }),
      json: async () => ({ ResponseCode: '0', ResultCode: '0', CheckoutRequestID: 'checkout-123' }),
    };
  });
  const result = await queryMpesaCheckout('checkout-123');
  assert.equal(mpesaQueryOutcome(result), 'paid');
  assert.equal(calls[0].url, 'https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer provider-token');
  const body = JSON.parse(calls[1].options.body);
  assert.equal(body.CheckoutRequestID, 'checkout-123');
  assert.equal(body.BusinessShortCode, '174379');
  assert.match(body.Timestamp, /^\d{14}$/);
});

it('rejects successful query responses without the requested checkout ID', async (t) => {
  const config = {
    MPESA_CONSUMER_KEY: 'test-key',
    MPESA_CONSUMER_SECRET: 'test-secret',
    MPESA_SHORTCODE: '174379',
    MPESA_PASSKEY: 'test-passkey',
  };
  for (const [key, value] of Object.entries(config)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  let responseId = 'other-checkout';
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    text: async () => JSON.stringify({ access_token: 'provider-token' }),
    json: async () => ({ ResponseCode: '0', ResultCode: '0', CheckoutRequestID: responseId }),
  }));
  await assert.rejects(queryMpesaCheckout('checkout-123'), /requested checkout ID/);
  responseId = undefined;
  await assert.rejects(queryMpesaCheckout('checkout-123'), /requested checkout ID/);
});

it('reports an HTML authorization error without exposing the page to customers', async () => {
  await assert.rejects(
    readMpesaAccessToken({
      ok: false,
      status: 404,
      text: async () => '<!DOCTYPE html><title>404: This page could not be found.</title>',
    }),
    (error) => {
      assert.match(error.message, /HTTP 404.*MPESA_BASE_URL/);
      assert.doesNotMatch(error.message, /<!DOCTYPE|<title>/);
      return true;
    }
  );
  await assert.rejects(
    readMpesaAccessToken({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ errorMessage: 'Invalid credentials' }),
    }),
    /Invalid credentials/
  );
});
