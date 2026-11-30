import ExcelJS from 'exceljs';
import { isValidVoterPhone } from '@/lib/electionVoterSession';

function cellText(cell) {
  return String(cell?.text || '').trim();
}

function normalizedHeader(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export async function parseVoterWorkbook(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 2) {
    throw new Error('The workbook must contain a header row and voter rows.');
  }

  const headers = new Map();
  sheet.getRow(1).eachCell((cell, column) => {
    const header = normalizedHeader(cellText(cell));
    if (header) headers.set(header, column);
  });

  const nameColumn = headers.get('name');
  const memberNumberColumn =
    headers.get('memberno') || headers.get('membershipno');
  const branchColumn = headers.get('branch');
  const emailColumn = headers.get('email') || headers.get('emailaddress');
  const phoneColumn = headers.get('phone') || headers.get('phonenumber');
  if (!nameColumn || !memberNumberColumn || !branchColumn) {
    throw new Error(
      'Required workbook headers are Name, Member No, and Branch. Email and Phone are optional columns.'
    );
  }

  const voters = [];
  const memberNumbers = new Set();
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const voter = {
      name: cellText(row.getCell(nameColumn)),
      membershipId: cellText(row.getCell(memberNumberColumn)),
      branch: cellText(row.getCell(branchColumn)),
      email: emailColumn ? cellText(row.getCell(emailColumn)).toLowerCase() : '',
      phone: phoneColumn ? cellText(row.getCell(phoneColumn)) : '',
    };
    if (
      !voter.name &&
      !voter.membershipId &&
      !voter.branch &&
      !voter.email &&
      !voter.phone
    ) {
      continue;
    }
    if (!voter.name || !voter.membershipId || !voter.branch) {
      throw new Error(
        `Row ${rowNumber} must include Name, Member No, and Branch.`
      );
    }
    if (voter.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(voter.email)) {
      throw new Error(`Row ${rowNumber} contains an invalid email address.`);
    }
    if (voter.phone && !isValidVoterPhone(voter.phone)) {
      throw new Error(`Row ${rowNumber} contains an invalid phone number.`);
    }
    const memberKey = voter.membershipId.toLowerCase();
    if (memberNumbers.has(memberKey)) {
      throw new Error(
        `Duplicate Member No "${voter.membershipId}" appears in the workbook.`
      );
    }
    memberNumbers.add(memberKey);
    voters.push(voter);
  }

  if (!voters.length) throw new Error('The workbook contains no voter records.');
  if (voters.length > 10000) {
    throw new Error('A workbook cannot contain more than 10,000 voters.');
  }
  return voters;
}
