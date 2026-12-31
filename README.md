# NimblyPolls

NimblyPolls is a Next.js platform for organizing events, elections,
competitions, voting, ticket sales, memberships, payments, and administrator
workflows.

## Features

- Public event, competition, election, blog, and shop experiences
- Voter and member registration
- Voting campaigns and election results
- Event ticketing and referrals
- M-Pesa and Paystack checkout integrations
- Organizer registration and approval workflows
- Admin and super-admin dashboards
- Email and SMS notifications

Election ballots record each vote or skip in post order. Voters can browse
previous or upcoming posts, but must complete earlier posts before voting on a
later one. Candidate and voter registration close when the election starts.

Election managers can use `/elections/dashboard` to see participation and
candidate application summaries for their accessible elections. The election
workspace groups controls, voters, candidates, and reports into tabs; results
remain subject to the existing close and payment requirements.
Election schedules are entered and displayed in East Africa Time (EAT, UTC+3)
regardless of the user's or server's timezone. Existing stored times remain
unchanged.

The big-screen display shows the election name, a red LIVE indicator and the
provided audio notification every minute while voting is open. If the browser
blocks audio, select Enable sound on the display.
Leading candidates are identified during voting. Once the election is closed,
the display automatically switches to final ranked results for every configured
position, including tied leaders. The final statistics count candidate votes
across positions; turnout is the percentage of registered voters who submitted
a vote or abstention, so it is not calculated from the candidate-vote total.
All configured positions fit across the live and final leaderboards without
horizontal paging. Long final candidate lists scroll automatically; hover or
focus a list to pause. Candidate lists can also be scrolled vertically.
Reduced-motion preferences disable automatic vertical scrolling. Branch links
remain scoped to their branch.

New results PDFs show the recorded opening and closing times in EAT. Existing
PDF versions remain unchanged; generate a new version to include these times.
Missing historical times are shown as not recorded.

Disputes may include up to three encrypted JPEG, PNG, PDF, or MP4 files, with
an 8 MB total limit. Documents are limited to 4 MB each; MP4 videos are limited
to 2 MB and 30 seconds. Access follows the dispute forwarding workflow.

The election audit records named voter participation separately from anonymous
ballot responses. The timestamps can still allow participation to be correlated
with ballot records, so this is not a guarantee of ballot secrecy. Existing
anonymous vote entries cannot be retroactively attributed to voters.
Names shown for older entries may be looked up from current account or voter
records and are not part of those entries' original integrity hashes.

For physical voting, a branch administrator verifies each voter and shares the
displayed booth link and one-time code. The voter enters the checked admission
number, name, class, and code on a private device. Codes expire after one hour;
issuing another voter's code does not invalidate existing voters' codes.
Election time requests appear on the Super Admin dashboard and can be reviewed
under Election Hosting. M-Pesa hosting payments are marked paid only after
provider verification; the payment page resumes checking pending attempts
after a refresh. If a callback cannot be verified immediately, keep the payment
page open or return later so it can retry the provider status query.

- Cloudinary image and media uploads

## Tech Stack

- Next.js 16
- React 18
- MongoDB with Mongoose
- NextAuth
- Tailwind CSS
- Cloudinary
- M-Pesa and Paystack
- Nodemailer and SMS provider integration

## Prerequisites

- Node.js 18.18 or newer
- npm
- A MongoDB database
- Accounts and API credentials for the integrations you plan to use

## Local Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create a `.env.local` file in the project root. Use `.env.local.example`
   or the variable list below if an example file is not available.

3. Add the required values described below, then replace every placeholder
   with a real local or test credential.

4. Start the development server:

   ```bash
   npm run dev
   ```

5. Open [http://localhost:3000](http://localhost:3000).

## Environment Variables

The application uses environment variables for database access,
authentication, payments, media uploads, and notifications. Keep secrets only
in `.env.local` or your deployment provider; never commit them to source
control.

| Category | Variables |
| --- | --- |
| Database | `MONGODB_URI`, `MONGODB_URL`, `MONGO_DNS_SERVERS` |
| Authentication | `AUTH_SECRET`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `JWT_SECRET`, `ADMIN_CREATION_SECRET`, `SUPERADMIN_SECRET_WORD` |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| M-Pesa | `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_PASSKEY`, `MPESA_SHORTCODE`, `MPESA_TILL_NUMBER`, `MPESA_STK_TRANSACTION_TYPE`, `MPESA_BASE_URL`, `MPESA_CALLBACK_URL`, `MPESA_ENV` |
| Paystack | `PAYSTACK_SECRET_KEY` |
| Email | `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM`, `BACKUP_EMAIL_TO`, `CONTACT_INBOX_EMAIL` |
| SMS | `API_KEY`, `PARTNER_ID`, `SENDERID` |
| Application | `PUBLIC_APP_URL`, `NODE_ENV`, `MERCH_PLATFORM_COMMISSION_PERCENT`, `VOTING_PLATFORM_COMMISSION_PERCENT` |

For M-Pesa, set `MPESA_BASE_URL` to `https://api.safaricom.co.ke` for live
transactions or `https://sandbox.safaricom.co.ke` for sandbox transactions.
This is the Safaricom API origin, not your application's callback URL.
`MPESA_CALLBACK_URL` must be the publicly reachable HTTPS callback route.
Check the deployment provider's environment settings and redeploy after changes.

Use strong, unique values for authentication secrets. For production, store
credentials in the hosting provider's secret manager and configure the public
application URL and callback URLs to match the deployed domain.

The login page reports whether an account is missing, locked, or suspended.
This helps users troubleshoot, but also allows account enumeration.

On sign-in, the browser requests permission to share device coordinates for
login audit records. If permission is denied or location is unavailable, sign-in
continues and the location is recorded as unavailable. Coordinates and their
accuracy are device-reported and can be inaccurate or manipulated; location
requires a secure browser context (HTTPS or localhost). Existing records are
not changed.

> [!IMPORTANT]
> If credentials were previously committed or shared, rotate the MongoDB,
> authentication, payment, Cloudinary, email, and SMS secrets before deploying.

## Available Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local development server |
| `npm run build` | Create a production build |
| `npm run start` | Run the production build |
| `npm run lint` | Run ESLint |

The optional SMTP connectivity check can be run with:

```bash
node scripts/check-smtp.js
```

## Project Structure

- `src/app` - Pages, layouts, API routes, and server actions
- `src/components` - Shared UI and feature components
- `src/lib` - Application utilities and integrations
- `src/app/models` - Mongoose models
- `public` - Static assets
- `scripts` - Operational and diagnostic scripts

## Deployment

The project can be deployed to Vercel or another Next.js-compatible host.
Configure all required environment variables in the hosting provider, provide
a reachable public URL, and ensure M-Pesa and Paystack callback URLs point to
the deployed API routes.
