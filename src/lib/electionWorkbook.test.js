import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseVoterCsv } from './electionWorkbook.js';

describe('parseVoterCsv', () => {
  it('parses quoted commas and validates voter rows', () => {
    const voters = parseVoterCsv(
      'Name,Member No,Branch,Email,Phone\r\n"Jane, A. Doe",M-1,Nairobi,jane@example.com,0712345678'
    );
    assert.deepEqual(voters, [
      {
        name: 'Jane, A. Doe',
        membershipId: 'M-1',
        branch: 'Nairobi',
        email: 'jane@example.com',
        phone: '0712345678',
      },
    ]);
  });

  it('rejects duplicate member numbers and malformed quoted rows', () => {
    assert.throws(
      () =>
        parseVoterCsv(
          'Name,Member No,Branch\nA,M-1,Nairobi\nB,m-1,Mombasa'
        ),
      /Duplicate Member No/
    );
    assert.throws(
      () => parseVoterCsv('Name,Member No,Branch\n"A,M-1,Nairobi'),
      /unclosed quoted field/
    );
  });
});
