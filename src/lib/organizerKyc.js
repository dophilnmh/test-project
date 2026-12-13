import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

export const ORGANIZER_KYC_MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
export const ORGANIZER_KYC_ALLOWED_DOCUMENT_TYPES = [
  'image/jpeg',
  'image/png',
  'application/pdf',
];

function getKycEncryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error('AUTH_SECRET is required to protect organizer KYC data.');
  }
  return createHash('sha256')
    .update(`organizer-kyc-v1:${secret}`)
    .digest();
}

export function encryptKycValue(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getKycEncryptionKey(), iv);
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

export function decryptKycValue(value) {
  const [ivValue, tagValue, encryptedValue] = String(value || '').split('.');
  if (!ivValue || !tagValue || !encryptedValue) {
    throw new Error('Encrypted organizer KYC data is invalid.');
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    getKycEncryptionKey(),
    Buffer.from(ivValue, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

export function encryptKycDocument(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getKycEncryptionKey(), iv);
  return {
    document: Buffer.concat([cipher.update(value), cipher.final()]),
    documentIv: iv.toString('base64url'),
    documentAuthTag: cipher.getAuthTag().toString('base64url'),
  };
}

export function decryptKycDocument({ document, documentIv, documentAuthTag }) {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    getKycEncryptionKey(),
    Buffer.from(documentIv, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(documentAuthTag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(document)),
    decipher.final(),
  ]);
}

export function detectKycDocumentType(buffer) {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    )
  ) {
    return 'image/png';
  }
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  return '';
}

export function maskedKycIdNumber(value) {
  const text = String(value || '');
  return text.length < 5
    ? '****'
    : `${'*'.repeat(Math.min(8, text.length - 4))}${text.slice(-4)}`;
}

export function organizerKycSummary(record) {
  if (!record) {
    return { status: 'not_submitted', submittedAt: null, reviewNote: '' };
  }
  return {
    status: record.status,
    submittedAt: record.submittedAt,
    reviewedAt: record.reviewedAt,
    reviewNote: record.reviewNote || '',
    legalName: record.legalName,
    country: record.country,
    idType: record.idType,
    documentFileName: record.documentFileName,
  };
}
