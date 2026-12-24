// Adds <link rel="modulepreload"> for every module the pages import statically, so the browser fetches them side by
// side rather than one level of imports after the other. Run on a built copy of the site (tools/build-site.sh), never
// on the source. Worker modules and import() are left alone: they are not wanted at the start.
// usage: node tools/preload.mjs <site folder>

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { pathToFileURL } from 'node:url';

const PAGES = ['index.html', 'isometric.html'];

/** The relative modules that the source imports (or re-exports from) statically. */
export function staticImports(source) {
  // A statement starts a line or follows another one; that leaves out comments, strings in passing and import().
  const statement = /(?:^|[;}])[ \t]*(?:import|export)(?![\w$(.])(?:[\w$*{},\s]*?\bfrom(?![\w$]))?[ \t]*(["'])(\.{1,2}\/[^"'\n]+)\1/gm;
  return [...source.matchAll(statement)].map((m) => m[2]);
}

/**
 * The modules a page needs at the start, besides the script it names itself (the browser sees that one at once).
 * @param {string} site folder @param {string} page file name of the page @returns {string[]} paths from the folder
 */
export function modulesOf(site, page) {
  const html = readFileSync(join(site, page), 'utf8');
  const entries = [...html.matchAll(/<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/g)].map((m) => posix.normalize(m[1]));
  const found = new Set(entries);
  for (const path of found) { // a Set being added to is walked to its new end
    for (const spec of staticImports(readFileSync(join(site, path), 'utf8'))) found.add(posix.join(posix.dirname(path), spec));
  }
  return [...found].filter((path) => !entries.includes(path));
}

/** Writes the links into each page that the site has. Returns how many went into each. */
export function addPreloads(site) {
  const counts = {};
  for (const page of PAGES) {
    const file = join(site, page);
    if (!existsSync(file)) continue;
    const links = modulesOf(site, page).map((path) => `  <link rel="modulepreload" href="${path}">\n`);
    const html = readFileSync(file, 'utf8');
    if (!html.includes('</head>')) throw new Error(`${page} has no </head>`);
    writeFileSync(file, html.replace('</head>', () => `${links.join('')}</head>`));
    counts[page] = links.length;
  }
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = process.argv[2];
  if (!site) throw new Error('usage: node tools/preload.mjs <site folder>');
  console.log('Module preloads:', Object.entries(addPreloads(site)).map(([page, n]) => `${page} ${n}`).join(', '));
}
