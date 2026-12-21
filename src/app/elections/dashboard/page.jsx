import { auth } from '@/app/auth';
import { redirect } from 'next/navigation';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { Navbar } from '@/components/layout/Navbar';
import { canAccessPath, getRoleHome } from '@/lib/roleRedirect';
import ElectionManagerDashboard from './dashboard';

export const dynamic = 'force-dynamic';

export default async function ElectionDashboardPage() {
  const session = await auth();
  if (!session?.user) redirect('/login?next=/elections/dashboard');
  if (String(session.user.status || '').toLowerCase() === 'suspended') {
    redirect('/login?next=/elections/dashboard');
  }

  const role = session.user.role;
  if (!canAccessPath(role, '/elections/dashboard')) redirect(getRoleHome(role));
  const dashboard = <ElectionManagerDashboard role={role} />;
  if (['superadmin', 'election_superadmin', 'branch_admin', 'branch_observer'].includes(role)) {
    return <AdminLayout>{dashboard}</AdminLayout>;
  }
  return <><Navbar />{dashboard}</>;
}
