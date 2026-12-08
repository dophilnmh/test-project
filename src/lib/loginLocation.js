function normalizeLocationPart(value, decode = false) {
  let normalized = String(value || '').trim();
  if (decode) {
    try {
      normalized = decodeURIComponent(normalized);
    } catch {
      return '';
    }
  }
  return normalized.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80).trim();
}

export function getLoginLocation(headers) {
  const city = normalizeLocationPart(headers?.get('x-vercel-ip-city'), true);
  const region = normalizeLocationPart(
    headers?.get('x-vercel-ip-country-region'),
    true
  );
  const country = normalizeLocationPart(
    headers?.get('x-vercel-ip-country') || headers?.get('cf-ipcountry')
  );

  return (
    [city, region, country].filter(Boolean).join(', ').slice(0, 240) ||
    'Unavailable'
  );
}
