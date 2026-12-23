/**
 * Every content-hashed data file (lib/data-file.ts): the glossary definitions and the palette
 * index that every page links, the library data its island loads on demand, the timeline's
 * events (with their sources) that the timeline island fetches once it starts, and the deferred
 * example payloads of each flow. Only hashed names may go under /data/: browsers keep these files
 * for good (public/_headers), and so does the service worker (scripts/sw/worker.js).
 */
import { getCollection } from 'astro:content';
import type { APIRoute, GetStaticPaths } from 'astro';
import { dataFiles } from '../../components/crosscut/lib/data-files';
import { siteDataFiles } from '../../lib/site-data-files';
import { flowPayloadFile } from '../../lib/flows/player-props';
import { timelinePage } from '../timeline/_data';
import type { DataFile } from '../../lib/data-file';

export const prerender = true;

export const getStaticPaths = (async () => {
  const site = await siteDataFiles();
  const flows = (await getCollection('flows')).map((e) => flowPayloadFile(e.data)).filter((f): f is DataFile => f !== null);
  const files = [site.glossary, site.searchIndex, ...(await dataFiles()), (await timelinePage()).file, ...flows];
  return files.map((f) => ({ params: { file: f.file }, props: { text: f.text } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response((props as { text: string }).text, {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
