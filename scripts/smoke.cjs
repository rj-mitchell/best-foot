/**
 * Tries the built app in a real browser before it goes out: opens it on a
 * phone-sized screen, starts from "my location" (Keswick), asks for circular
 * walks and checks that some come back, with a line on the map and nothing
 * thrown. The tests check the parts; this checks that the parts, built and
 * bundled, still make an app.
 *
 * Usage: node scripts/smoke.cjs [dist dir]
 * Needs: the app built into dist/ with ready-made tiles in dist/tiles/, and
 * Playwright with its Chromium (npm install --no-save playwright && npx
 * playwright install --with-deps chromium).
 *
 * Only circular walks are asked for, so that the timetable service having a
 * bad morning cannot stop a deploy; the map and the heights of the ground do
 * come from other people's servers, so the search is tried twice.
 */
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { chromium, devices } = require('playwright');

const dist = resolve(process.argv[2] || 'dist');
const PORT = 4179;
const BASE = `http://localhost:${PORT}/`;

async function attempt(browser) {
  const ctx = await browser.newContext({
    ...devices['iPhone 14'],
    geolocation: { latitude: 54.6006, longitude: -3.1378 },
    permissions: ['geolocation'],
    ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {}),
  });
  const page = await ctx.newPage();
  const thrown = [];
  page.on('pageerror', (e) => thrown.push(e.message.slice(0, 300)));
  try {
    await page.goto(BASE);
    // The notice a first visit gets, and its way out.
    await page.waitForSelector('.notice', { timeout: 20000 });
    await page.click('.notice-foot .btn');
    await page.click('button[aria-label="Use my location"]');
    await page.waitForFunction(() => /My location/.test(document.body.innerText), null, { timeout: 30000 });
    // Circular only: see above.
    const oneWay = page.locator('label:has-text("One way") input[type=checkbox]');
    if ((await oneWay.count()) && (await oneWay.isChecked())) await oneWay.uncheck();
    await page.click('.btn-big');
    await page.waitForSelector('.card', { timeout: 150000 });
    // The map is fetched after the app starts: it must arrive, and fill its place on the page.
    await page.waitForSelector('.maplibregl-canvas', { timeout: 30000 });
    const mapHeight = await page.evaluate(() => document.querySelector('.maplibregl-map').clientHeight);
    if (mapHeight < 200) throw new Error(`the map is only ${mapHeight}px high`);
    await page.waitForFunction(() => !document.querySelector('.loading'), null, { timeout: 150000 }).catch(() => {});
    const cards = await page.$$eval('.card', (els) => els.map((e) => e.querySelector('.card-title')?.textContent?.trim() ?? ''));
    if (!cards.length || cards.some((t) => !t)) throw new Error(`cards without titles: ${JSON.stringify(cards)}`);
    const text = await page.$eval('.card', (e) => e.innerText);
    if (!/\d(\.\d)?\s?(km|mi)/.test(text)) throw new Error(`no distance on the first card: ${text.slice(0, 200)}`);
    // And the page for one of them opens.
    await page.click('.card .card-main');
    if (!(await page.$('.detail'))) await page.click('.card-selected .card-main');
    await page.waitForSelector('.detail', { timeout: 20000 });
    if (thrown.length) throw new Error(`the page threw: ${thrown.join(' | ')}`);
    return cards;
  } finally {
    await ctx.close();
  }
}

(async () => {
  if (!existsSync(join(dist, 'index.html'))) throw new Error(`no built app in ${dist}`);
  if (!existsSync(join(dist, 'tiles', 'manifest.json'))) throw new Error(`no ready-made tiles in ${join(dist, 'tiles')}`);
  const server = spawn(process.execPath, [join(__dirname, '..', 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--outDir', dist], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let said = '';
  server.stderr.on('data', (d) => (said += d));
  let browser;
  try {
    let up = false;
    for (let i = 0; i < 40 && !up && server.exitCode === null; i++) {
      up = await fetch(BASE).then((r) => r.ok, () => false);
      if (!up) await new Promise((r) => setTimeout(r, 500));
    }
    if (!up) throw new Error(`the app could not be served to try it: ${said.trim().split('\n').slice(0, 3).join(' ') || 'no answer on ' + BASE}`);
    browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    let cards;
    try {
      cards = await attempt(browser);
    } catch (e) {
      console.log(`First try failed (${e.message.split('\n')[0]}); trying once more.`);
      cards = await attempt(browser);
    }
    console.log(`The built app found ${cards.length} walks from Keswick: ${cards.join('; ')}`);
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch((e) => {
  console.error(`SMOKE TEST FAILED: ${e.message}`);
  process.exit(1);
});
