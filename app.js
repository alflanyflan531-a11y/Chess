/* الواجهة: اتصال، شاشات، لعب أونلاين ومحلي ضد بوتات، مدرب، إعدادات */
const $ = id => document.getElementById(id);
const { bots: BOTS, coaches: COACHES } = window.BOTS;
let ws = null, user = null, token = null, retry = 0;
try { token = localStorage.getItem('pc_token'); } catch (e) {}
let G = null;            // اللعبة الحالية
let roomInfo = null;
const MODE_AR = { duel: '1 ضد 1', duo: '2 ضد 2', ffa: 'FFA' };
const REASON_AR = { checkmate: 'كش مات', stalemate: 'طريق مسدود (تعادل)', '50move': 'قاعدة الـ50 نقلة', insufficient: 'مادة غير كافية', repetition: 'تكرار الموقع', resign: 'استسلام', timeout: 'انتهى الوقت', lastking: 'آخر ملك باقي', material: 'بالمادة' };

function show(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  $('s-' + name).classList.remove('hidden');
  window.scrollTo(0, 0);
}
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 2600); }
const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- الاتصال ---------- */
let everOpened = false;
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => { everOpened = true; retry = 0; $('conn').textContent = 'متصل'; $('conn').className = 'pill on'; if (token) send({ t: 'resume', token }); else show('auth'); };
  ws.onclose = () => {
    $('conn').textContent = 'غير متصل'; $('conn').className = 'pill off';
    if (!everOpened && ++retry >= 2) toast('السيرفر ممتلئ (10 لاعبين) أو مطفي، أعيد المحاولة...');
    setTimeout(connect, 2000);
  };
  ws.onmessage = e => onMsg(JSON.parse(e.data));
}
function onMsg(m) {
  switch (m.t) {
    case 'hello': $('conn').textContent = `متصل · ${m.online}/${m.max}`; break;
    case 'auth':
      if (!m.ok) { if (!m.silent) $('auth-err').textContent = m.err || ''; try { localStorage.removeItem('pc_token'); } catch (e) {} token = null; show('auth'); break; }
      user = m.user; token = m.token || null;
      try { token ? localStorage.setItem('pc_token', token) : localStorage.removeItem('pc_token'); } catch (e) {}
      if (m.settings) { Object.assign(Settings.v, m.settings); Settings.save(); }
      $('who').textContent = '👤 ' + user.name; $('who').classList.remove('hidden');
      $('st-logout').classList.remove('hidden');
      $('auth-err').textContent = '';
      show('lobby'); loadHistory(); break;
    case 'loggedout': user = null; $('who').classList.add('hidden'); show('auth'); break;
    case 'rooms': renderRooms(m.list); break;
    case 'room': roomInfo = m.room; if (!m.room.started) renderRoom(); break;
    case 'left': G = null; roomInfo = null; show('lobby'); send({ t: 'rooms' }); loadHistory(); break;
    case 'state': onState(m); break;
    case 'err': toast(m.msg); if (m.resync) onState(m.resync); break;
    case 'games': renderHistory(m.list.map(g => ({ rec: g, online: true }))); break;
  }
}

/* ---------- القائمة ---------- */
function renderRooms(list) {
  const el = $('rooms');
  if (!list.length) { el.innerHTML = '<p class="muted">ما في غرف، سوّي وحدة 👆</p>'; return; }
  el.innerHTML = list.map(r => {
    const taken = r.seats.filter(Boolean).length;
    return `<div class="item"><div class="grow"><b>#${r.id} ${MODE_AR[r.mode]}</b> · ${r.classic ? 'كلاسيك' : 'خاص'} · ${r.time.base}+${r.time.inc}<br><span class="muted">${esc(r.host)} · ${taken}/${r.seats.length} ${r.started ? '· شغالة' : ''}</span></div>` +
      (!r.started && taken < r.seats.length ? `<button class="primary" data-join="${r.id}">انضم</button>` : '') + `<button data-watch="${r.id}">شاهد</button></div>`;
  }).join('');
}
$('rooms').onclick = e => {
  const j = e.target.dataset.join, w = e.target.dataset.watch;
  if (j) send({ t: 'join', id: +j }); if (w) send({ t: 'watch', id: +w });
};
$('btn-create').onclick = () => {
  const [b, i] = $('c-time').value.split(',').map(Number);
  send({ t: 'create', mode: $('c-mode').value, classic: $('c-classic').value === '1', time: { base: b, inc: i } });
};
function renderRoom() {
  const r = roomInfo; if (!r) return;
  show('room');
  $('room-title').textContent = `غرفة #${r.id} · ${MODE_AR[r.mode]} · ${r.classic ? 'كلاسيك' : 'قوانين خاصة'}`;
  const names = r.mode === 'ffa' ? FFA_NAMES : r.mode === 'duo' ? ['أبيض 1', 'أسود 1', 'أبيض 2', 'أسود 2'] : ['أبيض', 'أسود'];
  $('room-seats').innerHTML = r.seats.map((s, i) => `<div class="item"><b>${names[i]}</b><span class="grow">${s ? esc(s.name) + (s.bot ? ' 🤖' : '') : '<span class="muted">فاضي...</span>'}</span></div>`).join('') + '<p class="muted">اللعبة تبدأ أوتوماتيك لما تمتلي المقاعد.</p>';
  $('room-host').classList.toggle('hidden', !(user && r.host === user.name));
}
$('room-botlvl').innerHTML = BOTS.map(b => `<option value="${b.id}">${b.emoji} ${b.name} (${b.elo})</option>`).join('');
$('room-botlvl').value = 3;
$('btn-addbot').onclick = () => send({ t: 'addbot', level: +$('room-botlvl').value });
$('btn-fillbots').onclick = () => send({ t: 'fillbots', level: +$('room-botlvl').value });
$('btn-room-leave').onclick = () => send({ t: 'leave' });

$('bots').innerHTML = BOTS.map(b => `<div class="bot" data-b="${b.id}"><div class="em">${b.emoji}</div><b>${b.name}</b><small>${b.elo} · ${b.bio}</small></div>`).join('');
$('l-coach').innerHTML = '<option value="0">بدون مدرب</option>' + COACHES.map(c => `<option value="${c.id}">${c.emoji} ${c.name}</option>`).join('');
$('bots').onclick = e => { const b = e.target.closest('.bot'); if (b) startLocal(+b.dataset.b); };

/* سجل المراجعة */
let serverHist = [];
function loadHistory() { send({ t: 'games' }); renderHistory(null); }
function localHist() { try { return JSON.parse(localStorage.getItem('pc_local') || '[]'); } catch (e) { return []; } }
function renderHistory(srv) {
  if (srv) serverHist = srv;
  const all = serverHist.concat(localHist().map(r => ({ rec: r, online: false })));
  all.sort((a, b) => b.rec.date - a.rec.date);
  window._hist = all;
  $('history').innerHTML = all.length ? all.slice(0, 15).map((h, i) => {
    const r = h.rec, d = new Date(r.date).toLocaleString('ar', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
    return `<div class="item" data-h="${i}" style="cursor:pointer"><div class="grow"><b>${MODE_AR[r.mode]}</b> · ${esc(r.players.join(' ، '))}<br><span class="muted">${d} · ${r.moves.length} نقلة · ${h.online ? 'أونلاين' : 'ضد بوت'}</span></div><button>راجع</button></div>`;
  }).join('') : '<p class="muted">لسه ما لعبت</p>';
}
$('history').onclick = e => { const it = e.target.closest('[data-h]'); if (it) openReview(window._hist[+it.dataset.h].rec); };
function openReview(rec) {
  show('review');
  Review.open(rec, () => { show('lobby'); });
}

/* ---------- اللعبة (أونلاين + محلي) ---------- */
function seatsNames(S) { return S.ffa ? FFA_NAMES : S.mode === 'duo' ? ['أبيض 1', 'أسود 1', 'أبيض 2', 'أسود 2'] : ['أبيض', 'أسود']; }
function onState(m) {
  const first = !G || G.id !== m.id || !G.online;
  const me = m.seats.findIndex(s => s && !s.bot && user && s.name === user.name);
  const prevPly = G && G.online && G.id === m.id ? G.S.ply : -1;
  G = Object.assign(G && !first ? G : { sel: null }, { online: true, id: m.id, mode: m.mode, classic: m.classic, S: m.state, seats: m.seats, me, last: m.last ? { f: m.last.f, t: m.last.t } : null,
    clocks: m.clocks, clockAt: Date.now(), result: m.result, sans: m.sans, moves: m.moves, timed: true, time: m.time });
  G.sel = null;
  if (first) { show('game'); $('g-over').classList.add('hidden'); setupGameUI(); if (G.classic) Analyzer.initSF(); }
  if (m.last && m.state.ply !== prevPly) (m.last.cap || m.state.ply % 3 ? Snd.move() : Snd.cap());
  renderGame();
  if (G.result) showOver();
}
function startLocal(botId) {
  const mode = $('l-mode').value, classic = $('l-classic').value === '1', coachId = +$('l-coach').value;
  const bot = BOTS.find(b => b.id === botId);
  const game = new CE.Game(mode, { classic });
  const n = game.S.nSeats;
  const seats = [{ name: user ? user.name : 'أنا' }];
  for (let i = 1; i < n; i++) seats.push({ name: 'بوت ' + bot.name, bot: bot.id });
  G = { online: false, local: true, game, id: 'L' + Date.now(), mode, classic, S: game.S, seats, me: 0, last: null, sel: null, clocks: null, result: null, sans: [], moves: [], bot,
    coach: mode === 'duel' && coachId ? COACHES.find(c => c.id === coachId) : null, an: new Map(), date: Date.now() };
  show('game'); $('g-over').classList.add('hidden'); setupGameUI(); renderGame();
  if (classic) Analyzer.initSF();
  botTurn();
}
function setupGameUI() {
  const local = G.local;
  $('btn-hint').classList.toggle('hidden', !(local && G.mode === 'duel'));
  $('coachbox').classList.toggle('hidden', !(local && G.coach));
  $('coachbox').innerHTML = G.coach ? `${G.coach.emoji} <b>${G.coach.name}</b>: يلا نلعب! سأعلّق على كل حركة.` : '';
  $('btn-resign').classList.toggle('hidden', G.me < 0);
}
const myColor = () => (G.me >= 0 ? CE.sideOf(G.S, G.me) : -1);
const isMyTurn = () => G && G.me >= 0 && !G.result && G.S.turn === G.me;
const viewK = () => (G.me < 0 ? 0 : G.S.ffa ? G.me : (CE.sideOf(G.S, G.me) === 1 ? 2 : 0));

function renderGame(extra) {
  const S = G.S; let targets = null;
  if (G.sel != null) {
    targets = new Map();
    for (const m of CE.legalMoves(S)) if (m.f === G.sel) targets.set(m.t, m.m ? 'merge' : S.cells[m.t] ? 'cap' : 'move');
  }
  const side = S.ffa ? S.turn : CE.sideOf(S, S.turn);
  const chk = !S.ffa && CE.inCheck(S, side) ? CE.kingSq(S, side) : -1;
  renderBoard($('board'), S, Object.assign({ viewK: viewK(), sel: G.sel, targets, last: G.last, checkSq: chk, onClick: onSquare }, extra || {}));
  // أسماء ولاعبين
  const nm = seatsNames(S);
  const lines = G.seats.map((s, i) => {
    const alive = !S.ffa || S.alive[i];
    const col = colorFill(S, S.ffa ? i : i % 2);
    return `<div class="item" style="${S.turn === i && !G.result ? 'border-color:var(--pri);background:#f3ebff' : ''};${alive ? '' : 'opacity:.4;text-decoration:line-through'}"><span class="dot" style="background:${col}"></span><b>${nm[i]}</b><span class="grow">${esc(s ? s.name : '?')}${s && s.bot ? ' 🤖' : ''}${i === G.me ? ' (أنت)' : ''}</span><span class="clk" data-seat="${i}"></span></div>`;
  });
  $('g-players').innerHTML = lines.join('');
  if (!S.ffa) {
    const top = G.me >= 0 ? 1 - myColor() : 1, bot = 1 - top;
    const fill = (el, c) => { const ids = G.seats.map((s, i) => [s, i]).filter(([, i]) => i % 2 === c).map(([s, i]) => esc(s ? s.name : '?') + (s && s.bot ? ' 🤖' : '')); el.className = 'player' + (side === c && !G.result ? ' turn' : ''); el.innerHTML = `<span class="dot" style="background:${colorFill(S, c)}"></span>${ids.join(' + ')}<span class="clock" data-side="${c}"></span>`; };
    fill($('p-top'), top); fill($('p-bot'), bot);
    $('p-top').classList.remove('hidden'); $('p-bot').classList.remove('hidden');
  } else { $('p-top').classList.add('hidden'); $('p-bot').classList.add('hidden'); }
  // الحالة
  let st = '';
  if (G.result) st = resultText();
  else if (G.me < 0) st = `👀 مشاهدة · دور ${nm[S.turn]}`;
  else if (isMyTurn()) st = '🟣 دورك' + (chk >= 0 && chk === CE.kingSq(S, side) ? ' — كش!' : '');
  else st = `⏳ دور ${nm[S.turn]} (${esc((G.seats[S.turn] || {}).name || '')})`;
  $('g-status').textContent = st;
  // النقلات
  $('moves').innerHTML = (G.sans || []).map((s, i) => `<span>${!S.ffa && i % 2 === 0 ? (i >> 1) + 1 + '. ' : ''}${s}</span>`).join('');
  $('moves').scrollTop = 1e6;
  tickClocks();
}
function onSquare(i) {
  if (!G || !isMyTurn()) return;
  const S = G.S, p = S.cells[i], mc = myColor();
  if (G.sel != null) {
    const mv = CE.legalMoves(S).find(m => m.f === G.sel && m.t === i);
    if (mv) { const f = G.sel; G.sel = null; return makeMove(mv); }
  }
  if (p && +p[0] === mc) { G.sel = G.sel === i ? null : i; } else G.sel = null;
  renderGame();
}
function makeMove(mv) {
  clearArrow();
  if (G.online) { send({ t: 'move', f: mv.f, to: mv.t, m: mv.m ? 1 : 0 }); return; }
  localPlay(mv, true);
}
function localPlay(mv, byMe) {
  const Spre = G.S, idx = G.moves.length, mover = Spre.turn;
  const res = G.game.play(mv);
  if (!res.ok) return;
  const cap = Spre.cells[mv.t] && !mv.m;
  G.S = G.game.S; G.last = { f: mv.f, t: mv.t }; G.sans = G.game.sans.slice(); G.moves = G.game.moves.slice(); G.result = G.game.result; G.sel = null;
  cap ? Snd.cap() : Snd.move();
  renderGame();
  if (byMe && G.coach) coachComment(idx);
  if (G.result) { Snd.over(); saveLocal(); showOver(); return; }
  botTurn();
}
function botTurn() {
  if (!G || !G.local || G.result) return;
  const seat = G.S.turn, s = G.seats[seat];
  if (!s || !s.bot) return;
  const gid = G.id, ply = G.S.ply;
  const bot = BOTS.find(b => b.id === s.bot);
  setTimeout(async () => {
    if (!G || G.id !== gid || G.S.ply !== ply || G.result) return;
    const mv = await Analyzer.pick(G.S, bot);
    if (!G || G.id !== gid || G.S.ply !== ply || G.result || !mv) return;
    localPlay(mv, false);
  }, 350 + Math.random() * 500);
}
function saveLocal() {
  if (!G.moves.length) return;
  const rec = { id: G.id, date: G.date || Date.now(), mode: G.mode, classic: G.classic, players: G.seats.map(s => s.name), moves: G.moves, result: G.result };
  const l = localHist(); l.push(rec);
  try { localStorage.setItem('pc_local', JSON.stringify(l.slice(-20))); } catch (e) {}
}

/* ---------- المدرب والتلميح ---------- */
let arrowSet = false;
function clearArrow() { arrowSet = false; }
async function cachedAn(S) {
  const k = CE.key(S);
  if (G.an.has(k)) return G.an.get(k);
  const p = CE.status(S).over ? Promise.resolve(null) : Analyzer.analyze(S, { depth: 3, sfDepth: 10 });
  G.an.set(k, p); return p;
}
async function stateAt(i) { let S = CE.newState(G.mode, { classic: G.classic }); for (let j = 0; j < i; j++) S = CE.apply(S, G.moves[j]); return S; }
async function classifyAt(i) {
  const S = await stateAt(i), S1 = CE.apply(S, G.moves[i]);
  const A = await cachedAn(S), An = await cachedAn(S1);
  if (!A) return null;
  let prev = 0;
  if (i > 0) { const r = await classifyAt(i - 1); prev = r ? r.loss : 0; }
  return classifyMove({ S, mv: G.moves[i], A, An, S1, st1: CE.status(S1), prevLoss: prev });
}
async function coachComment(i) {
  const gid = G.id, box = $('coachbox');
  box.innerHTML = `${G.coach.emoji} <i class="muted">أحلل حركتك...</i>`;
  try {
    const r = await classifyAt(i);
    if (!G || G.id !== gid || !r) return;
    const lb = LABELS[r.label], ph = G.coach.say[r.label] || [''];
    box.innerHTML = `${G.coach.emoji} <b>${G.coach.name}</b> <span class="lbl" style="color:${lb.col}">[${lb.sym} ${lb.ar}]</span> ${ph[Math.floor(Math.random() * ph.length)]}`;
  } catch (e) { box.textContent = ''; }
}
$('btn-hint').onclick = async () => {
  if (!isMyTurn()) return toast('مو دورك');
  $('btn-hint').disabled = true;
  try {
    const a = await Analyzer.analyze(G.S, { depth: 3, sfDepth: 10 });
    const b = a.lines[0];
    renderGame({ arrow: { f: b.mv.f, t: b.mv.t, color: '#16a34a' } });
    $('g-status').textContent = '💡 التلميح: ' + CE.san(G.S, b.mv) + (a.engine === 'stockfish' ? ' (Stockfish 19)' : '');
  } finally { $('btn-hint').disabled = false; }
};

/* ---------- ساعات ونهاية ---------- */
const fmt = ms => { ms = Math.max(0, ms); const s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function tickClocks() {
  if (!G) return;
  const S = G.S, n = S.ffa ? 4 : 2;
  const val = ci => {
    if (!G.clocks) return '∞';
    let v = G.clocks[ci];
    const turnCi = S.ffa ? S.turn : S.turn % 2;
    if (!G.result && turnCi === ci) v -= Date.now() - G.clockAt;
    return fmt(v);
  };
  document.querySelectorAll('[data-seat]').forEach(e => { const i = +e.dataset.seat; e.textContent = val(S.ffa ? i : i % 2); });
  document.querySelectorAll('[data-side]').forEach(e => { e.textContent = val(+e.dataset.side); });
}
setInterval(tickClocks, 250);

function resultText() {
  const r = G.result, nm = seatsNames(G.S), reason = REASON_AR[r.reason] || r.reason;
  if (G.S.ffa) {
    if (r.winner === -2) return `${nm[r.seat]} استسلم`;
    return `🏆 فاز ${nm[r.winner]} (${esc((G.seats[r.winner] || {}).name || '')}) — ${reason}`;
  }
  if (r.winner === -1) return `🤝 تعادل — ${reason}`;
  const team = G.mode === 'duo' ? `فريق ${nm[r.winner]}` : nm[r.winner];
  return `🏆 فاز ${team} — ${reason}`;
}
function showOver() {
  const o = $('g-over'), canRev = true;
  let html = `<div class="card"><h2>انتهت اللعبة</h2><p>${resultText()}</p>`;
  if (G.moves && G.moves.length) html += `<div class="row center"><button id="ov-review" class="primary">📊 مراجعة اللعبة</button></div>`;
  html += `<div class="row center"><button id="ov-close">عرض الرقعة</button><button id="ov-leave" class="ghost">رجوع للقائمة</button></div></div>`;
  o.innerHTML = html; o.classList.remove('hidden');
  const rec = { mode: G.mode, classic: G.classic, players: G.seats.map(s => s.name), moves: G.moves, result: G.result, date: Date.now() };
  if ($('ov-review')) $('ov-review').onclick = () => { o.classList.add('hidden'); openReview(rec); };
  $('ov-close').onclick = () => o.classList.add('hidden');
  $('ov-leave').onclick = leaveGame;
}
function leaveGame() {
  $('g-over').classList.add('hidden');
  if (G && G.online) { send({ t: 'leave' }); return; }
  G = null; show('lobby'); loadHistory();
}
$('btn-g-leave').onclick = () => {
  if (G && !G.result && G.online && G.me >= 0 && !confirm('الخروج = استسلام. متأكد؟')) return;
  leaveGame();
};
$('btn-resign').onclick = () => {
  if (!G || G.result || !confirm('تستسلم؟')) return;
  if (G.online) send({ t: 'resign' });
  else { G.game.resign(G.me); G.result = G.game.result; renderGame(); saveLocal(); showOver(); }
};

/* ---------- الدخول ---------- */
const cred = () => ({ user: $('in-user').value.trim(), pass: $('in-pass').value });
$('btn-login').onclick = () => send(Object.assign({ t: 'login' }, cred()));
$('btn-register').onclick = () => send(Object.assign({ t: 'register' }, cred()));
$('btn-guest').onclick = () => send({ t: 'guest' });
$('in-pass').onkeydown = e => { if (e.key === 'Enter') $('btn-login').click(); };

/* ---------- الإعدادات ---------- */
function previewBoard() {
  const S = CE.newState('duel'); S.cells.fill(null);
  S.cells[0] = '0R'; S.cells[1] = '0N'; S.cells[2] = '0NB'; S.cells[3] = '0Q'; S.cells[4] = '0K'; S.cells[5] = '0C'; S.cells[6] = '0P';
  S.cells[56] = '1R'; S.cells[57] = '1C'; S.cells[58] = '1B'; S.cells[59] = '1Q'; S.cells[60] = '1K'; S.cells[61] = '1RN'; S.cells[62] = '1P';
  const mini = CE.newState('duel'); mini.cells = new Array(64).fill(null);
  // نعرض 4x2 فقط لتصغير المعاينة: نستعمل رقعة 8x8 كاملة بس بقطع قليلة
  renderBoard($('st-preview'), S, { viewK: 0 });
}
function applySettingsUI() {
  const v = Settings.v;
  $('st-piece').value = v.piece; $('st-board').value = v.board; $('st-coords').value = v.coords; $('st-sound').checked = v.sound; $('st-hints').checked = v.hints;
}
$('btn-settings').onclick = () => { applySettingsUI(); $('modal-settings').classList.remove('hidden'); previewBoard(); };
$('st-close').onclick = () => { $('modal-settings').classList.add('hidden'); if (G) renderGame(); };
function onSetting() {
  Object.assign(Settings.v, { piece: $('st-piece').value, board: $('st-board').value, coords: $('st-coords').value, sound: $('st-sound').checked, hints: $('st-hints').checked });
  Settings.save(); previewBoard();
  if (user && !user.guest) send({ t: 'settings', settings: Settings.v });
}
['st-piece', 'st-board', 'st-coords', 'st-sound', 'st-hints'].forEach(id => $(id).onchange = onSetting);
$('st-logout').onclick = () => { send({ t: 'logout', token }); try { localStorage.removeItem('pc_token'); } catch (e) {} token = null; $('modal-settings').classList.add('hidden'); G = null; };
$('modal-settings').onclick = e => { if (e.target.id === 'modal-settings') $('st-close').click(); };
window.addEventListener('resize', () => { if (G && !$('s-game').classList.contains('hidden')) renderGame(); });

applySettingsUI();
connect();
