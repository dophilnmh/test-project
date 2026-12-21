'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Layout } from '@/components/layout/Layout';
import { formatEastAfricaDateTime } from '@/lib/dateTime';

export default function ElectionRequestStatusPage() {
  const searchParams = useSearchParams();
  const [request, setRequest] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const electionId = searchParams.get('id') || '';
    const queryToken = searchParams.get('token') || '';
    let saved = null;
    if (queryToken) {
      saved = {
        email: '',
        accessToken: queryToken,
      };
      sessionStorage.setItem(
        `election-request-${electionId}`,
        JSON.stringify(saved)
      );
      window.history.replaceState(
        null,
        '',
        `/elections/request/status?id=${encodeURIComponent(electionId)}`
      );
    }
    try {
      saved =
        saved ||
        JSON.parse(
          sessionStorage.getItem(`election-request-${electionId}`) || 'null'
        );
    } catch {
      saved = null;
    }
    if (!saved) {
      queueMicrotask(() => {
        setError('This browser does not have the private request token. Use the token from your confirmation email and reopen the request tracking link.');
        setLoading(false);
      });
      return;
    }
    fetch('/api/elections/request/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        electionId,
        ...(saved.email ? { email: saved.email } : {}),
        accessToken: saved.accessToken,
      }),
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.message || 'Unable to load request status.');
        }
        setRequest(data.request);
      })
      .catch((loadError) => setError(loadError.message || 'Unable to load request status.'))
      .finally(() => setLoading(false));
  }, [searchParams]);

  return (
    <Layout>
      <main className="container mx-auto max-w-2xl px-4 py-16">
        <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
          <h1 className="text-2xl font-bold">Election request status</h1>
          {loading ? <p role="status">Loading request…</p> : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {request ? (
            <div className="space-y-2 text-sm">
              <p><strong>Election:</strong> {request.electionName}</p>
              <p><strong>Status:</strong> {request.status.replaceAll('_', ' ').toUpperCase()}</p>
              <p><strong>Starts:</strong> {formatEastAfricaDateTime(request.electionStartAt || request.electionDate)}</p>
              {request.electionEndAt ? (
                <p><strong>Ends:</strong> {formatEastAfricaDateTime(request.electionEndAt)}</p>
              ) : null}
              <p><strong>Package:</strong> {request.package?.name}</p>
              <p><strong>Agreed amount:</strong> {request.package?.currency} {Number(request.package?.amount || 0).toLocaleString()}</p>
              <p><strong>Payment:</strong> {String(request.paymentStatus).toUpperCase()}</p>
              {request.rejectionReason ? <p className="text-destructive"><strong>Review note:</strong> {request.rejectionReason}</p> : null}
              {request.status === 'approved' ? (
                <div className="mt-4 rounded-lg border border-primary/30 bg-primary/5 p-4">
                  <p>Your election is approved. Sign in with the organizer account details sent to your email to upload voters and pay the hosting fee.</p>
                  <Link
                    href="/login?next=%2Felections"
                    className="mt-3 inline-flex rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground"
                  >
                    Sign in to manage election
                  </Link>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      </main>
    </Layout>
  );
}
