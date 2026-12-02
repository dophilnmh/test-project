const SMS_BALANCE_URL = 'https://sms.textsms.co.ke/api/services/getbalance/';

export async function getSMSBalance() {
  const apikey = process.env.API_KEY;
  const partnerID = process.env.PARTNER_ID;
  if (!apikey || !partnerID) {
    throw new Error('SMS provider credentials are not configured.');
  }

  const params = new URLSearchParams({ apikey, partnerID });
  let response;
  try {
    response = await fetch(`${SMS_BALANCE_URL}?${params.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new Error('Unable to contact the SMS provider to check the balance.');
  }

  if (!response.ok) {
    throw new Error('The SMS provider could not return the current balance.');
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('The SMS provider returned an invalid balance response.');
  }

  const balance = Number(data?.credit);
  if (String(data?.['response-code']) !== '200' || !Number.isFinite(balance)) {
    throw new Error('The SMS provider could not return the current balance.');
  }
  return balance;
}

export function hasSMSCredits(balance) {
  return Number.isFinite(Number(balance)) && Number(balance) > 0;
}
