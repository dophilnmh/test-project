import { auth } from '@/app/auth';
import { redirect } from 'next/navigation';
import ElectionWorkspace from '@/app/admin/elections/manage/workspace';
import { getElectionDestination } from '@/lib/roleRedirect';
import { AdminLayout } from '@/components/admin/AdminLayout';
import OrganizerKycPanel from '@/components/organizer/OrganizerKycPanel';

export const dynamic = 'force-dynamic';

export default async function ElectionsPage() {
  const session = await auth();
  if (!session?.user) {
    redirect('/login?next=/elections');
  }
  if (['admin', 'superadmin'].includes(session.user.role)) {
    redirect(getElectionDestination(session.user.role));
  }

  const workspace = (
    <>
      <ElectionWorkspace
        currentEmail={String(session.user.email || '').toLowerCase()}
        currentUserId={String(session.user.id || '')}
        currentRole={session.user.role}
        branchName={session.user.branchName || ''}
        isPlatformOwner={session.user.role === 'superadmin'}
        inAdmin={['election_superadmin', 'branch_admin', 'branch_observer'].includes(
          session.user.role
        )}
      />
      {session.user.role === 'election_superadmin' ? (
        <div
          id="election-organizer-kyc"
          className="mx-auto max-w-6xl px-4 pb-10 sm:px-6 lg:px-10"
        >
          <OrganizerKycPanel endpoint="/api/election-organizer/kyc" scope="election" />
        </div>
      ) : null}
    </>
  );

  if (
    ['election_superadmin', 'branch_admin', 'branch_observer'].includes(
      session.user.role
    )
  ) {
    return <AdminLayout>{workspace}</AdminLayout>;
  }

  return workspace;
}
