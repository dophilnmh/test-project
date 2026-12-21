const NAIROBI_OFFSET = '+03:00';
const NAIROBI_TIME_ZONE = 'Africa/Nairobi';

export function parseDateTime(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value !== 'string' || !value.trim()) return null;

  const normalized = value.trim();
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
  const isLocalDateTime =
    /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)?$/.test(
      normalized
    );
  const localDateTime = normalized.includes('T')
    ? normalized
    : `${normalized}T00:00`;
  const dateValue =
    !hasTimezone && isLocalDateTime
      ? `${localDateTime}${NAIROBI_OFFSET}`
      : normalized;
  const parsed = new Date(dateValue);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function toEastAfricaDateTimeLocal(value) {
  const date = parseDateTime(value);
  if (!date) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: NAIROBI_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

export function formatEastAfricaDateTime(value) {
  const date = parseDateTime(value);
  if (!date) return 'Date unavailable';
  return `${new Intl.DateTimeFormat('en-GB', {
    timeZone: NAIROBI_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(date)} EAT`;
}

export function formatEastAfricaDate(value) {
  const date = parseDateTime(value);
  if (!date) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: NAIROBI_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
