import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
} from 'node:crypto';

function getEncryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error('AUTH_SECRET is required to protect election credentials.');
  }
  return createHash('sha256').update(secret).digest();
}

export function encryptElectionSecret(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(String(value), 'utf8'),
    cipher.final(),
  ]);
  return [
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    encrypted.toString('base64url'),
  ].join('.');
}

export function decryptElectionSecret(value) {
  const [ivValue, tagValue, encryptedValue] = String(value || '').split('.');
  if (!ivValue || !tagValue || !encryptedValue) {
    throw new Error('Encrypted election credential is invalid.');
  }

  const decipher = createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(ivValue, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

export function generateNumericCode(length) {
  const minimum = 10 ** (length - 1);
  const maximum = 10 ** length;
  return String(randomInt(minimum, maximum));
}

export function generateTemporaryPassword() {
  return randomBytes(18).toString('base64url');
}

export function generateVoterReceipt(reservedFingerprints) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const receiptNumber = `RC-${generateNumericCode(6)}`;
    const fingerprint = fingerprintElectionSecret(receiptNumber);
    if (!reservedFingerprints.has(fingerprint)) {
      reservedFingerprints.add(fingerprint);
      return {
        receiptNumber,
        fingerprint,
        encryptedReceipt: encryptElectionSecret(receiptNumber),
      };
    }
  }
  throw new Error('Unable to allocate a unique voter receipt.');
}

export function fingerprintElectionSecret(value) {
  return createHmac('sha256', getEncryptionKey())
    .update(String(value))
    .digest('hex');
}

export async function writeElectionAudit({
  electionId,
  user,
  action,
  details = '',
  metadata = {},
}) {
  const { default: ElectionAuditLog } = await import(
    '@/app/models/ElectionAuditLog'
  );
  await ElectionAuditLog.create({
    electionId,
    actorId: String(user?.id || ''),
    actorEmail: String(user?.email || ''),
    actorRole: String(user?.role || ''),
    action,
    details,
    metadata,
  });
}
