import ExcelJS from 'exceljs';
import {
  isValidVoterPhone,
  normalizeVoterName,
  normalizeVoterPhone,
} from './electionVoterSession.js';

function cellText(cell) {
  return String(cell?.text || '').trim();
}

function normalizedHeader(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function validateVoterRows(headerValues, dataRows) {
  if (!headerValues?.length || !dataRows?.length) {
    throw new Error('The workbook must contain a header row and voter rows.');
  }

  const headers = new Map();
  headerValues.forEach((value, index) => {
    const header = normalizedHeader(value);
    if (header) headers.set(header, index);
  });

  const firstHeader = (...names) =>
    names.map((name) => headers.get(name)).find((index) => index !== undefined);
  const nameColumn = firstHeader(
    'name',
    'fullname',
    'fullnames',
    'votername',
    'votersname',
    'votersfullname'
  );
  const memberNumberColumn = firstHeader(
    'memberno',
    'membernumber',
    'membershipno',
    'membershipnumber',
    'membershipid',
    'memberid',
    'admissionno',
    'admissionnumber'
  );
  const branchColumn = firstHeader('branch', 'branchname');
  const classColumn = firstHeader('class', 'classname', 'grade', 'form');
  const identityNumberColumn = firstHeader(
    'identitynumber',
    'idnumber',
    'nationalid',
    'nationalidnumber'
  );
  const emailColumn = firstHeader(
    'email',
    'emailaddress',
    'emailaddr',
    'emailid'
  );
  const phoneColumn = firstHeader(
    'phone',
    'phonenumber',
    'mobile',
    'mobilenumber',
    'mobilephone',
    'mobileno',
    'cellphone',
    'cellnumber',
    'contactnumber',
    'telephone'
  );
  if (
    nameColumn === undefined ||
    memberNumberColumn === undefined ||
    (branchColumn === undefined && classColumn === undefined)
  ) {
    throw new Error(
      'Required workbook headers are Name and Member No, plus Branch or Class. Email and Phone are optional columns.'
    );
  }

  const voters = [];
  const memberNumbers = new Set();
  const names = new Map();
  const emails = new Map();
  const phones = new Map();
  for (let index = 0; index < dataRows.length; index += 1) {
    const row = dataRows[index];
    const rowNumber = index + 2;
    const voter = {
      name: String(row[nameColumn] || '').trim(),
      membershipId: String(row[memberNumberColumn] || '').trim(),
      branch: String(row[branchColumn] || '').trim(),
      className:
        classColumn === undefined ? '' : String(row[classColumn] || '').trim(),
      identityNumber:
        identityNumberColumn === undefined
          ? ''
          : String(row[identityNumberColumn] || '').trim(),
      email:
        emailColumn === undefined
          ? ''
          : String(row[emailColumn] || '').trim().toLowerCase(),
      phone:
        phoneColumn === undefined ? '' : String(row[phoneColumn] || '').trim(),
    };
    if (
      !voter.name &&
      !voter.membershipId &&
      !voter.branch &&
      !voter.className &&
      !voter.identityNumber &&
      !voter.email &&
      !voter.phone
    ) {
      continue;
    }
    if (!voter.branch && voter.className) {
      voter.branch = voter.className;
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

    const nameKey = normalizeVoterName(voter.name);
    if (names.has(nameKey)) {
      throw new Error(
        `Duplicate full name "${voter.name}" appears in rows ${names.get(nameKey)} and ${rowNumber}.`
      );
    }
    names.set(nameKey, rowNumber);

    const memberKey = voter.membershipId.toLowerCase();
    if (memberNumbers.has(memberKey)) {
      throw new Error(
        `Duplicate Member No "${voter.membershipId}" appears in the workbook.`
      );
    }
    memberNumbers.add(memberKey);

    if (voter.email) {
      const emailKey = voter.email.toLowerCase();
      if (emails.has(emailKey)) {
        throw new Error(
          `Duplicate email address "${voter.email}" appears in rows ${emails.get(emailKey)} and ${rowNumber}.`
        );
      }
      emails.set(emailKey, rowNumber);
    }

    if (voter.phone) {
      const phoneDigits = normalizeVoterPhone(voter.phone);
      const phoneKey =
        phoneDigits.length === 10 && phoneDigits.startsWith('0')
          ? `254${phoneDigits.slice(1)}`
          : phoneDigits;
      if (phones.has(phoneKey)) {
        throw new Error(
          `Duplicate phone number "${voter.phone}" appears in rows ${phones.get(phoneKey)} and ${rowNumber}.`
        );
      }
      phones.set(phoneKey, rowNumber);
    }

    voters.push(voter);
  }

  if (!voters.length) throw new Error('The workbook contains no voter records.');
  if (voters.length > 10000) {
    throw new Error('A workbook cannot contain more than 10,000 voters.');
  }
  return voters;
}

export async function parseVoterWorkbook(buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 2) {
    throw new Error('The workbook must contain a header row and voter rows.');
  }
  const header = [];
  sheet.getRow(1).eachCell((cell, column) => {
    header[column - 1] = cellText(cell);
  });
  const rows = [];
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const values = [];
    sheet.getRow(rowNumber).eachCell((cell, column) => {
      values[column - 1] = cellText(cell);
    });
    rows.push(values);
  }
  return validateVoterRows(header, rows);
}

export function parseVoterCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  const csv = String(text || '').replace(/^\uFEFF/, '');

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];
    if (character === '"') {
      if (quoted && csv[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      row.push(value);
      value = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && csv[index + 1] === '\n') index += 1;
      row.push(value);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      value = '';
    } else {
      value += character;
    }
  }
  if (quoted) throw new Error('The CSV file contains an unclosed quoted field.');
  row.push(value);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return validateVoterRows(rows[0], rows.slice(1));
}
