import bcrypt from 'bcryptjs';
import User from '@/app/models/User';
import {
  decryptElectionSecret,
  encryptElectionSecret,
  fingerprintElectionSecret,
  generateNumericCode,
} from '@/lib/electionSecurity';

const ACCOUNT_TYPES = [
  { role: 'branch_admin', label: 'admin', usernameSuffix: 'Admin' },
  {
    role: 'branch_observer',
    label: 'observer1',
    observerNumber: 1,
    usernameSuffix: 'Observer1',
  },
  {
    role: 'branch_observer',
    label: 'observer2',
    observerNumber: 2,
    usernameSuffix: 'Observer2',
  },
];

function branchUsername(branchName, suffix) {
  const prefix = String(branchName)
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9._-]/g, '');
  if (!prefix) throw new Error('Branch name cannot be used to create usernames.');
  return `${prefix}-${suffix}`;
}

async function availableUsername(branchName, suffix, electionId) {
  const base = branchUsername(branchName, suffix);
  const suffixes = ['', `-${String(electionId).slice(-6)}`];

  for (const extra of suffixes) {
    const candidate = `${base}${extra}`;
    if (!(await User.exists({ username: candidate }))) return candidate;
  }

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = `${base}-${generateNumericCode(4)}`;
    if (!(await User.exists({ username: candidate }))) return candidate;
  }
  throw new Error(`Unable to generate a unique username for ${branchName}.`);
}

async function uniqueSixDigitCode(reservedCodes) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const code = generateNumericCode(6);
    const fingerprint = fingerprintElectionSecret(code);
    if (
      !reservedCodes.has(fingerprint) &&
      !(await User.exists({ loginCodeFingerprint: fingerprint }))
    ) {
      reservedCodes.add(fingerprint);
      return { code, fingerprint };
    }
  }
  throw new Error('Unable to allocate unique branch login codes.');
}

export async function provisionBranchAccounts(election, branches) {
  const accounts = [];
  const reservedCodes = new Set();

  for (const branchName of branches) {
    for (const type of ACCOUNT_TYPES) {
      let account = await User.findOne({
        electionId: election._id,
        branchName,
        branchRoleLabel: type.label,
      }).select('+encryptedLoginCode +loginCodeFingerprint');

      if (!account) {
        const { code, fingerprint } = await uniqueSixDigitCode(reservedCodes);
        const username = await availableUsername(
          branchName,
          type.usernameSuffix,
          election._id
        );
        const name = `${branchName} ${type.usernameSuffix}`;
        account = await User.create({
          firstName: String(branchName).trim(),
          lastName: type.usernameSuffix,
          name,
          username,
          password: await bcrypt.hash(code, 10),
          role: type.role,
          status: 'Active',
          registeredByAdmin: true,
          electionId: election._id,
          branchName,
          branchRoleLabel: type.label,
          branchObserverNumber: type.observerNumber || null,
          encryptedLoginCode: encryptElectionSecret(code),
          loginCodeFingerprint: fingerprint,
        });
      } else if (!account.encryptedLoginCode) {
        const { code, fingerprint } = await uniqueSixDigitCode(reservedCodes);
        account.password = await bcrypt.hash(code, 10);
        account.encryptedLoginCode = encryptElectionSecret(code);
        account.loginCodeFingerprint = fingerprint;
        await account.save();
      }

      const code = decryptElectionSecret(account.encryptedLoginCode);
      accounts.push({
        username: account.username,
        loginCode: code,
        branchName: account.branchName,
        role: account.branchRoleLabel,
      });
    }
  }

  return accounts;
}

export async function provisionVoterCode(reservedCodes) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const code = generateNumericCode(8);
    const fingerprint = fingerprintElectionSecret(code);
    if (!reservedCodes.has(fingerprint)) {
      reservedCodes.add(fingerprint);
      return {
        code,
        fingerprint,
        hash: await bcrypt.hash(code, 10),
        encryptedCode: encryptElectionSecret(code),
      };
    }
  }
  throw new Error('Unable to allocate unique voter codes.');
}
