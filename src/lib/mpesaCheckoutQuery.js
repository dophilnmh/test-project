export function mpesaQueryOutcome(result) {
  if (result?.ResultCode == null || String(result.ResponseCode) !== '0') return 'pending';
  const code = String(result.ResultCode);
  if (code === '0') return 'paid';
  return ['1', '1032', '1037', '2001'].includes(code) ? 'failed' : 'pending';
}

export function mpesaTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part('year')}${part('month')}${part('day')}${part('hour')}${part('minute')}${part('second')}`;
}

export async function queryMpesaCheckout(checkoutRequestId) {
  const consumerKey = String(process.env.MPESA_CONSUMER_KEY || '').trim();
  const consumerSecret = String(process.env.MPESA_CONSUMER_SECRET || '').trim();
  const shortcode = String(process.env.MPESA_SHORTCODE || '').trim();
  const passkey = String(process.env.MPESA_PASSKEY || '').trim();
  if (!consumerKey || !consumerSecret || !shortcode || !passkey) {
    throw new Error('M-Pesa status verification is not configured.');
  }

  const configuredBaseUrl = String(process.env.MPESA_BASE_URL || '').trim();
  const isLive = String(process.env.MPESA_ENV || '').trim().toLowerCase() === 'live';
  const baseUrl = (configuredBaseUrl ||
    (isLive ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke')).replace(/\/$/, '');
  const credentials = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
  const tokenResponse = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${credentials}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  const tokenData = await tokenResponse.json();
  if (!tokenResponse.ok || !tokenData?.access_token) {
    throw new Error('M-Pesa authorization for status verification failed.');
  }

  const timestamp = mpesaTimestamp();
  const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
  const response = await fetch(`${baseUrl}/mpesa/stkpushquery/v1/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenData.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ BusinessShortCode: shortcode, Password: password, Timestamp: timestamp, CheckoutRequestID: checkoutRequestId }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result?.errorMessage || 'M-Pesa status verification failed.');
  if (
    (result?.CheckoutRequestID && result.CheckoutRequestID !== checkoutRequestId) ||
    (String(result?.ResponseCode) === '0' && result?.ResultCode != null &&
      result.CheckoutRequestID !== checkoutRequestId)
  ) {
    throw new Error('M-Pesa did not confirm the requested checkout ID.');
  }
  return result;
}
