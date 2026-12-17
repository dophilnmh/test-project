// middleware.js
export const runtime = 'nodejs';

import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { auth } from './app/auth';
import {
  recordApiMutation,
  shouldAuditApiRequest,
} from './lib/activityLog';
import {
  canAccessPath,
  getElectionDestination,
  getRoleHome,
} from './lib/roleRedirect';

function attachBrowserCookie(response, browserId) {
  response.cookies.set('nimbly_browser_id', browserId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
  return response;
}

export async function middleware(req) {
  const path = req.nextUrl.pathname;
  let browserId = req.cookies.get('nimbly_browser_id')?.value || '';
  if (!/^[0-9a-f-]{36}$/i.test(browserId)) browserId = randomUUID();
  req.cookies.set('nimbly_browser_id', browserId);
  const session = await auth();

  if (path.startsWith('/api/') && shouldAuditApiRequest(req)) {
    try {
      await recordApiMutation(req, session?.user);
    } catch (error) {
      console.error('Unable to write the API action audit record:', error);
      return attachBrowserCookie(
        NextResponse.json(
          {
            success: false,
            message: 'The action was not processed because its audit record could not be saved. Please retry.',
          },
          { status: 503, headers: { 'Retry-After': '5' } }
        ),
        browserId
      );
    }
  }

  console.log('🛡️ Middleware path:', path);
  console.log('🛡️ Session:', session ? 'EXISTS' : 'NULL');

  // Public routes
  if (
    path === '/' ||
    path.startsWith('/about') ||
    path.startsWith('/login') ||
    path.startsWith('/events') ||
    path.startsWith('/shop') ||
    path.startsWith('/blogs') ||
    path.startsWith('/contact') ||
    path.startsWith('/organizer/register') ||
    path.startsWith('/api/auth')
  ) {
    return attachBrowserCookie(NextResponse.next(), browserId);
  }

  // Protected routes
  if (
    path.startsWith('/dashboard') ||
    path.startsWith('/admin') ||
    path === '/elections' ||
    path.startsWith('/organizer') ||
    path.startsWith('/member') ||
    path.startsWith('/finance')
  ) {
    if (session?.user) {
      if (String(session.user.status || '').toLowerCase() === 'suspended') {
        return attachBrowserCookie(
          NextResponse.redirect(
            new URL(`/login?next=${encodeURIComponent(path)}`, req.url)
          ),
          browserId
        );
      }

      if (
        path === '/elections' &&
        ['admin', 'superadmin'].includes(session.user.role)
      ) {
        return attachBrowserCookie(
          NextResponse.redirect(
            new URL(getElectionDestination(session.user.role), req.url)
          ),
          browserId
        );
      }

      const role = session.user.role;
      if (canAccessPath(role, path)) {
        return attachBrowserCookie(NextResponse.next(), browserId);
      }

      return attachBrowserCookie(
        NextResponse.redirect(new URL(getRoleHome(role), req.url)),
        browserId
      );
    }

    console.log('❌ No session, redirecting to login');
    return attachBrowserCookie(
      NextResponse.redirect(
        new URL(`/login?next=${encodeURIComponent(path)}`, req.url)
      ),
      browserId
    );
  }

  // If authenticated user is accessing public route, allow.
  if (session) {
    return attachBrowserCookie(NextResponse.next(), browserId);
  }

  return attachBrowserCookie(NextResponse.next(), browserId);
}

export const config = {
  matcher: [
    '/api/:path*',
    '/dashboard',
    '/admin/:path*',
    '/elections',
    '/organizer/:path*',
    '/member/:path*',
    '/finance/:path*',
  ],
};
