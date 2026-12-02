#!/usr/bin/env node
/**
 * DyrakArmy GitHub receipt generator. Node.js >= 20, zero external packages.
 *
 * Usage:
 *   node scripts/generate.mjs           Fetch public GitHub metrics, render SVGs.
 *   node scripts/generate.mjs --offline Re-render using assets/data.json only.
 *
 * All figures come from the GitHub API. Missing/unavailable metrics are shown as
 * "--", never as fabricated zeroes. The GITHUB_TOKEN is never written to disk.
 */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'assets');
const CACHE = path.join(ASSETS, 'data.json');
const USER = process.env.RECEIPT_GITHUB_USER || 'biramentv-ux';
const BRAND = process.env.RECEIPT_BRAND || 'DYRAKARMY';
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
const OFFLINE = process.argv.includes('--offline');
const WIDTH = 460;
const HEIGHT = 620;
const esc = (x) => String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const dateUTC = (d) => d.toISOString().slice(0, 10);
const dateLabel = (iso) => iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '--.--.----';
const today = dateUTC(new Date());
const from = dateUTC(new Date(Date.now() - 6 * 86400_000));
const formatNumber = (n) => Number.isInteger(n) && n >= 0 ? n.toLocaleString('en-US') : '--';
const log = (msg) => process.stdout.write(`[receipt] ${msg}\n`);

async function getJSON(endpoint) {
  const url = new URL(endpoint, 'https://api.github.com');
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `github-profile-receipt-${USER}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (TOKEN) headers.Authorization = `Bearer ${TOKEN}`;
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(`GitHub API ${response.status} for ${url.pathname}`);
  return response.json();
}

async function countSearch(query, type = 'issues') {
  const url = `/search/${type}?per_page=1&q=${encodeURIComponent(`is:public ${query}`)}`;
  const value = (await getJSON(url)).total_count;
  if (!Number.isInteger(value) || value < 0) throw new Error('Invalid search result');
  return value;
}

async function fetchOwnedPublicRepos() {
  const repos = [];
  for (let page = 1; page <= 20; page++) {
    const chunk = await getJSON(`/users/${encodeURIComponent(USER)}/repos?type=owner&per_page=100&page=${page}`);
    if (!Array.isArray(chunk)) throw new Error('Invalid repositories result');
    repos.push(...chunk.filter((r) => !r.private && !r.fork));
    if (chunk.length < 100) break;
  }
  return repos;
}

async function cacheRead() {
  try { return JSON.parse(await readFile(CACHE, 'utf8')); }
  catch { return {}; }
}

async function collect() {
  const previous = await cacheRead();
  if (OFFLINE) return { ...previous, owner: USER, brand: BRAND };
  const data = {
    owner: USER,
    brand: BRAND,
    from,
    to: today,
    updatedAt: new Date().toISOString(),
    // These are populated only by successful requests. No false zeroes.
    metrics: {},
    source: 'GitHub REST API: public/indexed data',
  };
  const checks = [
    ['commits', () => countSearch(`author:${USER} committer-date:${from}..${today}`, 'commits')],
    ['prsMerged', () => countSearch(`is:pr author:${USER} is:merged merged:${from}..${today}`)],
    ['prsReviewed', () => countSearch(`is:pr reviewed-by:${USER} -author:${USER} updated:>=${from}`)],
    ['issuesClosed', () => countSearch(`is:issue author:${USER} is:closed closed:${from}..${today}`)],
    ['threadsActive', () => countSearch(`commenter:${USER} updated:>=${from}`)],
    ['repos', async () => {
      const all = await fetchOwnedPublicRepos();
      data.metrics.stars = all.reduce((n, repo) => n + (repo.stargazers_count || 0), 0);
      data.metrics.reposActive = all.filter((repo) => repo.name !== USER && repo.pushed_at?.slice(0, 10) >= from).length;
      return all.length;
    }],
  ];
  const results = await Promise.allSettled(checks.map(async ([key, fn]) => ({ key, value: await fn() })));
  for (let i = 0; i < results.length; i++) {
    const key = checks[i][0];
    if (results[i].status === 'fulfilled') {
      data.metrics[key] = results[i].value.value;
      log(`${key}: ${data.metrics[key]}`);
    } else {
      // Cache fallback only for persistent all-time values, never for a new daily window.
      if (['repos', 'stars'].includes(key) && Number.isInteger(previous.metrics?.[key]))
        data.metrics[key] = previous.metrics[key];
      else data.metrics[key] = null;
      log(`${key}: unavailable (${String(results[i].reason?.message || 'request failed')})`);
    }
  }
  if (data.metrics.stars == null && Number.isInteger(previous.metrics?.stars))
    data.metrics.stars = previous.metrics.stars;
  if (data.metrics.reposActive == null) data.metrics.reposActive = null;
  return data;
}

function paperOutline(w, h) {
  const a = [];
  for (let x = 0; x <= w; x += 10) {
    a.push([Math.min(w, x), 6], [Math.min(w, x + 5), 0]);
  }
  for (let x = w; x >= 0; x -= 10) {
    a.push([Math.max(0, x), h - 6], [Math.max(0, x - 5), h]);
  }
  return 'M' + a.map(([x, y]) => `${x},${y}`).join(' L') + ' Z';
}

function barcode(key, color) {
  // Decorative deterministic bars, not a payment or ticket barcode.
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  let output = '';
  let x = 78;
  const right = 382;
  while (x < right) {
    hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
    const bar = 1 + (hash % 4);
    const gap = 1 + ((hash >>> 5) % 3);
    output += `<rect x="${x}" y="529" width="${Math.min(bar, right - x)}" height="42" fill="${color}"/>`;
    x += bar + gap;
  }
  return output;
}

function renderReceipt(data, dark = false) {
  const c = dark
    ? { paper: '#dedacc', ink: '#292823', faded: '#69675d', border: '#a29d8f' }
    : { paper: '#ece9de', ink: '#36342f', faded: '#747168', border: '#d8d4c7' };
  const m = data.metrics || {};
  const label = `${data.brand || BRAND} code receipt for ${data.owner || USER}, ${data.from || from} to ${data.to || today}`;
  const t = (x, y, value, { size = 14, color = c.ink, weight = 400, anchor = 'start', tracking = 0 } = {}) =>
    `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" letter-spacing="${tracking}" xml:space="preserve">${esc(value)}</text>`;
  const line = (y) => `<line x1="44" x2="416" y1="${y}" y2="${y}" stroke="${c.ink}" stroke-width="1" stroke-dasharray="5 3"/>`;
  const row = (y, title, value, emphasis = false) =>
    t(44, y, title, { size: 13.6, weight: emphasis ? 700 : 400 }) +
    t(416, y, value, { size: 13.6, anchor: 'end', weight: emphasis ? 700 : 400 });
  const items = [
    ['COMMITS', formatNumber(m.commits)],
    ['PRS MERGED (MINE)', formatNumber(m.prsMerged)],
    ['PRS REVIEWED*', formatNumber(m.prsReviewed)],
    ['ISSUES CLOSED (MINE)', formatNumber(m.issuesClosed)],
    ['THREADS ACTIVE*', formatNumber(m.threadsActive)],
    ['PUBLIC REPOS (TOTAL)', formatNumber(m.repos)],
    ['STARS (ALL TIME)', formatNumber(m.stars)],
  ];
  let svg = `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="${esc(label)}">` +
    `<title>${esc(label)}</title><desc>GitHub activity for the past seven UTC calendar days. Dashes mean unavailable. Asterisk means approximate search activity, not an exact review/comment timestamp.</desc>` +
    `<path d="${paperOutline(WIDTH, HEIGHT)}" fill="${c.paper}" stroke="${c.border}" stroke-width="1"/>` +
    `<g font-family="'DejaVu Sans Mono', Consolas, Menlo, Monaco, monospace">` +
    t(WIDTH/2, 51, `${data.brand || BRAND}'S DEV & CODE`, { anchor: 'middle', size: 15, weight: 700, tracking: -.18 }) +
    t(WIDTH/2, 72, 'Bulgaria  /  AI + DJ + GAMES', { anchor: 'middle', size: 13.4, color: c.faded }) +
    t(WIDTH/2, 94, `${dateLabel(data.from || from)} - ${dateLabel(data.to || today)}`, { anchor: 'middle', size: 13.6, color: c.faded }) +
    line(111) +
    t(44, 131, 'ITEM', { color: c.faded, size: 13.3 }) +
    t(416, 131, 'QTY', { color: c.faded, size: 13.3, anchor:'end' });
  for (let i = 0; i < items.length; i++) svg += row(155 + i * 22, items[i][0], items[i][1]);
  svg += line(312) +
    row(338, 'RECEIPT GENERATOR', '0.00 EUR') +
    row(361, 'PAYWALL / TRACKERS', 'NONE') +
    row(384, 'CLOSED-SOURCE FEE', '0.00 EUR') +
    line(403) +
    row(429, 'TOTAL', '0.00 EUR', true) +
    t(44, 452, 'PAID WITH', { color:c.faded, size: 13.1 }) +
    t(416, 452, 'C++ + RUST + COFFEE', { color:c.faded, size: 13.1, anchor:'end' }) +
    t(WIDTH/2, 486, 'BUILD. BREAK. DEBUG. REPEAT.', { anchor:'middle', size: 13.7, color:c.faded }) +
    t(WIDTH/2, 506, '* search-based activity, not exact event count', { anchor:'middle', size: 10.1, color:c.faded }) +
    barcode(`${data.owner || USER}:${data.to || today}`, c.ink) +
    t(WIDTH/2, 591, `github.com/${data.owner || USER}  #${(data.to || today).replaceAll('-', '')}`, { anchor:'middle', size:11.2, color:c.faded }) +
    '</g></svg>\n';
  return svg;
}

await mkdir(ASSETS, { recursive: true });
const data = await collect();
const light = renderReceipt(data, false);
const dark = renderReceipt(data, true);
await Promise.all([
  writeFile(path.join(ASSETS, 'receipt-light.svg'), light),
  writeFile(path.join(ASSETS, 'receipt-dark.svg'), dark),
  ...(OFFLINE ? [] : [writeFile(CACHE, JSON.stringify(data, null, 2) + '\n')]),
]);
log(`SVG generated (${Math.ceil(Buffer.byteLength(light)/1024)} KiB); mode: ${OFFLINE ? 'offline' : 'live'}`);
