import { randomUUID } from 'node:crypto';
import ActivityLog from '@/app/models/ActivityLog';
import ElectionAuditLog from '@/app/models/ElectionAuditLog';
import connect from '@/app/utils/db';
import { getRequestMetadata } from '@/lib/requestMetadata';

export { getRequestMetadata } from '@/lib/requestMetadata';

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
  outcome = 'succeeded',
  location,
}) {
  return ActivityLog.create({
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
    outcome,
    ...getRequestMetadata(req),
    ...(location === undefined ? {} : { location }),
  });
}

function categoryForPath(path) {
  if (path.startsWith('/api/auth/')) return 'auth';
  if (
    path.startsWith('/api/organizer/tickets/') ||
    path.startsWith('/api/admin/ticket-verification')
  ) {
    return 'tickets';
  }
  if (path.startsWith('/api/admin/users')) return 'users';
  if (
    path.startsWith('/api/organizer/') ||
    path.startsWith('/api/election-organizer/')
  ) {
    return 'organizers';
  }
  if (
    path.startsWith('/api/elections') ||
    path.startsWith('/api/election-packages')
  ) {
    return 'elections';
  }
  if (
    path.startsWith('/api/payments/') ||
    path.startsWith('/api/election-payments') ||
    path.startsWith('/api/admin/fund-requests')
  ) {
    return 'payments';
  }
  if (
    path.startsWith('/api/events') ||
    path.startsWith('/api/shop') ||
    path.startsWith('/api/orders') ||
    path.startsWith('/api/voting/') ||
    path.startsWith('/api/admin/competitions')
  ) {
    return 'events';
  }
  if (path.startsWith('/api/admin/settings')) return 'settings';
  return 'system';
}

export async function recordApiMutation(req, user) {
  const method = String(req.method || '').toUpperCase();
  const path = String(req.nextUrl?.pathname || new URL(req.url).pathname);
  const requestId = randomUUID();
  const electionId = path.match(/^\/api\/elections\/([a-f\d]{24})(?:\/|$)/i)?.[1];
  const action =
    method === 'GET' ? 'sensitive_data_access_requested' : 'api_action_requested';
  await connect();

  if (electionId) {
    const metadata = getRequestMetadata(req);
    await ElectionAuditLog.create({
      electionId,
      actorId: String(user?.id || ''),
      actorEmail: String(user?.email || '').trim().toLowerCase(),
      actorRole: String(user?.role || ''),
      action,
      details: `${method} request received for ${path}.`,
      metadata: { actorName: String(user?.name || ''), method, path, requestId, outcome: 'attempted' },
      ...metadata,
    });
    if (method === 'DELETE' && path === `/api/elections/${electionId}`) {
      await writeActivity({
        req,
        user,
        action: 'election_permanent_delete_requested',
        category: 'elections',
        targetType: 'Election',
        targetId: electionId,
        targetLabel: `Election ${electionId}`,
        details: 'Permanent election deletion requested; the election audit trail will be removed with its associated records.',
        metadata: { method, path, requestId },
        outcome: 'attempted',
      });
    }

    return;
  }

  await writeActivity({
    req,
    user,
    action,
    category: categoryForPath(path),
    targetType: 'API',
    targetId: path,
    targetLabel: `${method} ${path}`.slice(0, 240),
    details:
      method === 'GET'
        ? 'Sensitive data access request received.'
        : 'Mutation request received; processing outcome is recorded separately when available.',
    metadata: { method, path, requestId },
    outcome: 'attempted',
  });
}

export function shouldAuditApiRequest(req) {
  const method = String(req.method || '').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return true;
  if (method !== 'GET') return false;

  const path = String(req.nextUrl?.pathname || new URL(req.url).pathname);
  return (
    /^\/api\/elections\/[a-f\d]{24}\/(?:audit|disputes|voters|voter-codes|reports|results)(?:\/|$)/i.test(
      path
    ) ||
    path === '/api/admin/activity-logs' ||
    path.startsWith('/api/admin/users') ||
    path.startsWith('/api/admin/organizers') ||
    path.startsWith('/api/admin/ticket-verification') ||
    path.startsWith('/api/election-organizer/kyc') ||
    path.startsWith('/api/organizer/kyc') ||
    path.startsWith('/api/organizer/tickets/verify/audits')
  );
}
