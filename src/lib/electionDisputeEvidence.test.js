import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decryptDisputeEvidence,
  encryptDisputeEvidence,
} from './electionDisputeEvidence.js';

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
});
