'use client';

import { useEffect, useState } from 'react';

function formatStatus(status) {
  return String(status || 'pending')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function ElectionOrganizerVerificationStatus() {
  const [verification, setVerification] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/election-organizer/verification', { cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.message || 'Unable to load verification status.');
        }
        if (active) setVerification(data.verification);
      })
      .catch((loadError) => {
        if (active) {
          setError(loadError.message || 'Unable to load verification status.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="rounded-2xl border border-border bg-card/80 p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
        Account verification
      </p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">
        Manual election organiser verification
      </h2>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          Verification status:{' '}
          <strong className="text-foreground">
            {formatStatus(verification?.status)}
          </strong>
        </p>
      )}
      {verification?.note ? (
        <p className="mt-3 rounded-lg border border-border bg-background p-3 text-sm">
          Super Admin note: {verification.note}
        </p>
      ) : null}
      {verification?.status !== 'verified' ? (
        <p className="mt-3 text-sm text-muted-foreground">
          A platform Super Admin must manually verify this account before
          election activation. No identity document submission is required.
        </p>
      ) : null}
    </section>
  );
}
