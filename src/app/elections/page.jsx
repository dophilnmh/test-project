import { auth } from '@/app/auth';
import { redirect } from 'next/navigation';
import ElectionWorkspace from './workspace';

export const dynamic = 'force-dynamic';

export default async function ElectionsPage() {
  const session = await auth();
  if (!session?.user) {
    redirect('/login?next=/elections');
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
