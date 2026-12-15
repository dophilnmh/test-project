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
        className: '',
        identityNumber: '',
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

  it('accepts full-name and contact header aliases', () => {
    const voters = parseVoterCsv(
      'Full Name,Membership Number,Branch,Email Address,Phone Number\n' +
        'Jane Doe,M-1,Nairobi,jane@example.com,0712345678'
    );
    assert.equal(voters[0].name, 'Jane Doe');
    assert.equal(voters[0].membershipId, 'M-1');
    assert.equal(voters[0].phone, '0712345678');
  });

  it('rejects duplicate full names, email addresses, and phone numbers', () => {
    const duplicateRows = [
      [
        'Full Name,Member No,Branch,Email,Phone',
        'Jane Doe,M-1,Nairobi,jane1@example.com,0712345678',
        ' jane   doe ,M-2,Nairobi,jane2@example.com,0711111111',
      ],
      [
        'Full Name,Member No,Branch,Email,Phone',
        'Jane Doe,M-1,Nairobi,jane@example.com,0712345678',
        'John Doe,M-2,Nairobi,JANE@example.com,0711111111',
      ],
      [
        'Full Name,Member No,Branch,Email,Phone',
        'Jane Doe,M-1,Nairobi,jane1@example.com,0712 345 678',
        'John Doe,M-2,Nairobi,jane2@example.com,+254712345678',
      ],
    ];

    assert.throws(
      () => parseVoterCsv(duplicateRows[0].join('\n')),
      /Duplicate full name/
    );
    assert.throws(
      () => parseVoterCsv(duplicateRows[1].join('\n')),
      /Duplicate email address/
    );
    assert.throws(
      () => parseVoterCsv(duplicateRows[2].join('\n')),
      /Duplicate phone number/
    );
  });

  it('accepts admission numbers and classes without contact details', () => {
    const [voter] = parseVoterCsv(
      'Name,Admission No,Class,Email,Phone\nAvery Student,000123,Form 2,,'
    );

    assert.equal(voter.membershipId, '000123');
    assert.equal(voter.className, 'Form 2');
    assert.equal(voter.branch, 'Form 2');
    assert.equal(voter.email, '');
    assert.equal(voter.phone, '');
  });

  it('keeps an explicit branch while retaining the voter class', () => {
    const [voter] = parseVoterCsv(
      'Name,Member No,Branch,Class\nAvery Student,000123,North,Form 2'
    );

    assert.equal(voter.branch, 'North');
    assert.equal(voter.className, 'Form 2');
  });

  it('parses an identity number in place of class', () => {
    const [voter] = parseVoterCsv(
      'Name,Member No,Branch,Identity Number,Email,Phone\n' +
        'Avery Student,000123,North,ID-009,,'
    );

    assert.equal(voter.membershipId, '000123');
    assert.equal(voter.branch, 'North');
    assert.equal(voter.className, '');
    assert.equal(voter.identityNumber, 'ID-009');
  });
});
