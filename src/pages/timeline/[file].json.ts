/**
 * The timeline's event data (/timeline/timeline-events.<hash>.json): every event with its sources, fetched by the
 * timeline island once it starts. See ./_data.ts.
 */
import type { APIRoute, GetStaticPaths } from 'astro';
import { timelinePage } from './_data';

export const prerender = true;

export const getStaticPaths = (async () => {
  const { file } = await timelinePage();
  return [{ params: { file: file.file }, props: { text: file.text } }];
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response((props as { text: string }).text, {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
