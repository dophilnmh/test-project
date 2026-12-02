import { Suspense } from 'react';
import ElectionRequestStatusClient from './status-client';

export default function ElectionRequestStatusPage() {
  return (
    <Suspense
      fallback={
        <main className="container mx-auto max-w-2xl px-4 py-16">
          <p role="status">Loading request status…</p>
        </main>
      }
    >
      <ElectionRequestStatusClient />
    </Suspense>
  );
}
