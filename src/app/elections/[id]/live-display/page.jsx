import LiveDisplay from './screen';

export const metadata = {
  title: 'Election Live Display',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function LiveDisplayPage({ params }) {
  const { id } = await params;
  return <LiveDisplay key={id} electionId={id} />;
}
