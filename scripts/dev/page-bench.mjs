#!/usr/bin/env node
/* global console, process, window, document, performance, MutationObserver, requestAnimationFrame */
// Page-load benchmark (#3254): opens the mock-backed app with a synthetic book of N hours (`?mockBookHours=N`, fixtures/bookSize.ts) and
// times every page in the navigation, cold (a fresh browser context loading the page's URL) and warm (a click on the navigation from
// another page in a loaded app, the narrator's flow). Per page it reports:
//   first    ms from the start until the page's main region first changes (route render began)
//   usable   ms until no host call is in flight and the page's DOM has been still for 200 ms (the quiet window itself is not counted)
//   calls    host calls made, with the slowest one's name and ms, and the answers' total JSON size in KB
//   heap     JS heap in MB after a forced GC
//   nodes    DOM nodes in the page
// Each cell is the median of --runs runs (default 5). Usage:
//   node scripts/dev/page-bench.mjs [--hours 1,5,17,40] [--runs 5] [--pages Production,Script] [--out table.md] [--json out.json]
// --launch measures the launch of one page instead (the Production page by default, `--path /booth` for another): per size in --hours and DAW link in --latency
// (`0ms,3s,10s,stall-recover`, the mock's `?mockDawLatency=`), the host calls made until the page settles (or --cap seconds, 30), their answers' KB, the time of
// the first chapter row (first paint), of the Rec. cells all filled (`rec`) and of the last answer, cold (empty browser storage) and with --relaunch the second
// launch of a project (a visit on a fast link first, then a new page on the slow one). --tracks gives the book a REAPER project of 100 takes a chapter
// (`?mockBookTracks=1`, fixtures/bookSize.ts); without it the tracks answers are the five-track Alice project at every size (#4303).
// Build first: `pnpm --dir src/studio/ui run build:mock`. Serves node_modules/.cache/mock-build (or UI_BUILD_DIR, relative to the UI project) on UI_APP_PORT (default 4391).
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';

const ui = join(import.meta.dirname, '../../src/studio/ui');
const { chromium } = createRequire(join(ui, 'package.json'))('@playwright/test');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] === undefined || all[i + 1].startsWith('--') ? 'true' : all[i + 1]]] : acc), []));
const HOURS = (args.hours ?? '1,5,17,40').split(',').map(Number);
const RUNS = Number(args.runs ?? 5);
const PAGES = [
  ['Production', '/'], ['Schedule', '/schedule'], ['Script', '/script'], ['Story Bible', '/story-bible'], ['Booth', '/booth'],
  ['Editing', '/editing'], ['Proof', '/proof'], ['Pickups', '/pickups'], ['Master & QC', '/master'], ['Delivery', '/delivery'], ['Settings', '/settings'],
].filter(([name]) => !args.pages || args.pages.split(',').includes(name));
const LATENCIES = (args.latency ?? '0ms,3s,10s,stall-recover').split(',');
const CAP_MS = Number(args.cap ?? 30) * 1000;
const PORT = Number(process.env.UI_APP_PORT ?? 4391);
const ORIGIN = `http://localhost:${PORT}`;
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// In the page: resolves once nothing is in flight and the DOM has been still for 200 ms. `t0` is the performance.now() of the start.
const MEASURE = (t0) =>
  new Promise((resolve) => {
    const root = () => document.getElementById('root');
    let first = null;
    let lastChange = performance.now();
    const observer = new MutationObserver(() => {
      lastChange = performance.now();
      first ??= lastChange - t0;
    });
    observer.observe(root(), { subtree: true, childList: true, attributes: true, characterData: true });
    const tick = () => {
      const now = performance.now();
      const pending = window.__hostPending ?? 0;
      const busy = document.querySelector('[aria-busy="true"]');
      if (pending === 0 && !busy && now - lastChange >= 200 && now - t0 > 250) {
        observer.disconnect();
        resolve({ first: first ?? 0, usable: lastChange - t0 });
      } else setTimeout(tick, 25);
    };
    tick();
  });

async function stats(page, cdp, t0, sinceCalls) {
  const timing = await page.evaluate(MEASURE, t0);
  await cdp.send('HeapProfiler.collectGarbage');
  const { metrics } = await cdp.send('Performance.getMetrics');
  const heap = metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1048576;
  const nodes = await page.evaluate(() => document.getElementsByTagName('*').length);
  const calls = (await page.evaluate(() => window.__hostCalls)).slice(sinceCalls);
  const slow = calls.reduce((a, c) => (c.ms > a.ms ? c : a), { name: '-', ms: 0 });
  return { ...timing, heap, nodes, calls: calls.length, slow: `${slow.name} ${slow.ms.toFixed(0)}ms`, slowMs: slow.ms, kb: calls.reduce((n, c) => n + c.bytes, 0) / 1024, list: calls };
}

async function measureCold(browser, hours, path) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.addInitScript(() => { window.__t0 = performance.now(); });
  await page.goto(`${ORIGIN}${path}?mockBookHours=${hours}&mockCallLog=1`, { waitUntil: 'commit' });
  await page.waitForFunction(() => document.getElementById('root')?.childElementCount);
  const result = await stats(page, cdp, 0, 0);
  await context.close();
  return result;
}

async function measureWarm(browser, hours, name) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const from = name === 'Settings' ? '/script' : '/settings';
  await page.goto(`${ORIGIN}${from}?mockBookHours=${hours}&mockCallLog=1`);
  await page.getByRole('navigation').first().waitFor();
  await page.evaluate(MEASURE, await page.evaluate(() => performance.now())); // settle the first page
  const sinceCalls = await page.evaluate(() => window.__hostCalls.length);
  const inNavigation = page.getByRole('navigation').getByText(new RegExp(`^${name.replace(/[&]/g, '\\$&')}\\b`)).first();
  // Settings sits beside the navigation, not in it: without this its warm run timed out on the click and its cells read NaN.
  const link = (await inNavigation.count()) ? inNavigation : page.getByRole('button', { name: new RegExp(`^${name}`, 'i') }).first();
  const t0 = await page.evaluate(() => performance.now());
  await link.click({ timeout: 5000 });
  const result = await stats(page, cdp, t0, sinceCalls);
  await context.close();
  return result;
}


// In the page, from the first script: when the pipeline table first has a chapter row (`paint`) and when every Rec. cell it draws is measured (`rec`: the last time
// the cells went from not all measured to all measured), as performance.now() since the navigation began, the same clock the call log uses.
const LAUNCH_PROBE = () => {
  const seen = { paint: null, rec: null };
  window.__launchSeen = seen;
  const check = () => {
    const table = document.querySelector('[aria-label="Chapter pipeline"]');
    if (!table) return;
    if (seen.paint === null && table.querySelector('tbody tr')) seen.paint = performance.now();
    // The opening and closing credits are never recorded against a track, so they are not Rec. cells to wait for.
    const cells = [...table.querySelectorAll('[data-recorded]')].filter((cell) => !/credits/i.test(cell.getAttribute('aria-label') ?? ''));
    const filled = cells.length > 0 && cells.every((cell) => cell.getAttribute('data-recorded') === 'measured');
    if (!filled) seen.rec = null;
    else seen.rec ??= performance.now();
  };
  new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
};

/** In the page: resolves with the window's end once nothing is in flight and the DOM has been still for 200 ms, or at `cap`. */
const SETTLE = (cap) =>
  new Promise((resolve) => {
    let lastChange = performance.now();
    new MutationObserver(() => (lastChange = performance.now())).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    const tick = () => {
      const now = performance.now();
      const quiet = (window.__hostPending ?? 0) === 0 && !document.querySelector('[aria-busy="true"]') && now - lastChange >= 200 && now > 250;
      if (quiet || now >= cap) resolve({ end: Math.min(now, cap), settled: quiet });
      else setTimeout(tick, 25);
    };
    tick();
  });

async function launchOnce(browser, { hours, latency, path, mode, tracks }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const url = `${ORIGIN}${path}?mockBookHours=${hours}&mockCallLog=1${tracks ? '&mockBookTracks=1' : ''}&mockDawLatency=`;
  try {
    if (mode === 'relaunch') {
      const first = await context.newPage();
      await first.goto(`${url}0ms`);
      await first.getByRole('table', { name: 'Chapter pipeline' }).waitFor({ timeout: 60_000 });
      await first.evaluate(SETTLE, 20_000);
      // A launch that keeps a copy of the tracks writes it when the browser is idle after the answers; wait for it (a build without one never has it).
      await first.waitForFunction(() => Object.keys(window.localStorage).some((key) => key.startsWith('narration.chapterTracks.copy.')), null, { timeout: 8000 }).catch(() => {});
      await first.waitForTimeout(500);
      await first.close();
    }
    const page = await context.newPage();
    await page.addInitScript(LAUNCH_PROBE);
    await page.goto(`${url}${latency}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => document.getElementById('root')?.childElementCount);
    const { end, settled } = await page.evaluate(SETTLE, CAP_MS);
    const seen = await page.evaluate(() => window.__launchSeen);
    const calls = (await page.evaluate(() => window.__hostCalls)).filter((call) => call.start <= end);
    return {
      paint: seen.paint ?? NaN,
      rec: seen.rec ?? NaN,
      calls: calls.length,
      kb: calls.reduce((n, c) => n + c.bytes, 0) / 1024,
      last: Math.max(0, ...calls.map((c) => c.start + c.ms)),
      end,
      settled,
      list: calls.map(({ name, start, ms, bytes }) => ({ n: name, start: Math.round(start), ms: Math.round(ms), kb: Math.round(bytes / 1024) })),
    };
  } finally {
    await context.close();
  }
}

async function launchTable(browser) {
  const modes = args.relaunch !== undefined ? ['cold', 'relaunch'] : ['cold'];
  const path = args.path ?? '/';
  const rows = [];
  for (const hours of HOURS)
    for (const latency of LATENCIES)
      for (const mode of modes) {
        const runs = [];
        for (let r = 0; r < RUNS; r++) runs.push(await launchOnce(browser, { hours, latency, path, mode, tracks: args.tracks !== undefined }));
        const pick = (key) => {
          const known = runs.map((x) => x[key]).filter((v) => !Number.isNaN(v));
          return known.length ? median(known) : NaN;
        };
        const row = { hours, latency, mode, paint: pick('paint'), rec: pick('rec'), calls: pick('calls'), kb: pick('kb'), last: pick('last'), settled: runs.filter((x) => x.settled).length, runs: runs.length, perCall: runs[Math.floor(runs.length / 2)].list };
        rows.push(row);
        console.log(`${hours}h ${latency} ${mode}: paint ${row.paint.toFixed(0)} rec ${row.rec.toFixed(0)} calls ${row.calls} ${row.kb.toFixed(0)}KB last ${row.last.toFixed(0)} settled ${row.settled}/${row.runs}`);
      }
  const ms = (v) => (Number.isNaN(v) ? 'never' : v.toFixed(0));
  const lines = ['| Book | DAW link | Launch | First paint ms | Rec. cells filled ms | Calls | Answers KB | Last answer ms | Settled before the cap |', '|' + '---|'.repeat(9)];
  for (const r of rows) lines.push(`| ${r.hours} h | ${r.latency} | ${r.mode} | ${ms(r.paint)} | ${ms(r.rec)} | ${r.calls} | ${r.kb.toFixed(0)} | ${ms(r.last)} | ${r.settled} / ${r.runs} |`);
  if (args.out) writeFileSync(args.out, lines.join('\n') + '\n');
  if (args.json) writeFileSync(args.json, JSON.stringify(rows, null, 1));
  console.log('\n' + lines.join('\n'));
}

// The mock build is static files: serve them here (an unknown path gets index.html, as `vite preview` does) rather than start another tool.
const root = join(ui, process.env.UI_BUILD_DIR ?? 'node_modules/.cache/mock-build');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.png': 'image/png' };
const server = createServer((request, response) => {
  const path = join(root, decodeURIComponent(new URL(request.url, ORIGIN).pathname));
  const file = path.startsWith(root) && existsSync(path) && statSync(path).isFile() ? path : join(root, 'index.html');
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  response.end(readFileSync(file));
}).listen(PORT);
try {
  for (let i = 0; i < 100; i++) {
    if (await fetch(ORIGIN).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  const browser = await chromium.launch({ args: ['--no-sandbox', '--js-flags=--expose-gc'], ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  if (args.launch !== undefined) {
    await launchTable(browser);
    await browser.close();
    process.exit(0);
  }
  const rows = [];
  for (const hours of HOURS) {
    for (const [name, path] of PAGES) {
      for (const mode of ['cold', 'warm']) {
        const runs = [];
        try {
          for (let r = 0; r < RUNS; r++) runs.push(mode === 'cold' ? await measureCold(browser, hours, path) : await measureWarm(browser, hours, name));
        } catch (error) {
          console.log(`${hours}h ${name} ${mode}: skipped (${String(error.message).split('\n')[0]})`);
          continue;
        }
        const pick = (key) => median(runs.map((x) => x[key]));
        const row = { hours, page: name, mode, first: pick('first'), usable: pick('usable'), calls: pick('calls'), kb: pick('kb'), heap: pick('heap'), nodes: pick('nodes'), slow: runs[Math.floor(runs.length / 2)].slow, perCall: runs[0].list.map(({ name: n, args, start, ms, bytes }) => ({ n, args, start: Math.round(start), ms: Math.round(ms), kb: Math.round(bytes / 1024) })) };
        rows.push(row);
        console.log(`${hours}h ${name} ${mode}: first ${row.first.toFixed(0)} usable ${row.usable.toFixed(0)} calls ${row.calls} ${row.kb.toFixed(0)}KB heap ${row.heap.toFixed(0)}MB nodes ${row.nodes} slowest ${row.slow}`);
      }
    }
  }
  await browser.close();
  const lines = ['| Page | Mode | ' + HOURS.map((h) => `${h} h usable ms`).join(' | ') + ' | ' + HOURS.map((h) => `${h} h nodes`).join(' | ') + ' | ' + HOURS.map((h) => `${h} h calls / KB`).join(' | ') + ' |', '|' + '---|'.repeat(2 + 3 * HOURS.length)];
  for (const [name] of PAGES)
    for (const mode of ['cold', 'warm']) {
      const at = (h) => rows.find((r) => r.hours === h && r.page === name && r.mode === mode) ?? { usable: NaN, nodes: NaN, calls: NaN, kb: NaN };
      lines.push(`| ${name} | ${mode} | ${HOURS.map((h) => at(h).usable.toFixed(0)).join(' | ')} | ${HOURS.map((h) => at(h).nodes).join(' | ')} | ${HOURS.map((h) => `${at(h).calls} / ${at(h).kb.toFixed(0)}`).join(' | ')} |`);
    }
  if (args.out) writeFileSync(args.out, lines.join('\n') + '\n');
  if (args.json) writeFileSync(args.json, JSON.stringify(rows, null, 1));
  console.log('\n' + lines.join('\n'));
} finally {
  server.close();
}
