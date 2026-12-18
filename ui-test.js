const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const OUT = process.argv[2] || '/tmp/shots';
require('fs').mkdirSync(OUT, { recursive: true });
const PORT = 3998;
const srv = spawn('node', [path.join(__dirname, '../server/server.js')], { env: Object.assign({}, process.env, { PORT, DATA_DIR: '/tmp/pc-ui-data' }), stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await sleep(2500);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push('PAGEERR ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  await p.goto('http://localhost:' + PORT + '/');
  await p.waitForSelector('#btn-guest');
  await p.screenshot({ path: OUT + '/1-auth.png' });
  await p.click('#btn-guest'); await p.waitForSelector('#s-lobby:not(.hidden)');
  await p.screenshot({ path: OUT + '/2-lobby.png', fullPage: true });
  // لعبة محلية ضد بوت مستوى 1 بقوانين خاصة + مدرب
  await p.selectOption('#l-coach', '1');
  await p.click('.bot[data-b="1"]'); await p.waitForSelector('#s-game:not(.hidden) .sq[data-i]');
  await sleep(300);
  // e2-e4
  await p.click('.sq[data-i="12"]'); await sleep(100);
  await p.screenshot({ path: OUT + '/3-selected.png' });
  await p.click('.sq[data-i="28"]'); await sleep(2500);
  await p.screenshot({ path: OUT + '/4-aftermove.png' });
  const ply = await p.evaluate(() => G.S.ply); console.log('ply بعد حركتي + البوت:', ply);
  // العب عدة نقلات تلقائياً لتوليد مباراة قصيرة ثم استسلام ثم مراجعة
  for (let k = 0; k < 6; k++) {
    await p.evaluate(async () => { if (isMyTurn()) { const ms = CE.legalMoves(G.S); const m = ms[Math.floor(Math.random() * ms.length)]; makeMove(m); } });
    await sleep(1500);
  }
  await p.screenshot({ path: OUT + '/5-midgame.png' });
  p.once('dialog', d => d.accept()); await p.click('#btn-resign'); await p.waitForSelector('#ov-review');
  await p.screenshot({ path: OUT + '/6-over.png' });
  await p.click('#ov-review'); await p.waitForSelector('#s-review:not(.hidden)');
  await p.waitForFunction(() => document.getElementById('r-progress').textContent.includes('✅'), null, { timeout: 90000 });
  await p.click('#r-last'); await sleep(300);
  await p.screenshot({ path: OUT + '/7-review.png', fullPage: true });
  console.log('ملخص المراجعة:', (await p.innerText('#r-summary')).replace(/\n/g, ' | '));
  // إعدادات
  await p.click('#btn-back-x').catch(() => {});
  await p.click('#btn-r-back'); await p.waitForSelector('#s-lobby:not(.hidden)');
  await p.click('#btn-settings'); await p.selectOption('#st-piece', 'disc'); await p.selectOption('#st-coords', 'all'); await p.selectOption('#st-board', 'night'); await sleep(200);
  await p.screenshot({ path: OUT + '/8-settings.png' });
  await p.selectOption('#st-piece', 'glyph'); await p.selectOption('#st-board', 'purple'); await p.selectOption('#st-coords', 'edge');
  await p.click('#st-close');
  // FFA
  await p.selectOption('#l-mode', 'ffa'); await p.selectOption('#l-coach', '0'); await p.click('.bot[data-b="3"]'); await p.waitForSelector('#s-game:not(.hidden) .sq[data-i]'); await sleep(2500);
  await p.screenshot({ path: OUT + '/9-ffa.png' });
  console.log('ffa ply', await p.evaluate(() => G.S.ply), 'أخطاء:', errs.length ? errs : 'لا يوجد');
  // موبايل
  const m = await b.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true });
  const mp = await m.newPage(); mp.on('pageerror', e => errs.push('MOBILE ' + e.message));
  await mp.goto('http://localhost:' + PORT + '/'); await mp.click('#btn-guest'); await mp.waitForSelector('#s-lobby:not(.hidden)');
  await mp.selectOption('#l-classic', '0'); await mp.click('.bot[data-b="2"]'); await mp.waitForSelector('#s-game:not(.hidden) .sq[data-i]'); await sleep(500);
  await mp.screenshot({ path: OUT + '/10-mobile.png' });
  console.log('أخطاء نهائية:', errs.length ? errs : 'لا يوجد');
  await b.close(); srv.kill();
})().catch(e => { console.log('ERR', e.message); srv.kill(); process.exit(1); });
