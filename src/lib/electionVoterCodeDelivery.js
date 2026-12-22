import { isValidVoterPhone } from './electionVoterSession.js';

export async function deliverApprovedVoterCodes({
  voters,
  electionName,
  votingUrl,
  decryptCode,
  sendSms,
}) {
  let sent = 0;
  let skipped = 0;
  const failed = [];
  for (const voter of voters) {
    if (!isValidVoterPhone(voter.phone)) {
      skipped += 1;
      continue;
    }
    try {
      if (!voter.encryptedVotingCode) throw new Error('Voting code unavailable');
      const code = decryptCode(voter.encryptedVotingCode);
      const result = await sendSms({
        phone: voter.phone,
        message: `Hello ${voter.name}, your voting code for ${electionName} is ${code}. Vote here: ${votingUrl}. Keep your code private.`,
      });
      if (!result.ok) {
        throw new Error(
          typeof result.message === 'string' ? result.message : 'SMS delivery failed'
        );
      }
      sent += 1;
    } catch (error) {
      console.error(`Voting-code delivery failed for voter ${voter.membershipId}:`, error);
      failed.push(voter.membershipId);
    }
  }
  return { sent, skipped, failed };
}
