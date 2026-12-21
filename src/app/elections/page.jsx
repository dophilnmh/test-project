import { auth } from '@/app/auth';
import { redirect } from 'next/navigation';
import ElectionWorkspace from '@/app/admin/elections/manage/workspace';
import { getElectionDestination } from '@/lib/roleRedirect';
import { AdminLayout } from '@/components/admin/AdminLayout';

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
