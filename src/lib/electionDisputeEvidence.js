import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

function getEncryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error('AUTH_SECRET is required to protect dispute evidence.');
  }
  return createHash('sha256')
    .update(`election-dispute-evidence-v1:${secret}`)
    .digest();
}

export function encryptDisputeEvidence(content) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  return {
    encryptedContent: Buffer.concat([cipher.update(content), cipher.final()]),
    contentIv: iv.toString('base64url'),
    contentAuthTag: cipher.getAuthTag().toString('base64url'),
  };
}

export function decryptDisputeEvidence({
  encryptedContent,
  contentIv,
  contentAuthTag,
}) {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(contentIv, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(contentAuthTag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedContent)),
    decipher.final(),
  ]);
}
