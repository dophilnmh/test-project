import PublicElectionResults from './public-results';

export const dynamic = 'force-dynamic';

export default async function PublicResultsPage({ params }) {
  const { id } = await params;
  return <PublicElectionResults electionId={id} />;
}
