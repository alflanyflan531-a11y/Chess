// اختبار سيرفر: تسجيل، غرفة 1ضد1 ضد بوت، حد 10 لاعبين، 2ضد2 و FFA مع بوتات
const { spawn } = require('child_process');
const path = require('path');
const CE = require('../shared/engine.js');
const PORT = 3999;
const srv = spawn('node', [path.join(__dirname, '../server/server.js')], { env: Object.assign({}, process.env, { PORT, DATA_DIR: '/tmp/pc-test-data' }), stdio: ['ignore', 'pipe', 'pipe'] });
let fail = 0; const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } else console.log('ok  ', m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function conn() {
  return new Promise((res, rej) => {
    const ws = new WebSocket('ws://localhost:' + PORT); const q = []; const o = { ws, q };
    ws.onmessage = e => q.push(JSON.parse(e.data));
    ws.onopen = () => res(o); ws.onerror = () => rej(new Error('conn'));
    o.send = x => ws.send(JSON.stringify(x));
    o.wait = async (t, ms = 5000) => { const s = Date.now(); while (Date.now() - s < ms) { const i = q.findIndex(m => m.t === t); if (i >= 0) return q.splice(i, 1)[0]; await sleep(30); } return null; };
    o.last = t => { const a = q.filter(m => m.t === t); return a[a.length - 1]; };
  });
}
(async () => {
  await sleep(1500);
  const a = await conn();
  a.send({ t: 'register', user: 'tester1', pass: 'abcd' });
  const au = await a.wait('auth'); ok(au && au.ok && au.token, 'تسجيل حساب');
  const dup = await conn(); dup.send({ t: 'register', user: 'tester1', pass: 'abcd' }); const d2 = await dup.wait('auth'); ok(d2 && !d2.ok, 'منع تكرار الاسم'); dup.ws.close();
  const b = await conn(); b.send({ t: 'login', user: 'tester1', pass: 'xxxx' }); ok(!(await b.wait('auth')).ok, 'كلمة سر غلط'); b.ws.close();
  a.send({ t: 'settings', settings: { piece: 'letters' } });

  // 1ضد1 ضد بوت
  a.send({ t: 'create', mode: 'duel', classic: false, time: { base: 5, inc: 2 } });
  await a.wait('room'); a.send({ t: 'fillbots', level: 2 });
  let st = await a.wait('state'); ok(st && st.state.turn === 0, 'اللعبة بدأت');
  const g = new CE.Game('duel'); const mv = CE.legalMoves(g.S).find(m => m.f === 12 && m.t === 28);
  a.send({ t: 'move', f: mv.f, to: mv.t, m: 0 });
  await sleep(2500);
  const s2 = a.last('state'); ok(s2 && s2.state.ply >= 2, 'البوت رد بحركة، ply=' + (s2 && s2.state.ply));
  a.q.length = 0; a.send({ t: 'move', f: 0, to: 63, m: 0 }); await sleep(300);
  ok(!!a.last('err'), 'حركة غلط ترفض');
  a.send({ t: 'resign' }); const fin = await (async () => { for (let i = 0; i < 20; i++) { const x = a.last('state'); if (x && x.result) return x; await sleep(100); } })();
  ok(fin && fin.result.reason === 'resign' && fin.result.winner === 1, 'استسلام -> فوز الأسود');
  a.send({ t: 'games' }); const gl = await a.wait('games'); ok(gl && gl.list.length === 1, 'سجل المباريات محفوظ');
  a.send({ t: 'leave' }); await a.wait('left');

  // FFA + 2v2 بوتات
  a.q.length = 0; a.send({ t: 'create', mode: 'ffa', time: { base: 5, inc: 0 } }); await a.wait('room'); a.send({ t: 'fillbots', level: 1 });
  // بنفسي أنا مقعد 0، أنتظر أن يلعب الباقي
  st = await a.wait('state'); ok(st && st.state.ffa, 'FFA بدأت');
  const m0 = CE.legalMoves(st.state)[0]; a.send({ t: 'move', f: m0.f, to: m0.t, m: m0.m });
  await sleep(4000); ok(a.last('state').state.ply >= 4, 'FFA البوتات تلعب، ply=' + a.last('state').state.ply);
  a.send({ t: 'leave' }); await a.wait('left');
  a.q.length = 0; a.send({ t: 'create', mode: 'duo', time: { base: 5, inc: 0 } }); await a.wait('room'); a.send({ t: 'fillbots', level: 1 });
  st = await a.wait('state'); ok(st && st.mode === 'duo', '2ضد2 بدأت');
  a.send({ t: 'leave' });

  // حد 10 لاعبين
  const cs = [a]; let rejected = 0;
  for (let i = 0; i < 11; i++) { try { const c = await conn(); await sleep(60); if (c.ws.readyState !== 1) rejected++; else cs.push(c); } catch (e) { rejected++; } }
  ok(cs.length === 10 && rejected >= 1, 'حد 10 متصلين: متصل=' + cs.length + ' مرفوض=' + rejected);
  cs.forEach(c => c.ws.close()); srv.kill();
  console.log(fail ? fail + ' فشل' : 'كل اختبارات السيرفر نجحت'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e); srv.kill(); process.exit(1); });
srv.stderr.on('data', d => process.stderr.write(d));
