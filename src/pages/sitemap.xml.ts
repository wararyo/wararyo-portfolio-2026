// sitemap。Publicだけに置く（Privateのビルドでは scripts/build.ts が消し、検査で無いことを確かめる）
import type { APIRoute } from 'astro';
import { CONTACT_PATH } from '../lib/contact.ts';
import { getSiteData } from '../lib/site-data.ts';
import { workPath } from '../lib/works.ts';

export const GET: APIRoute = async ({ site }) => {
  const { works } = await getSiteData();
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const urls = ['/', CONTACT_PATH, ...works.map(workPath)].map((p) => new URL(`${base}${p}`, site).href);
  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n') +
    '\n</urlset>\n';
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
