/**
 * The content-hashed files that a text of the build names. HTML and CSS name them by address
 * ("/_astro/app.ab12cd34.js", "/data/library.0a1b2c3d4e5f.json", also inside the JSON of an island's properties); a
 * script also names its neighbors in /_astro/ as "./chunk.ab12cd34.js" or "_astro/chunk.ab12cd34.js". Only names with a
 * hash count, so a file name in a code sample is not taken for one.
 *
 * scripts/build-sw.ts checks every page of a build with this function and copies its text into the service worker,
 * which follows the names from a page to everything that page needs.
 *
 * @param {string} text
 * @param {boolean} [script] the text is JavaScript
 * @returns {string[]}
 */
export function references(text, script = false) {
  const found = new Set(text.match(/\/_astro\/[\w.@~-]+\.[\w-]{8}\.(?:js|css|svg|woff2)\b|\/data\/[\w-]+\.[0-9a-f]{12}\.json\b/g));
  if (script) {
    for (const [, name] of text.matchAll(/["'`](?:\.\/|_astro\/)([\w.@~-]+\.[\w-]{8}\.(?:js|css|svg|woff2))["'`]/g)) found.add(`/_astro/${name}`);
  }
  return [...found];
}
