const description =
  'NimblyKit by NimblyPolls runs secure online elections in Kenya. SMS OTP voting, voter register cleaning, branch observers, mock test, audit log & certified results for SACCOs, schools, universities, churches, companies & NGOs.';

const softwareApplicationSchema = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'NimblyKit',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Web',
  description,
  url: 'https://nimblypolls.com/nimblykit',
  creator: {
    '@type': 'Organization',
    name: 'NimblyPolls',
    url: 'https://nimblypolls.com',
  },
  offers: {
    '@type': 'Offer',
    price: '45000',
    priceCurrency: 'KES',
    availability: 'https://schema.org/InStock',
  },
  areaServed: {
    '@type': 'Country',
    name: 'Kenya',
  },
};

export const metadata = {
  title:
    'NimblyKit - Secure Online Elections for SACCOs, Schools, Universities & Churches in Kenya | By NimblyPolls',
  description,
  alternates: {
    canonical: 'https://nimblypolls.com/nimblykit',
  },
  openGraph: {
    title:
      'NimblyKit - Secure Online Elections for SACCOs, Schools, Universities & Churches in Kenya | By NimblyPolls',
    description,
    url: 'https://nimblypolls.com/nimblykit',
    siteName: 'NimblyPolls',
    type: 'website',
    images: ['/logo.jpeg'],
  },
};

export default function NimblyKitPage() {
  const schemaJson = JSON.stringify(softwareApplicationSchema).replace(
    /</g,
    '\\u003c'
  );

  return (
    <main className="mx-auto max-w-5xl space-y-12 px-4 py-12 sm:px-6 lg:py-20">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: schemaJson }}
      />
      <header className="space-y-5">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-primary">
          NimblyPolls Election Platform
        </p>
        <h1 className="text-4xl font-bold leading-tight text-foreground md:text-5xl">
          NimblyKit - Secure Online Elections in Kenya
        </h1>
        <p className="max-w-3xl text-lg leading-relaxed text-muted-foreground">
          NimblyKit helps Kenyan organisations plan and run online elections,
          manage voter registers, support branch observers, and publish
          accountable results.
        </p>
      </header>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold">
          How NimblyKit Works Like IEBC But Online
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          Configure election dates, candidates, posts and voter eligibility.
          Voters receive secure access instructions, cast ballots online, and
          election teams can monitor participation while keeping ballot
          selections anonymous. Review the final results after voting closes.
        </p>
      </section>

      <section className="grid gap-6 rounded-2xl border border-border bg-card/80 p-6 sm:grid-cols-2">
        <div>
          <h2 className="text-xl font-bold">Software app pricing</h2>
          <p className="mt-2 text-muted-foreground">
            NimblyKit software app: <strong>KES 45,000</strong>. Contact us to
            confirm what setup and support your election requires.
          </p>
        </div>
        <div>
          <h2 className="text-xl font-bold">Talk to NimblyPolls</h2>
          <p className="mt-2 text-muted-foreground">
            <a className="text-primary underline" href="mailto:Info@nimblypolls.com">
              Info@nimblypolls.com
            </a>
            {' · '}
            <a className="text-primary underline" href="tel:+254759673053">
              +254 759 673 053
            </a>
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            West End Towers, Waiyaki Way, Nairobi; Mega Plaza, Oginga Odinga
            Street, Kisumu.
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold">
          NimblyKit for SACCOs, Schools, Universities & Churches in Kenya
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          NimblyKit supports elections for SACCOs, schools, universities,
          churches, companies and NGOs. Organisers can prepare a voter register,
          configure election posts, and coordinate branch-level election
          oversight.
        </p>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-bold">
          Why Choose NimblyKit Over VotersWall?
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          NimblyKit brings election setup, voter participation, branch
          monitoring and audit records together in NimblyPolls. Contact the
          NimblyPolls team to discuss your organisation&apos;s election
          requirements and pricing.
        </p>
      </section>
    </main>
  );
}
