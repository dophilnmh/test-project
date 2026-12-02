import { auth } from '@/app/auth';
import { redirect } from 'next/navigation';

export default async function ElectionHostingAdminLayout({ children }) {
  const session = await auth();
  if (session?.user?.role !== 'superadmin') {
    redirect('/unauthorized');
  }
  return children;
}
