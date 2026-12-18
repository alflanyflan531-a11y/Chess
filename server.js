/* سيرفر الشطرنج البنفسجي: HTTP + WebSocket بدون أي مكتبات خارجية */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');
const CE = require('../shared/engine.js');
const { bots: BOTLIST } = require('../shared/bots.js');

const PORT = +process.env.PORT || 3000;
const MAX_CLIENTS = +process.env.MAX_CLIENTS || 10;
const ROOT = path.join(__dirname, '..');
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const ENGINE_DIR = path.join(__dirname, 'engine');
const SF_VER = '19.0.1';
const SF_FILES = ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm'];
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(ENGINE_DIR, { recursive: true });

/* ---------- تخزين بسيط (JSON) ---------- */
const load = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return d; } };
const users = load('users.json', {});
let games = load('games.json', []);
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    fs.writeFileSync(path.join(DATA, 'users.json'), JSON.stringify(users));
    fs.writeFileSync(path.join(DATA, 'games.json'), JSON.stringify(games.slice(-500)));
  }, 300);
}
const hashPass = (p, salt) => crypto.scryptSync(p, salt, 32).toString('hex');

/* ---------- تنزيل Stockfish 19 لأول مرة (من npm عبر jsdelivr) ---------- */
async function ensureEngine() {
  for (const f of SF_FILES) {
    const p = path.join(ENGINE_DIR, f);
    if (fs.existsSync(p) && fs.statSync(p).size > 1000) continue;
    try {
      console.log('تنزيل', f, '...');
      const r = await fetch(`https://cdn.jsdelivr.net/npm/stockfish@${SF_VER}/bin/${f}`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      fs.writeFileSync(p, Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      console.log('⚠️  ما قدرت أنزّل Stockfish (' + e.message + '). راح تشتغل المراجعة بالمحرك الداخلي. ضع الملفين يدوياً في server/engine/');
      return;
    }
  }
  console.log('Stockfish جاهز');
}

/* ---------- HTTP (ملفات ثابتة) ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon' };
function serve(req, res) {
  let u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/health') { res.end('ok'); return; }
  let file;
  if (u === '/') u = '/index.html';
  if (u.startsWith('/shared/')) file = path.join(ROOT, u);
  else if (u.startsWith('/sf/')) file = path.join(ENGINE_DIR, u.slice(4));
  else file = path.join(ROOT, 'public', u);
  const base = path.resolve(ROOT);
  if (!path.resolve(file).startsWith(base)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}
const server = http.createServer(serve);

/* ---------- WebSocket يدوي (RFC 6455) ---------- */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
function wsSend(sock, obj) {
  if (sock.destroyed) return;
  const data = Buffer.from(JSON.stringify(obj));
  let head;
  if (data.length < 126) head = Buffer.from([0x81, data.length]);
  else if (data.length < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(data.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(data.length), 2); }
  sock.write(Buffer.concat([head, data]));
}
function wsParse(client, chunk, onText) {
  client.buf = Buffer.concat([client.buf, chunk]);
  for (;;) {
    const b = client.buf;
    if (b.length < 2) return;
    const op = b[0] & 0x0f, fin = !!(b[0] & 0x80), masked = !!(b[1] & 0x80);
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
    if (len > 1 << 20) { client.sock.destroy(); return; }
    if (b.length < off + (masked ? 4 : 0) + len) return;
    let payload = b.slice(off + (masked ? 4 : 0), off + (masked ? 4 : 0) + len);
    if (masked) { const m = b.slice(off, off + 4); payload = Buffer.from(payload.map((v, i) => v ^ m[i % 4])); }
    client.buf = b.slice(off + (masked ? 4 : 0) + len);
    if (op === 8) { client.sock.end(); return; }
    if (op === 9) { const pong = Buffer.concat([Buffer.from([0x8a, payload.length]), payload]); client.sock.write(pong); continue; }
    if (op === 1 || op === 0) {
      client.frag = (op === 1 ? '' : client.frag) + payload.toString('utf8');
      if (fin) { const t = client.frag; client.frag = ''; onText(t); }
    }
  }
}

/* ---------- بوتات (خيط عامل) ---------- */
const bw = new Worker(path.join(__dirname, 'botworker.js'));
const botCalls = new Map(); let botId = 0;
bw.on('message', ({ id, mv }) => { const cb = botCalls.get(id); if (cb) { botCalls.delete(id); cb(mv); } });
bw.on('error', e => console.log('bot worker error', e));
const askBot = (state, level) => new Promise(r => { const id = ++botId; botCalls.set(id, r); bw.postMessage({ id, state, level }); });

/* ---------- العملاء والغرف ---------- */
const clients = new Set();
const rooms = new Map();
const tokens = new Map(); // token -> name
let roomSeq = 0;
const SEATS = { duel: 2, duo: 4, ffa: 4 };

const send = (c, o) => c.sock && wsSend(c.sock, o);
const pubUser = c => (c.name ? { name: c.name, guest: !!c.guest } : null);
function roomInfo(r) {
  return {
    id: r.id, mode: r.mode, classic: r.classic, time: r.time, host: r.host, started: !!r.game, finished: !!r.finished,
    seats: r.seats.map(s => s && { name: s.name, bot: !!s.bot, offline: !!s.offline }), watchers: r.watchers.length
  };
}
function lobbyList() { return [...rooms.values()].filter(r => !r.finished).map(roomInfo); }
function broadcastLobby() {
  const list = lobbyList();
  for (const c of clients) if (c.name && !c.room) send(c, { t: 'rooms', list });
}
function members(r) { return [...r.seats.filter(s => s && s.client).map(s => s.client), ...r.watchers]; }
function roomMsg(r, o) { for (const c of members(r)) send(c, o); }

function clockIdx(r, seat) { return r.mode === 'ffa' ? seat : seat % 2; }
function clocksNow(r) {
  const cl = r.clocks.slice();
  if (r.game && !r.finished) { const ci = clockIdx(r, r.game.S.turn); cl[ci] -= Date.now() - r.turnAt; }
  return cl.map(v => Math.max(0, Math.round(v)));
}
function stateMsg(r, last) {
  const g = r.game;
  return { t: 'state', id: r.id, mode: r.mode, classic: r.classic, state: g.S, last: last || null, clocks: clocksNow(r), time: r.time,
    seats: r.seats.map(s => s && { name: s.name, bot: !!s.bot }), result: g.result, sans: g.sans, moves: g.moves };
}

function createRoom(c, mode, classic, time) {
  if (!SEATS[mode]) return;
  const r = { id: ++roomSeq, mode, classic: !!classic, time: { base: Math.min(60, Math.max(1, +time.base || 5)), inc: Math.min(30, Math.max(0, +time.inc || 0)) },
    host: c.name, seats: new Array(SEATS[mode]).fill(null), watchers: [], game: null, finished: false };
  rooms.set(r.id, r);
  joinRoom(c, r);
}
function joinRoom(c, r) {
  if (c.room) leaveRoom(c);
  const i = r.seats.findIndex(s => s === null);
  if (r.game || i < 0) { r.watchers.push(c); c.room = r; send(c, { t: 'room', room: roomInfo(r), you: -1 }); if (r.game) send(c, stateMsg(r)); return; }
  r.seats[i] = { name: c.name, client: c };
  c.room = r;
  announce(r);
  if (r.seats.every(s => s)) startGame(r);
}
function announce(r) {
  for (const c of members(r)) send(c, { t: 'room', room: roomInfo(r), you: r.seats.findIndex(s => s && s.client === c) });
  broadcastLobby();
}
function leaveRoom(c) {
  const r = c.room; if (!r) return; c.room = null;
  r.watchers = r.watchers.filter(w => w !== c);
  const i = r.seats.findIndex(s => s && s.client === c);
  if (i >= 0) {
    if (!r.game) r.seats[i] = null;
    else if (!r.finished) { r.game.resign(i); r.seats[i].client = null; endGameIfOver(r); }
    else r.seats[i].client = null;
  }
  if (!r.seats.some(s => s && s.client) && !r.watchers.length) closeRoom(r);
  else if (r.host === c.name) { const h = r.seats.find(s => s && s.client); if (h) r.host = h.name; }
  if (rooms.has(r.id)) announce(r);
  send(c, { t: 'left' });
  broadcastLobby();
}
function closeRoom(r) { clearInterval(r.timer); rooms.delete(r.id); broadcastLobby(); }

function startGame(r) {
  r.game = new CE.Game(r.mode, { classic: r.classic });
  const n = r.mode === 'ffa' ? 4 : 2;
  r.clocks = new Array(n).fill(r.time.base * 60000);
  r.turnAt = Date.now();
  r.timer = setInterval(() => tick(r), 500);
  roomMsg(r, stateMsg(r));
  broadcastLobby();
  scheduleBot(r);
}
function tick(r) {
  if (!r.game || r.finished) return;
  const seat = r.game.S.turn, ci = clockIdx(r, seat);
  if (r.clocks[ci] - (Date.now() - r.turnAt) <= 0) {
    r.clocks[ci] = 0;
    const S = r.game.S;
    if (r.mode === 'ffa') {
      const c = seat; S.alive[c] = false;
      for (let i = 0; i < S.cells.length; i++) if (S.cells[i] && +S.cells[i][0] === c) S.cells[i] = null;
      let t = (seat + 1) % 4, g = 0; while (!S.alive[t] && g++ < 5) t = (t + 1) % 4;
      S.turn = t; r.turnAt = Date.now();
      const st = CE.status(S);
      if (st.over) r.game.result = Object.assign(st, { reason: 'timeout' });
      roomMsg(r, stateMsg(r, null));
      if (!r.game.result) scheduleBot(r);
    } else {
      r.game.result = { over: true, winner: 1 - CE.sideOf(S, seat), reason: 'timeout' };
      roomMsg(r, stateMsg(r, null));
    }
    endGameIfOver(r);
  }
}
function endGameIfOver(r) {
  if (!r.game || !r.game.result || r.finished) return;
  r.finished = true; clearInterval(r.timer);
  roomMsg(r, stateMsg(r, null));
  const rec = { id: Date.now().toString(36) + r.id, date: Date.now(), mode: r.mode, classic: r.classic,
    players: r.seats.map(s => s.name), moves: r.game.moves, result: r.game.result };
  games.push(rec); save();
  broadcastLobby();
}
function handleMove(r, seat, mv) {
  if (!r.game || r.finished) return { ok: false };
  if (r.game.S.turn !== seat) return { ok: false, err: 'notturn' };
  const ci = clockIdx(r, seat), now = Date.now();
  r.clocks[ci] -= now - r.turnAt;
  const res = r.game.play(mv);
  if (!res.ok) { r.clocks[ci] += now - r.turnAt; return res; }
  r.clocks[ci] += r.time.inc * 1000;
  r.turnAt = now;
  const last = r.game.moves[r.game.moves.length - 1];
  roomMsg(r, stateMsg(r, Object.assign({ san: res.san, seat }, last)));
  endGameIfOver(r);
  if (!r.finished) scheduleBot(r);
  return res;
}
function scheduleBot(r) {
  const seat = r.game.S.turn, s = r.seats[seat];
  if (!s || !s.bot || r.finished) return;
  const lvl = BOTLIST.find(b => b.id === s.bot) || BOTLIST[2];
  const stamp = r.game.moves.length;
  const delay = 500 + Math.random() * 900;
  setTimeout(async () => {
    if (!rooms.has(r.id) || r.finished || r.game.moves.length !== stamp) return;
    const mv = await askBot(r.game.S, lvl);
    if (!mv || r.finished || r.game.moves.length !== stamp) return;
    const res = handleMove(r, seat, mv);
    if (!res.ok) console.log('bot illegal move?', res);
  }, delay);
}

/* ---------- رسائل العملاء ---------- */
function loginOk(c, name, guest, token) {
  c.name = name; c.guest = guest;
  send(c, { t: 'auth', ok: true, user: pubUser(c), token, settings: guest ? null : users[name].settings || null });
  // إعادة الارتباط بغرفة شغالة
  for (const r of rooms.values()) {
    const i = r.seats.findIndex(s => s && s.name === name && !r.finished && s.offline);
    if (i >= 0) { r.seats[i].client = c; r.seats[i].offline = false; clearTimeout(r.seats[i].offT); c.room = r; announce(r); send(c, stateMsg(r)); return; }
  }
  send(c, { t: 'rooms', list: lobbyList() });
}
const validName = n => typeof n === 'string' && /^[\p{L}\p{N}_\- ]{3,16}$/u.test(n);

function onMsg(c, text) {
  let m; try { m = JSON.parse(text); } catch (e) { return; }
  switch (m.t) {
    case 'register': {
      if (!validName(m.user) || typeof m.pass !== 'string' || m.pass.length < 4) return send(c, { t: 'auth', ok: false, err: 'الاسم 3-16 حرف، وكلمة السر 4 أحرف على الأقل' });
      const k = m.user.toLowerCase();
      if (Object.keys(users).some(u => u.toLowerCase() === k)) return send(c, { t: 'auth', ok: false, err: 'الاسم مستخدم' });
      const salt = crypto.randomBytes(16).toString('hex');
      users[m.user] = { salt, hash: hashPass(m.pass, salt), settings: null, created: Date.now() }; save();
      const tok = crypto.randomBytes(24).toString('hex'); tokens.set(tok, m.user);
      return loginOk(c, m.user, false, tok);
    }
    case 'login': {
      const u = users[m.user];
      if (!u || hashPass(String(m.pass), u.salt) !== u.hash) return send(c, { t: 'auth', ok: false, err: 'اسم أو كلمة سر غلط' });
      if ([...clients].some(o => o !== c && o.name === m.user)) return send(c, { t: 'auth', ok: false, err: 'الحساب مفتوح بمكان ثاني' });
      const tok = crypto.randomBytes(24).toString('hex'); tokens.set(tok, m.user);
      return loginOk(c, m.user, false, tok);
    }
    case 'resume': {
      const n = tokens.get(m.token);
      if (!n || !users[n]) return send(c, { t: 'auth', ok: false, err: '', silent: true });
      if ([...clients].some(o => o !== c && o.name === n)) return send(c, { t: 'auth', ok: false, silent: true });
      return loginOk(c, n, false, m.token);
    }
    case 'guest': {
      let n; do { n = 'ضيف' + Math.floor(100 + Math.random() * 900); } while ([...clients].some(o => o.name === n) || users[n]);
      return loginOk(c, n, true, null);
    }
  }
  if (!c.name) return;
  switch (m.t) {
    case 'logout': { if (m.token) tokens.delete(m.token); if (c.room) leaveRoom(c); c.name = null; return send(c, { t: 'loggedout' }); }
    case 'settings': if (!c.guest && m.settings && JSON.stringify(m.settings).length < 2000) { users[c.name].settings = m.settings; save(); } return;
    case 'rooms': return send(c, { t: 'rooms', list: lobbyList() });
    case 'create': if (!c.room) createRoom(c, m.mode, m.classic, m.time || {}); return;
    case 'join': { const r = rooms.get(+m.id); if (r && !c.room) joinRoom(c, r); return; }
    case 'watch': { const r = rooms.get(+m.id); if (r && !c.room) { r.watchers.push(c); c.room = r; send(c, { t: 'room', room: roomInfo(r), you: -1 }); if (r.game) send(c, stateMsg(r)); } return; }
    case 'leave': return leaveRoom(c);
    case 'fillbots': {
      const r = c.room; if (!r || r.game || r.host !== c.name) return;
      const lvl = Math.min(7, Math.max(1, +m.level || 3));
      r.seats.forEach((s, i) => { if (!s) r.seats[i] = { name: 'بوت ' + BOTLIST[lvl - 1].name, bot: lvl }; });
      announce(r); return startGame(r);
    }
    case 'addbot': {
      const r = c.room; if (!r || r.game || r.host !== c.name) return;
      const i = r.seats.findIndex(s => !s); if (i < 0) return;
      const lvl = Math.min(7, Math.max(1, +m.level || 3));
      r.seats[i] = { name: 'بوت ' + BOTLIST[lvl - 1].name, bot: lvl };
      announce(r); if (r.seats.every(s => s)) startGame(r); return;
    }
    case 'move': {
      const r = c.room; if (!r) return;
      const seat = r.seats.findIndex(s => s && s.client === c);
      if (seat < 0) return;
      const res = handleMove(r, seat, { f: m.f | 0, t: m.to | 0, m: m.m ? 1 : 0 });
      if (!res.ok) send(c, { t: 'err', msg: 'حركة غير مقبولة', resync: stateMsg(r) });
      return;
    }
    case 'resign': {
      const r = c.room; if (!r || !r.game || r.finished) return;
      const seat = r.seats.findIndex(s => s && s.client === c); if (seat < 0) return;
      if (r.mode === 'ffa') {
        const S = r.game.S; S.alive[seat] = false;
        for (let i = 0; i < S.cells.length; i++) if (S.cells[i] && +S.cells[i][0] === seat) S.cells[i] = null;
        if (S.turn === seat) { let t = (seat + 1) % 4, g = 0; while (!S.alive[t] && g++ < 5) t = (t + 1) % 4; S.turn = t; r.turnAt = Date.now(); }
        const st = CE.status(S); if (st.over) r.game.result = st;
        roomMsg(r, stateMsg(r)); endGameIfOver(r); if (!r.finished) scheduleBot(r);
      } else { r.game.resign(seat); endGameIfOver(r); }
      return;
    }
    case 'games': {
      const mine = c.guest ? [] : games.filter(g => g.players.includes(c.name)).slice(-30).reverse();
      return send(c, { t: 'games', list: mine });
    }
  }
}

server.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') return sock.destroy();
  if (clients.size >= MAX_CLIENTS) {
    sock.write('HTTP/1.1 503 Service Unavailable\r\n\r\n'); return sock.destroy();
  }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  const c = { sock, buf: Buffer.alloc(0), frag: '', name: null, room: null, guest: false };
  clients.add(c);
  send(c, { t: 'hello', max: MAX_CLIENTS, online: clients.size });
  sock.on('data', d => wsParse(c, d, t => { try { onMsg(c, t); } catch (e) { console.log('msg error', e); } }));
  const gone = () => {
    if (!clients.delete(c)) return;
    const r = c.room;
    if (r) {
      const i = r.seats.findIndex(s => s && s.client === c);
      r.watchers = r.watchers.filter(w => w !== c);
      if (i >= 0) {
        if (!r.game) { r.seats[i] = null; c.room = null; if (!r.seats.some(s => s)) closeRoom(r); else announce(r); }
        else if (!r.finished) {
          const s = r.seats[i]; s.client = null; s.offline = true;
          s.offT = setTimeout(() => { if (s.offline && !r.finished) { r.game.resign(i); endGameIfOver(r); } }, 60000);
          announce(r);
        } else { r.seats[i].client = null; if (!r.seats.some(s => s && s.client)) closeRoom(r); }
      }
    }
    broadcastLobby();
  };
  sock.on('close', gone); sock.on('error', gone);
});

ensureEngine().finally(() => server.listen(PORT, () => console.log('♟️  الشطرنج البنفسجي شغال على http://localhost:' + PORT + ' (أقصى ' + MAX_CLIENTS + ' لاعبين)')));
