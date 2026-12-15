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
  const ipAddress = [
    headers?.get?.('cf-connecting-ip'),
    headers?.get?.('x-vercel-forwarded-for'),
    headers?.get?.('x-real-ip'),
    headers?.get?.('x-forwarded-for'),
  ]
    .map(firstValidIp)
    .find(Boolean);
  return {
    ipAddress: ipAddress || '',
    userAgent: String(headers?.get?.('user-agent') || '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .slice(0, 500),
  };
}
