import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

function firstValidIp(value) {
  for (const candidate of String(value || '').split(',')) {
    const ip = candidate.trim();
    if (isIP(ip)) return ip;
  }
  return '';
}

export function getRequestMetadata(req) {
  if (!req) return {};
  const headers = req.headers;
  const cookie = (name) =>
    req.cookies?.get?.(name)?.value ||
    String(headers?.get?.('cookie') || '')
      .split(';')
      .map((item) => item.trim())
      .find((item) => item.startsWith(`${name}=`))
      ?.slice(name.length + 1) ||
    '';
  const sessionTicket =
    cookie('__Secure-next-auth.session-token') ||
    cookie('next-auth.session-token');
  const browserId = cookie('nimbly_browser_id');
  const city = String(headers?.get?.('x-vercel-ip-city') || '').trim();
  const country = String(headers?.get?.('x-vercel-ip-country') || '').trim();
  const approximateLocation = [city, country]
    .filter(Boolean)
    .join(', ')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .slice(0, 140);
  const ipAddress = [
    headers?.get?.('cf-connecting-ip'),
    headers?.get?.('x-vercel-forwarded-for'),
  ]
    .map(firstValidIp)
    .find(Boolean);
  return {
    ipAddress: ipAddress || 'Not available',
    userAgent: String(headers?.get?.('user-agent') || '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .slice(0, 500),
    browserId: /^[0-9a-f-]{36}$/i.test(browserId || '')
      ? browserId
      : 'Not available',
    sessionIdHash: sessionTicket
      ? createHash('sha256').update(sessionTicket).digest('hex')
      : 'Not available',
    location: approximateLocation
      ? `IP estimate: ${approximateLocation}`
      : 'Location not known',
  };
}
