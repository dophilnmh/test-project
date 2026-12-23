import VoterBallot from '../vote/voter-ballot';

export const metadata = {
  title: 'Physical booth voting',
  robots: { index: false, follow: false },
};

export default async function BoothVotingPage({ params }) {
  const { id } = await params;
  return <VoterBallot electionId={id} boothOnly />;
}
