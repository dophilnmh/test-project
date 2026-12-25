import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import { detectKycDocumentType } from './organizerKyc.js';
import { MAX_DISPUTE_VIDEO_BYTES } from './electionDisputeLimits.js';

export const MAX_DISPUTE_VIDEO_SECONDS = 30;

function boxes(buffer, start = 0, end = buffer.length) {
  const result = [];
  for (let offset = start; offset < end;) {
    if (end - offset < 8) return [];
    let size = buffer.readUInt32BE(offset);
    let header = 8;
    if (size === 1) {
      if (end - offset < 16) return [];
      const extendedSize = buffer.readBigUInt64BE(offset + 8);
      if (extendedSize > BigInt(Number.MAX_SAFE_INTEGER)) return [];
      size = Number(extendedSize);
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || size > end - offset) return [];
    result.push({
      type: buffer.toString('ascii', offset + 4, offset + 8),
      start: offset + header,
      end: offset + size,
    });
    offset += size;
  }
  return result;
}

function shortDuration(content, box) {
  if (!box || box.end - box.start < 20) return false;
  const version = content[box.start];
  const timeOffset = version === 0 ? 12 : version === 1 ? 20 : -1;
  const durationLength = version === 1 ? 8 : 4;
  if (timeOffset < 0 || box.start + timeOffset + 4 + durationLength > box.end) return false;
  const timescale = content.readUInt32BE(box.start + timeOffset);
  const duration = version === 1
    ? Number(content.readBigUInt64BE(box.start + timeOffset + 4))
    : content.readUInt32BE(box.start + timeOffset + 4);
  return Boolean(timescale && duration && duration / timescale <= MAX_DISPUTE_VIDEO_SECONDS);
}

export function detectDisputeEvidenceType(content) {
  const documentType = detectKycDocumentType(content);
  if (documentType) return documentType;
  if (content.length > MAX_DISPUTE_VIDEO_BYTES) return '';

  const top = boxes(content);
  const ftyp = top.find((box) => box.type === 'ftyp');
  const moov = top.find((box) => box.type === 'moov');
  const mdat = top.find((box) => box.type === 'mdat');
  if (!ftyp || ftyp.end - ftyp.start < 8 || !moov || !mdat || mdat.start === mdat.end) return '';
  const children = boxes(content, moov.start, moov.end);
  const mvhd = children.find((box) => box.type === 'mvhd');
  if (!shortDuration(content, mvhd)) return '';
  const videoDurations = children.filter((box) => box.type === 'trak').flatMap((track) => {
    const mdia = boxes(content, track.start, track.end).find((box) => box.type === 'mdia');
    const mediaBoxes = mdia ? boxes(content, mdia.start, mdia.end) : [];
    const hdlr = mediaBoxes.find((box) => box.type === 'hdlr');
    const mdhd = mediaBoxes.find((box) => box.type === 'mdhd');
    if (!hdlr || hdlr.end - hdlr.start < 12 ||
        content.toString('ascii', hdlr.start + 8, hdlr.start + 12) !== 'vide') return [];
    return [shortDuration(content, mdhd)];
  });
  return videoDurations.length && videoDurations.every(Boolean) ? 'video/mp4' : '';
}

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
