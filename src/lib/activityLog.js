import ActivityLog from '@/app/models/ActivityLog';

export function getRequestMetadata(req) {
  if (!req) return {};
  const forwarded = req.headers?.get?.('x-forwarded-for');
  return {
    ipAddress:
      String(forwarded || req.headers?.get?.('x-real-ip') || '')
        .split(',')[0]
        .trim(),
    userAgent: String(req.headers?.get?.('user-agent') || '').slice(0, 500),
  };
}

export async function writeActivity({
  req,
  user,
  action,
  category = 'system',
  targetType = '',
  targetId = '',
  targetLabel = '',
  details = '',
  metadata = {},
}) {
  await ActivityLog.create({
    actorId: String(user?.id || ''),
    actorName: String(user?.name || ''),
    actorEmail: String(user?.email || '').trim().toLowerCase(),
    actorRole: String(user?.role || ''),
    action,
    category,
    targetType,
    targetId,
    targetLabel,
    details,
    metadata,
    ...getRequestMetadata(req),
  });
}
