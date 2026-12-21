import NextAuth, { CredentialsSignin } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';

import connect from './utils/db';
import User from './models/User';
import Organizer from './models/Organizer';
import Election from './models/Election';
import ElectionAuditLog from './models/ElectionAuditLog';
import { getRequestMetadata, writeActivity } from '@/lib/activityLog';
import { getLoginLocation } from '@/lib/loginLocation';

const SESSION_MAX_AGE = 30 * 60;

class LoginFailure extends CredentialsSignin {
  constructor(code) {
    super();
    this.code = code;
  }
}

async function auditElectionAuthentication(
  account,
  action,
  identifier,
  reason,
  request,
  location
) {
  const email = String(account.email || '').trim().toLowerCase();
  const details = reason
    ? `Authentication ${action === 'account_login' ? 'succeeded' : 'failed'}: ${reason}.`
    : 'Account authenticated successfully.';
  await writeActivity({
    req: request,
    user: {
      id: account._id,
      email,
      name: account.name || account.organizationName || '',
      role: account.role || (account.organizationName ? 'organizer' : ''),
    },
    action,
    category: 'auth',
    targetType: 'Account',
    targetId: String(account._id || ''),
    targetLabel: email || String(identifier || ''),
    details,
    metadata: {
      username: String(account.username || identifier || ''),
      branch: String(account.branchName || ''),
      ...(reason ? { reason } : {}),
    },
    outcome: action === 'account_login' ? 'succeeded' : 'failed',
    location,
  });

  const electionIds = new Set(
    (account.electionSuperAdminFor || []).map((electionId) =>
      electionId.toString()
    )
  );
  if (account.electionId) electionIds.add(account.electionId.toString());

  if (email) {
    const assigned = await Election.find({
      electionSuperAdminEmail: email,
    })
      .select('_id')
      .lean();
    for (const election of assigned) electionIds.add(String(election._id));
  }
  if (account.role === 'superadmin') {
    const elections = await Election.find({}).select('_id').lean();
    for (const election of elections) electionIds.add(String(election._id));
  }
  if (electionIds.size) {
    await ElectionAuditLog.insertMany(
      [...electionIds].map((electionId) => ({
        electionId,
        actorId: String(account._id || ''),
        actorEmail: email,
        actorRole:
          String(account.role || '') ||
          (account.organizationName ? 'organizer' : ''),
        action,
        details,
        metadata: {
          username: String(account.username || identifier || ''),
          branch: String(account.branchName || ''),
          ...(reason ? { reason } : {}),
        },
        ...getRequestMetadata(request),
        location,
      }))
    );
  }
}

export const { auth, handlers } = NextAuth({
  secret: process.env.AUTH_SECRET,
  trustHost: true,

  session: {
    strategy: 'jwt',
    maxAge: SESSION_MAX_AGE,
  },

  jwt: {
    maxAge: SESSION_MAX_AGE,
  },

  cookies: {
    sessionToken: {
      name: `${process.env.NODE_ENV === 'production' ? '__Secure-' : ''}next-auth.session-token`,
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
      },
    },
  },

  providers: [
    Credentials({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email or username', type: 'text' },
        password: { label: 'Password', type: 'password' },
      },

      async authorize(credentials, request) {
        if (!credentials?.email || !credentials?.password) {
          throw new LoginFailure('missing_credentials');
        }

        await connect();

        const lastLoginAt = new Date();
        const lastLoginLocation = getLoginLocation(credentials);
        const identifier = String(credentials.email).trim();
        const normalizedEmail = identifier.toLowerCase();
        const user = await User.findOne({
          $or: [{ email: normalizedEmail }, { username: identifier }],
        });
        if (user) {
          if (
            user.loginLockedUntil &&
            new Date(user.loginLockedUntil).getTime() > Date.now()
          ) {
            await auditElectionAuthentication(
              user,
              'account_login_failed',
              identifier,
              'account_locked',
              request,
              lastLoginLocation
            );
            throw new LoginFailure('account_locked');
          }

          const isValid = await bcrypt.compare(
            credentials.password,
            user.password
          );

          if (!isValid) {
            const failedLoginAttempts = Number(user.failedLoginAttempts || 0) + 1;
            await User.updateOne(
              { _id: user._id },
              {
                $set: {
                  failedLoginAttempts:
                    failedLoginAttempts >= 5 ? 0 : failedLoginAttempts,
                  loginLockedUntil:
                    failedLoginAttempts >= 5
                      ? new Date(Date.now() + 15 * 60 * 1000)
                      : null,
                },
              }
            );
            await auditElectionAuthentication(
              user,
              'account_login_failed',
              identifier,
              'invalid_password',
              request,
              lastLoginLocation
            );
            throw new LoginFailure(
              failedLoginAttempts >= 5 ? 'account_locked' : 'invalid_password'
            );
          }

          if (String(user.status || '').toLowerCase() === 'suspended') {
            await auditElectionAuthentication(
              user,
              'account_login_failed',
              identifier,
              'account_suspended',
              request,
              lastLoginLocation
            );
            throw new LoginFailure('account_suspended');
          }

          await User.updateOne(
            { _id: user._id },
            {
              $set: {
                failedLoginAttempts: 0,
                loginLockedUntil: null,
                lastLoginAt,
                lastLoginLocation,
              },
            }
          );

          await auditElectionAuthentication(
            user,
            'account_login',
            identifier,
            '',
            request,
            lastLoginLocation
          );
          return {
            id: user._id.toString(),
            email: user.email || null,
            role: user.role,
            name: user.name,
            status: user.status,
            membershipNumber: user.membershipNumber,
            username: user.username || null,
            electionId: user.electionId?.toString() || null,
            branchName: user.branchName || '',
            electionSuperAdminFor: (user.electionSuperAdminFor || []).map(
              (electionId) => electionId.toString()
            ),
          };
        }

        const organizer = await Organizer.findOne({
          $expr: {
            $eq: [{ $toLower: '$email' }, normalizedEmail],
          },
        });
        if (!organizer) {
          await writeActivity({
            req: request,
            user: { email: normalizedEmail, role: 'unknown' },
            action: 'account_login_failed',
            category: 'auth',
            targetType: 'Account',
            targetLabel: normalizedEmail,
            details: 'Authentication failed: account_not_found.',
            metadata: { reason: 'account_not_found' },
            outcome: 'failed',
            location: lastLoginLocation,
          });
          throw new LoginFailure('account_not_found');
        }
        if (String(organizer.status || '').toLowerCase() === 'suspended') {
          await auditElectionAuthentication(
            organizer,
            'account_login_failed',
            identifier,
            'account_suspended',
            request,
            lastLoginLocation
          );
          throw new LoginFailure('account_suspended');
        }

        const organizerValid = await bcrypt.compare(
          credentials.password,
          organizer.password
        );

        if (!organizerValid) {
          await auditElectionAuthentication(
            organizer,
            'account_login_failed',
            identifier,
            'invalid_password',
            request,
            lastLoginLocation
          );
          throw new LoginFailure('invalid_password');
        }

        await auditElectionAuthentication(
          organizer,
          'account_login',
          identifier,
          '',
          request,
          lastLoginLocation
        );
        await Organizer.updateOne(
          { _id: organizer._id },
          { $set: { lastLoginAt, lastLoginLocation } }
        );
        await User.updateOne(
          { email: normalizedEmail, role: 'organizer' },
          { $set: { lastLoginAt, lastLoginLocation } }
        );
        return {
          id: organizer._id.toString(),
          email: organizer.email,
          role: 'organizer',
          name: organizer.organizationName,
          status: organizer.status,
          membershipNumber: null,
          username: null,
          electionId: null,
          branchName: '',
          electionSuperAdminFor: (organizer.electionSuperAdminFor || []).map(
            (electionId) => electionId.toString()
          ),
        };
      },
    }),
  ],

  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        // ✅ Transfer all user properties to token
        token.role = user.role;
        token.name = user.name;
        token.id = user.id;
        token.email = user.email;
        token.status = user.status;
        token.membershipNumber = user.membershipNumber;
        token.username = user.username;
        token.electionId = user.electionId;
        token.branchName = user.branchName;
        token.electionSuperAdminFor = user.electionSuperAdminFor;
      }
      return token;
    },

    async session({ session, token }) {
      if (session.user) {
        // ✅ Transfer all token properties to session
        session.user.role = token.role;
        session.user.name = token.name;
        session.user.id = token.id;
        session.user.email = token.email;
        session.user.status = token.status;
        session.user.membershipNumber = token.membershipNumber;
        session.user.username = token.username;
        session.user.electionId = token.electionId;
        session.user.branchName = token.branchName;
        session.user.electionSuperAdminFor = token.electionSuperAdminFor;
      }
      return session;
    },
  },

  pages: {
    signIn: '/login',
  },
});
