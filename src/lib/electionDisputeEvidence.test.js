import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import mongoose from 'mongoose';
import ElectionDisputeEvidence from '../app/models/ElectionDisputeEvidence.js';
import ElectionDispute from '../app/models/ElectionDispute.js';
import {
  decryptDisputeEvidence,
  detectDisputeEvidenceType,
  encryptDisputeEvidence,
} from './electionDisputeEvidence.js';
import { disputeFileError } from './electionDisputeLimits.js';
import { DisputeRequestTooLarge, readDisputeFormData } from './electionDisputeFormData.js';

function box(type, content) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(content.length + 8);
  header.write(type, 4, 'ascii');
  return Buffer.concat([header, content]);
}

function video(duration, handler = 'vide') {
  const mvhd = Buffer.alloc(20);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(duration, 16);
  const hdlr = Buffer.alloc(12);
  hdlr.write(handler, 8, 'ascii');
  return Buffer.concat([
    box('ftyp', Buffer.from('isom0000')),
    box('moov', Buffer.concat([
      box('mvhd', mvhd),
      box('trak', box('mdia', Buffer.concat([box('hdlr', hdlr), box('mdhd', mvhd)]))),
    ])),
    box('mdat', Buffer.from([1])),
  ]);
}

describe('encrypted election dispute evidence', () => {
  it('round-trips file bytes and rejects tampering', () => {
    const previousSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = 'test-only-dispute-key';
    try {
      const content = Buffer.from('%PDF-1.7\nEvidence');
      const encrypted = encryptDisputeEvidence(content);
      assert.deepEqual(decryptDisputeEvidence(encrypted), content);

      encrypted.encryptedContent[0] ^= 0xff;
      assert.throws(() => decryptDisputeEvidence(encrypted));
    } finally {
      if (previousSecret === undefined) {
        delete process.env.AUTH_SECRET;
      } else {
        process.env.AUTH_SECRET = previousSecret;
      }
    }
  });

  it('accepts short MP4 video and rejects long, audio-only, or malformed files', () => {
    assert.equal(detectDisputeEvidenceType(video(30000)), 'video/mp4');
    assert.equal(detectDisputeEvidenceType(video(30001)), '');
    assert.equal(detectDisputeEvidenceType(video(1000, 'soun')), '');
    assert.equal(detectDisputeEvidenceType(video(1000).subarray(0, 24)), '');
    assert.equal(detectDisputeEvidenceType(Buffer.from('%PDF-1.7')), 'application/pdf');
  });

  it('checks evidence count, per-file and total byte limits before upload', () => {
    const file = (size, type = 'image/png') => ({ name: 'evidence', size, type });
    const mb = 1024 * 1024;
    assert.equal(disputeFileError([file(2 * mb, 'video/mp4'), file(4 * mb)]), '');
    assert.match(disputeFileError([file(2 * mb + 1, 'video/mp4')]), /2 MB/);
    assert.match(disputeFileError([file(4 * mb + 1)]), /4 MB/);
    assert.match(disputeFileError([file(4 * mb), file(4 * mb), file(1)]), /8 MB/);
    assert.match(disputeFileError([file(1), file(1), file(1), file(1)]), /3 evidence/);
  });

  it('limits streamed multipart requests even without a content-length header', async () => {
    const form = new FormData();
    form.set('title', 'Dispute');
    const request = new Request('http://localhost/disputes', { method: 'POST', body: form });
    assert.equal(request.headers.has('content-length'), false);
    assert.equal((await readDisputeFormData(request)).get('title'), 'Dispute');
    const oversized = new Request('http://localhost/disputes', { method: 'POST', body: form });
    await assert.rejects(readDisputeFormData(oversized, 1), DisputeRequestTooLarge);
  });

  it('accepts video evidence uploaded by branch accounts without email addresses', async () => {
    const electionId = new mongoose.Types.ObjectId();
    const disputeId = new mongoose.Types.ObjectId();
    const reference = {
      evidenceId: new mongoose.Types.ObjectId(),
      fileName: 'evidence.mp4',
      mimeType: 'video/mp4',
      size: 100,
      sha256: 'a'.repeat(64),
    };
    await new ElectionDisputeEvidence({
      _id: reference.evidenceId, electionId, disputeId,
      uploadedById: 'branch-account', fileName: reference.fileName,
      mimeType: reference.mimeType, size: reference.size, sha256: reference.sha256,
      encryptedContent: Buffer.from('content'), contentIv: 'iv', contentAuthTag: 'tag',
    }).validate();
    await new ElectionDispute({
      _id: disputeId, electionId, filedByRole: 'branch_admin',
      branchName: 'North', workflowStage: 'branch_admin',
      title: 'Dispute title', category: 'voting', statement: 'A dispute statement.',
      evidence: [reference],
    }).validate();
  });
});
