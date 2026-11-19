import VoterBallot from './voter-ballot';

export default async function VoterBallotPage({ params }) {
  const { id } = await params;
  return <VoterBallot electionId={id} />;
}
