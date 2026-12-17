export default function robots() {
  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/elections/public',
          '/elections/request',
          '/organizer/register',
        ],
        disallow: [
          '/admin',
          '/dashboard',
          '/elections/',
          '/organizer/',
          '/member/',
          '/finance/',
          '/login',
          '/register',
          '/reset-password',
          '/forgot-password',
        ],
      },
    ],
    sitemap: 'https://nimblypolls.com/sitemap.xml',
    host: 'https://nimblypolls.com',
  };
}
