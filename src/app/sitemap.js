import connect from '@/app/utils/db';
import BlogPost from '@/app/models/BlogPost';
import Event from '@/app/models/Event';
import VotingCampaign from '@/app/models/VotingCampaign';

const siteUrl = 'https://nimblypolls.com';

const publicPaths = [
  '/',
  '/nimblykit',
  '/about',
  '/blogs',
  '/competitions',
  '/competitions/past',
  '/contact',
  '/elections/public',
  '/elections/request',
  '/events',
  '/events/past',
  '/joinus',
  '/shop',
  '/terms',
  '/voting',
];

export const dynamic = 'force-dynamic';

export default async function sitemap() {
  await connect();
  const [posts, events, campaigns] = await Promise.all([
    BlogPost.find({ status: 'published' })
      .select('_id updatedAt publishedAt')
      .lean(),
    Event.find({ status: 'approved' })
      .select('_id eventType updatedAt publishedAt')
      .lean(),
    VotingCampaign.find({ status: { $in: ['live', 'ended'] } })
      .select('_id updatedAt')
      .lean(),
  ]);
  const lastModified = new Date();
  const staticEntries = publicPaths.map((path) => ({
    url: `${siteUrl}${path}`,
    lastModified,
    changeFrequency: path === '/' || path === '/nimblykit' ? 'weekly' : 'monthly',
    priority: path === '/' ? 1 : path === '/nimblykit' ? 0.9 : 0.6,
  }));

  const contentEntries = [
    ...posts.map((post) => ({
      url: `${siteUrl}/blogs/${post._id}`,
      lastModified: post.updatedAt || post.publishedAt || lastModified,
      changeFrequency: 'monthly',
      priority: 0.6,
    })),
    ...events.map((event) => {
      const path =
        event.eventType === 'competition' ? '/competitions' : '/events';
      return {
        url: `${siteUrl}${path}/${event._id}`,
        lastModified: event.updatedAt || event.publishedAt || lastModified,
        changeFrequency: 'weekly',
        priority: 0.7,
      };
    }),
    ...campaigns.map((campaign) => ({
      url: `${siteUrl}/voting/${campaign._id}`,
      lastModified: campaign.updatedAt || lastModified,
      changeFrequency: 'weekly',
      priority: 0.7,
    })),
  ];

  return [...staticEntries, ...contentEntries];
}
