import ElectionBoothAttempt from '@/app/models/ElectionBoothAttempt';
import { fingerprintElectionSecret } from '@/lib/electionSecurity';

const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 20;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const RECORD_TTL_MS = 24 * 60 * 60 * 1000;
let indexesReady;

async function ensureAttemptIndexes() {
  if (!indexesReady) indexesReady = ElectionBoothAttempt.init();
  await indexesReady;
}

function clientIdentity(request) {
  const realIp = String(request.headers.get('x-real-ip') || '').trim();
  const forwardedIp = String(request.headers.get('x-forwarded-for') || '')
    .split(',')[0]
    .trim();
  return (
    realIp ||
    forwardedIp ||
    String(request.headers.get('user-agent') || '').trim() ||
    'unknown'
  );
}

export function boothClientFingerprint(request, electionId) {
  return fingerprintElectionSecret(
    `${String(electionId)}:${clientIdentity(request)}`
  );
}

export async function isBoothClientLocked(
  electionId,
  clientFingerprint,
  now = new Date()
) {
  await ensureAttemptIndexes();
  const attempt = await ElectionBoothAttempt.findOne({
    electionId,
    clientFingerprint,
  })
    .select('lockedUntil')
    .lean();
  return Boolean(attempt?.lockedUntil && attempt.lockedUntil > now);
}

export async function recordFailedBoothAttempt(
  electionId,
  clientFingerprint,
  now = new Date(),
  retry = true
) {
  await ensureAttemptIndexes();
  const record = await ElectionBoothAttempt.findOne({
    electionId,
    clientFingerprint,
  });
  const expiresAt = new Date(now.getTime() + RECORD_TTL_MS);
  if (!record) {
    try {
      await ElectionBoothAttempt.create({
        electionId,
        clientFingerprint,
        failedAttempts: 1,
        windowStartedAt: now,
        expiresAt,
      });
      return false;
    } catch (error) {
      if (error?.code === 11000 && retry) {
        return recordFailedBoothAttempt(
          electionId,
          clientFingerprint,
          now,
          false
        );
      }
      throw error;
    }
  }

  if (record.lockedUntil && record.lockedUntil > now) return true;
  if (now.getTime() - record.windowStartedAt.getTime() >= ATTEMPT_WINDOW_MS) {
    const reset = await ElectionBoothAttempt.findOneAndUpdate(
      { _id: record._id, windowStartedAt: record.windowStartedAt },
      {
        $set: {
          failedAttempts: 1,
          windowStartedAt: now,
          lockedUntil: null,
          expiresAt,
        },
      },
      { new: true }
    );
    if (reset) return false;
    if (retry) {
      return recordFailedBoothAttempt(
        electionId,
        clientFingerprint,
        now,
        false
      );
    }
    throw new Error('Unable to update booth verification attempt state.');
  }

  const updated = await ElectionBoothAttempt.findOneAndUpdate(
    { _id: record._id, failedAttempts: { $lt: MAX_FAILED_ATTEMPTS } },
    {
      $inc: { failedAttempts: 1 },
      $set: { expiresAt },
    },
    { new: true }
  );
  if (!updated || updated.failedAttempts >= MAX_FAILED_ATTEMPTS) {
    await ElectionBoothAttempt.updateOne(
      { _id: record._id },
      {
        $set: {
          lockedUntil: new Date(now.getTime() + LOCK_DURATION_MS),
          expiresAt,
        },
      }
    );
    return true;
  }
  return false;
}
