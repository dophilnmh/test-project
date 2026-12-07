import { auth } from '@/app/auth';
import ElectionWorkspace from './workspace';

export const dynamic = 'force-dynamic';

export default async function ElectionManagementPage() {
  const session = await auth();

  return (
    <ElectionWorkspace
      currentEmail={String(session?.user?.email || '').toLowerCase()}
      currentUserId={String(session?.user?.id || '')}
      currentRole={session?.user?.role}
      branchName={session?.user?.branchName || ''}
      isPlatformOwner={session?.user?.role === 'superadmin'}
      inAdmin
      view="list"
    />
  );
}
