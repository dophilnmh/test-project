import { auth } from '@/app/auth';
import ElectionWorkspace from './workspace';
import PublicElectionList from './public-list';

export const dynamic = 'force-dynamic';

export default async function ElectionsPage() {
  const session = await auth();
  if (!session?.user) {
    return <PublicElectionList />;
  }

  return (
    <ElectionWorkspace
      currentEmail={String(session.user.email || '').toLowerCase()}
      currentUserId={String(session.user.id || '')}
      currentRole={session.user.role}
      branchName={session.user.branchName || ''}
      isPlatformOwner={session.user.role === 'superadmin'}
    />
  );
}
