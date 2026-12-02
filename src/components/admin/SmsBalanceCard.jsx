'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Smartphone } from 'lucide-react';

export default function SmsBalanceCard() {
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [balance, setBalance] = useState(null);
  const [topUp, setTopUp] = useState(null);
  const [error, setError] = useState('');

  const refreshBalance = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/admin/sms-balance', {
        cache: 'no-store',
      });
      const data = await response.json();
      if (response.status === 401 || response.status === 403) {
        setVisible(false);
        return;
      }
      setVisible(true);
      if (!response.ok || !data?.success) {
        setBalance(null);
        setTopUp(data?.topUp || null);
        setError(data?.message || 'Unable to retrieve SMS balance.');
        return;
      }
      setBalance(Number(data.balance));
      setTopUp(data.topUp || null);
    } catch {
      setVisible(true);
      setBalance(null);
      setTopUp(null);
      setError('Unable to retrieve SMS balance.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshBalance();
  }, [refreshBalance]);

  if (!visible) return null;

  return (
    <section className="rounded-2xl border border-border bg-card/85 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="rounded-xl bg-primary/10 p-2 text-primary">
            <Smartphone className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-semibold text-foreground">SMS balance</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {loading
                ? 'Checking provider balance...'
                : balance === null
                  ? 'Balance unavailable'
                  : `${balance.toLocaleString()} SMS credits`}
            </p>
            {topUp ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Top up via Paybill <strong>{topUp.paybill}</strong>, account{' '}
                <strong>{topUp.account}</strong>.
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/admin/settings"
            className="text-sm font-semibold text-primary hover:underline"
          >
            System settings
          </Link>
          <button
            type="button"
            onClick={refreshBalance}
            disabled={loading}
            aria-label="Refresh SMS balance"
            className="rounded-lg border border-border p-2 text-muted-foreground transition hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>
      {error ? (
        <p className="mt-3 text-sm text-destructive">{error}</p>
      ) : null}
      {!loading && balance !== null && balance <= 0 ? (
        <p className="mt-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          Elections cannot be activated or opened until SMS credits are
          available.
        </p>
      ) : null}
    </section>
  );
}
