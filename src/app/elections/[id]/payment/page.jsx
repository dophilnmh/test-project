'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';

function money(amount, currency = 'KES') {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(Number(amount || 0));
}

async function readJson(response) {
  const data = await response.json();
  if (!response.ok || !data?.success) {
    throw new Error(data?.message || 'Unable to complete this request.');
  }
  return data;
}

export default function ElectionPaymentPage({ params }) {
  const [electionId, setElectionId] = useState('');
  const [election, setElection] = useState(null);
  const [payments, setPayments] = useState([]);
  const [phone, setPhone] = useState('');
  const [checkoutId, setCheckoutId] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [returnedFromCard, setReturnedFromCard] = useState(false);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const paymentStatus = query.get('payment');
    setReturnedFromCard(
      ['success', 'pending', 'failed'].includes(paymentStatus)
    );
    if (paymentStatus === 'failed') {
      setError(
        query.get('message') || 'Card payment could not be verified. No payment was recorded as paid.'
      );
    }
  }, []);

  useEffect(() => {
    Promise.resolve(params).then((value) => setElectionId(value.id));
  }, [params]);

  const loadPayment = useCallback(async (verifyPaystack = false) => {
    if (!electionId) return;
    const query = verifyPaystack ? '?verifyPaystack=true' : '';
    const data = await readJson(
      await fetch(`/api/elections/${electionId}/payment${query}`, {
        cache: 'no-store',
      })
    );
    setElection(data.election);
    setPayments(data.payments || []);
    setPhone((current) => current || data.election.organizerPhone || '');
    return data;
  }, [electionId]);

  useEffect(() => {
    loadPayment().then((data) => {
      if (data?.election?.paymentStatus !== 'paid') {
        const pending = data?.payments?.find((payment) =>
          payment.method === 'mpesa' && payment.status === 'pending' && payment.checkoutRequestId
        );
        if (pending) setCheckoutId(pending.checkoutRequestId);
      }
    }).catch((loadError) => setError(loadError.message));
  }, [loadPayment]);

  useEffect(() => {
    if (!returnedFromCard || !electionId) return undefined;
    let active = true;
    let timer;
    const poll = async () => {
      try {
        const updated = await loadPayment(true);
        if (!active) return;
        if (updated?.election?.paymentStatus === 'paid') {
          setNotice('Card payment confirmed by Paystack.');
          setError('');
          setReturnedFromCard(false);
          return;
        }
        const latestPayment = updated?.payments?.[0];
        if (
          latestPayment?.method === 'paystack' &&
          latestPayment.status === 'failed'
        ) {
          setError(
            latestPayment.resultDesc ||
              'Card payment could not be verified. No payment was recorded as paid.'
          );
          setReturnedFromCard(false);
          return;
        }
        setNotice('Payment received; waiting for Paystack confirmation.');
        timer = window.setTimeout(poll, 5000);
      } catch (pollError) {
        if (!active) return;
        setNotice(
          pollError.message ||
            'Payment confirmation is still being checked with Paystack.'
        );
        timer = window.setTimeout(poll, 10000);
      }
    };
    poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [electionId, loadPayment, returnedFromCard]);

  useEffect(() => {
    if (!checkoutId) return undefined;
    let active = true;
    let timer;
    const poll = async () => {
      try {
        const status = await readJson(
          await fetch(`/api/payments/mpesa/status/${encodeURIComponent(checkoutId)}`, {
            cache: 'no-store',
          })
        );
        if (!active) return;
        if (status.verificationWarning) setError(status.verificationWarning);
        else setError('');
        if (status.data?.status === 'paid') {
          const updated = await loadPayment();
          if (updated?.election?.paymentStatus === 'paid') {
            setNotice('M-Pesa payment confirmed by the payment provider.');
            setCheckoutId('');
            return;
          } else {
            setNotice(
              'M-Pesa confirmed the payment. Finalizing the election payment record…'
            );
          }
        } else if (status.data?.status === 'failed') {
          setError(status.data.resultDesc || 'M-Pesa payment was not completed.');
          const updated = await loadPayment();
          const nextPending = updated?.payments?.find((payment) =>
            payment.method === 'mpesa' && payment.status === 'pending' &&
            payment.checkoutRequestId && payment.checkoutRequestId !== checkoutId
          );
          setCheckoutId(nextPending?.checkoutRequestId || '');
          return;
        }
      } catch (pollError) {
        if (active) setError(pollError.message || 'Unable to check M-Pesa status.');
      }
      if (active) timer = window.setTimeout(poll, 5000);
    };
    poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [checkoutId, loadPayment]);

  async function payWithCard() {
    setBusy('paystack');
    setError('');
    setNotice('');
    try {
      const data = await readJson(
        await fetch('/api/payments/paystack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            paymentType: 'election_hosting',
            eventId: electionId,
            email: election.electionSuperAdminEmail,
            phone,
          }),
        })
      );
      window.location.assign(data.authorizationUrl);
    } catch (paymentError) {
      setError(paymentError.message || 'Unable to start card payment.');
      setBusy('');
    }
  }

  async function payWithMpesa(event) {
    event.preventDefault();
    setBusy('mpesa');
    setError('');
    setNotice('');
    try {
      const data = await readJson(
        await fetch('/api/payments/mpesa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            paymentType: 'election_hosting',
            eventId: electionId,
            email: election.electionSuperAdminEmail,
            phone,
          }),
        })
      );
      setCheckoutId(data.checkoutRequestId);
      setNotice(data.customerMessage || 'M-Pesa payment prompt sent. Approve it on your phone.');
    } catch (paymentError) {
      setError(paymentError.message || 'Unable to start M-Pesa payment.');
    } finally {
      setBusy('');
    }
  }

  if (!electionId) return null;

  return (
    <>
      <Navbar />
      <main className="min-h-screen bg-background px-4 pb-12 pt-28 text-foreground sm:px-6">
        <div className="mx-auto max-w-3xl space-y-5">
          <Link href="/elections" className="text-sm text-primary underline">Back to elections</Link>
          <section className="rounded-2xl border border-border bg-card p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Election hosting payment</p>
            <h1 className="mt-2 text-2xl font-bold">{election?.electionName || 'Loading election…'}</h1>
            {election ? (
              <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                <p>Package: <strong>{election.packageSnapshot?.name || 'Legacy election'}</strong></p>
                <p>Amount due: <strong>{money(election.packageSnapshot?.amount, election.packageSnapshot?.currency)}</strong></p>
                <p>Payment status: <strong>{String(election.paymentStatus || 'pending').toUpperCase()}</strong></p>
                <p>Election status: <strong>{String(election.lifecycleStatus || election.status).replaceAll('_', ' ').toUpperCase()}</strong></p>
              </div>
            ) : null}
          </section>

          {error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}
          {notice || returnedFromCard ? <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">{notice || 'Card payment returned. Payment confirmation is being checked securely with the provider.'}</p> : null}

          {election?.paymentStatus === 'paid' ? (
            <section className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5">
              <h2 className="font-semibold">Payment confirmed</h2>
              <p className="mt-1 text-sm">Your hosting payment is paid. Once voting is closed, final results will be available to authorized users.</p>
            </section>
          ) : election ? (
            <section className="space-y-5 rounded-2xl border border-border bg-card p-6">
              <label className="block text-sm font-medium">Organizer phone number
                <input value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5" placeholder="07XXXXXXXX" />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <button type="button" disabled={busy !== '' || !election.electionSuperAdminEmail} onClick={payWithCard} className="rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60">
                  {busy === 'paystack' ? 'Connecting…' : 'Pay by card (Paystack)'}
                </button>
                <form onSubmit={payWithMpesa}>
                  <button disabled={busy !== '' || !phone || Boolean(checkoutId)} className="w-full rounded-lg border border-border px-4 py-3 text-sm font-semibold disabled:opacity-60">
                    {busy === 'mpesa' ? 'Sending prompt…' : 'Pay by M-Pesa STK Push'}
                  </button>
                </form>
              </div>
              {checkoutId ? <p role="status" className="text-sm text-muted-foreground">Waiting for M-Pesa confirmation… Keep this page open or return later; status is checked with the payment provider.</p> : null}
            </section>
          ) : null}

          <section className="space-y-2 rounded-2xl border border-border bg-card p-5">
            <h2 className="font-semibold">Payment history</h2>
            {payments.length ? payments.map((payment) => (
              <div key={payment._id} className="flex flex-wrap justify-between gap-2 border-t border-border pt-2 text-sm">
                <span>{payment.method.toUpperCase()} · {payment.reference}</span>
                <span>{money(payment.amount, payment.currency)} · {payment.status.toUpperCase()}</span>
              </div>
            )) : <p className="text-sm text-muted-foreground">No payment attempts yet.</p>}
          </section>
        </div>
      </main>
    </>
  );
}
