// The pages search engines are told about: the list of works, the About page, and the page of every listed work.
// Unlisted and hidden works are not named here, and neither is the lobby, which asks not to be indexed.
// vite.config.ts writes it into the build, and verify-dist.mjs checks that the build holds exactly this.
export const SITE = 'https://pirafu2411.pages.dev';

/** @param {{ projects: { id: string, visibility: string }[] }} catalog */
export function sitemapOf(catalog) {
  const paths = ['/', '/about', ...catalog.projects.filter((project) => project.visibility === 'public').map((project) => `/projects/${project.id}`)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((path) => `  <url><loc>${SITE}${path}</loc></url>\n`).join('')}</urlset>\n`;
}
