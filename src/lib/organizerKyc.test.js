import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decryptKycDocument,
  decryptKycValue,
  detectKycDocumentType,
  encryptKycDocument,
  encryptKycValue,
  maskedKycIdNumber,
} from './organizerKyc.js';

describe('organizer KYC data protection', () => {
  it('encrypts and decrypts identity values and uploaded documents', () => {
    const previousSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = 'test-secret-for-organizer-kyc';
    try {
      const idNumber = 'AB123456';
      const document = Buffer.from('%PDF-1.7 private-id-document');
      const encryptedDocument = encryptKycDocument(document);

      assert.notEqual(encryptKycValue(idNumber), idNumber);
      assert.equal(decryptKycValue(encryptKycValue(idNumber)), idNumber);
      assert.deepEqual(decryptKycDocument(encryptedDocument), document);
    } finally {
      if (previousSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = previousSecret;
    }
  });

  it('detects supported identity document formats from file signatures', () => {
    assert.equal(
      detectKycDocumentType(Buffer.from('%PDF-1.7')),
      'application/pdf'
    );
    assert.equal(
      detectKycDocumentType(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      ),
      'image/png'
    );
    assert.equal(
      detectKycDocumentType(Buffer.from([0xff, 0xd8, 0xff, 0x00])),
      'image/jpeg'
    );
    assert.equal(detectKycDocumentType(Buffer.from('not an identity file')), '');
  });

  it('masks identity numbers except for the final four characters', () => {
    assert.equal(maskedKycIdNumber('AB123456'), '****3456');
    assert.equal(maskedKycIdNumber('1234'), '****');
  });
});
