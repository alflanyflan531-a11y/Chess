/* محرك القوانين المشترك (يشتغل بالسيرفر والمتصفح)
 * أوضاع: duel (1ضد1) | duo (2ضد2، كل فريق قطع وحدة) | ffa (4 لاعبين، رقعة صليب 14x14)
 * القطع: P بيدق، N حصان، B فيل، R رخ، Q وزير، K ملك، C جمل (قفزة 4+1، يقفز فوق القطع)
 * الدمج: قطعة (غير ملك/بيدق) تنتقل على قطعة صديقة مختلفة النوع فتندمج وتمشي بحركات الاثنين.
 * ملاحظة: بدون تبييت وبدون أخذ بالمرور (عشان تطابق Stockfish بالوضع الكلاسيكي بالضبط).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CE = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const KING = ORTH.concat(DIAG);
  const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
  const CM = [[4, 1], [4, -1], [-4, 1], [-4, -1], [1, 4], [1, -4], [-1, 4], [-1, -4]];
  const FDIR = [[0, 1], [1, 0], [0, -1], [-1, 0]]; // اتجاه البيدق للـ FFA
  const VAL = { P: 100, N: 300, B: 320, R: 500, Q: 900, C: 350, K: 0 };
  const MATE = 100000;
  const FILES = 'abcdefghijklmn';

  /* ---------- بناء اللعبة ---------- */
  function newState(mode, opts) {
    opts = opts || {};
    const ffa = mode === 'ffa';
    const w = ffa ? 14 : 8;
    const classic = !!opts.classic;
    const S = {
      mode, w, h: w, ffa, classic,
      cells: new Array(w * w).fill(null),
      turn: 0, nSeats: mode === 'duel' ? 2 : 4,
      alive: [true, true, true, true],
      hm: 0, ply: 0
    };
    const back = (classic ? 'RNBQKBNR' : 'RNBQKBCR').split('');
    if (!ffa) {
      for (let x = 0; x < 8; x++) {
        S.cells[x] = '0' + back[x];
        S.cells[8 + x] = '0P';
        S.cells[48 + x] = '1P';
        S.cells[56 + x] = '1' + back[x];
      }
    } else {
      for (let i = 0; i < 8; i++) {
        const a = 3 + i;
        S.cells[0 * 14 + a] = '0' + back[i]; S.cells[1 * 14 + a] = '0P';
        S.cells[(3 + i) * 14 + 0] = '1' + back[i]; S.cells[(3 + i) * 14 + 1] = '1P';
        S.cells[13 * 14 + (10 - i)] = '2' + back[i]; S.cells[12 * 14 + (10 - i)] = '2P';
        S.cells[(10 - i) * 14 + 13] = '3' + back[i]; S.cells[(10 - i) * 14 + 12] = '3P';
      }
    }
    return S;
  }
  function validSq(S, x, y) {
    if (x < 0 || y < 0 || x >= S.w || y >= S.h) return false;
    if (S.ffa && (x < 3 || x > 10) && (y < 3 || y > 10)) return false;
    return true;
  }
  const sideOf = (S, seat) => (S.mode === 'duo' ? seat % 2 : seat);
  const sqName = (S, i) => FILES[i % S.w] + (((i / S.w) | 0) + 1);
  const cloneState = S => Object.assign({}, S, { cells: S.cells.slice(), alive: S.alive.slice() });

  function pawnDir(S, c) { return S.ffa ? FDIR[c] : (c === 0 ? [0, 1] : [0, -1]); }
  function pawnRank(S, c, x, y) {
    if (!S.ffa) return c === 0 ? y : 7 - y;
    return c === 0 ? y : c === 1 ? x : c === 2 ? 13 - y : 13 - x;
  }
  const promoRank = S => (S.ffa ? 8 : 7);

  /* ---------- توليد الحركات ---------- */
  // attack=true: يرجع المربعات المهاجَمة فقط (أرقام). غير هيك: كائنات حركة {f,t,m,p}
  function gen(S, i, attack, out) {
    const p = S.cells[i], col = p.charCodeAt(0) - 48, types = p.slice(1);
    const x = i % S.w, y = (i / S.w) | 0, w = S.w;
    const canMerge = !attack && !S.classic && types.length === 1 && types !== 'K' && types !== 'P';
    const seen = new Set();
    const add = (j, m, pr) => {
      const k = j * 4 + m * 2 + pr;
      if (seen.has(k)) return; seen.add(k);
      out.push(attack ? j : { f: i, t: j, m, p: pr });
    };
    const land = (nx, ny) => {
      const j = ny * w + nx, q = S.cells[j];
      if (!q) { add(j, 0, 0); return false; }
      if (q.charCodeAt(0) - 48 !== col) { add(j, 0, 0); return true; }
      if (canMerge && q.length === 2 && q[1] !== 'K' && q[1] !== 'P' && q[1] !== types) add(j, 1, 0);
      return true;
    };
    for (let ti = 0; ti < types.length; ti++) {
      const t = types[ti];
      if (t === 'R' || t === 'B' || t === 'Q') {
        const dirs = t === 'R' ? ORTH : t === 'B' ? DIAG : KING;
        for (const d of dirs) {
          let nx = x + d[0], ny = y + d[1];
          while (validSq(S, nx, ny)) { if (land(nx, ny)) break; nx += d[0]; ny += d[1]; }
        }
      } else if (t === 'N' || t === 'C' || t === 'K') {
        const dirs = t === 'N' ? KN : t === 'C' ? CM : KING;
        for (const d of dirs) {
          const nx = x + d[0], ny = y + d[1];
          if (validSq(S, nx, ny)) land(nx, ny);
        }
      } else if (t === 'P') {
        const f = pawnDir(S, col), r = pawnRank(S, col, x, y);
        const promo = pawnRank(S, col, x + f[0], y + f[1]) === promoRank(S) ? 1 : 0;
        if (!attack) {
          let nx = x + f[0], ny = y + f[1];
          if (validSq(S, nx, ny) && !S.cells[ny * w + nx]) {
            add(ny * w + nx, 0, promo);
            nx += f[0]; ny += f[1];
            if (r === 1 && validSq(S, nx, ny) && !S.cells[ny * w + nx]) add(ny * w + nx, 0, 0);
          }
        }
        for (const s of [1, -1]) {
          const nx = x + f[0] + s * f[1], ny = y + f[1] + s * f[0];
          if (!validSq(S, nx, ny)) continue;
          const j = ny * w + nx, q = S.cells[j];
          if (attack) add(j, 0, 0);
          else if (q && q.charCodeAt(0) - 48 !== col) add(j, 0, promo);
        }
      }
    }
  }

  function pseudo(S) {
    const out = [], c = sideOf(S, S.turn);
    for (let i = 0; i < S.cells.length; i++) {
      const p = S.cells[i];
      if (p && p.charCodeAt(0) - 48 === c) gen(S, i, false, out);
    }
    return out;
  }
  function attacked(S, sq, byColor) {
    const tmp = [];
    for (let i = 0; i < S.cells.length; i++) {
      const p = S.cells[i];
      if (!p || p.charCodeAt(0) - 48 !== byColor) continue;
      tmp.length = 0; gen(S, i, true, tmp);
      if (tmp.indexOf(sq) >= 0) return true;
    }
    return false;
  }
  function attackedByOthers(S, sq, myColor) {
    for (let c = 0; c < 4; c++) if (c !== myColor && S.alive[c] && attacked(S, sq, c)) return true;
    return false;
  }
  function kingSq(S, c) {
    const k = c + 'K';
    return S.cells.indexOf(k);
  }
  function inCheck(S, c) {
    const k = kingSq(S, c);
    return k >= 0 && attacked(S, k, 1 - c);
  }

  /* ---------- تنفيذ حركة ---------- */
  function apply(S, mv) {
    const N = cloneState(S);
    const p = S.cells[mv.f], q = S.cells[mv.t];
    const mc = p[0];
    let np = p;
    if (mv.m) np = mc + p.slice(1) + q.slice(1);
    else if (mv.p) np = mc + 'Q';
    N.cells[mv.t] = np; N.cells[mv.f] = null;
    const capture = q && !mv.m;
    N.hm = (capture || mv.m || p[1] === 'P') ? 0 : S.hm + 1;
    N.ply = S.ply + 1;
    if (capture && S.ffa && q[1] === 'K') {
      const dead = q.charCodeAt(0) - 48;
      N.alive[dead] = false;
      for (let i = 0; i < N.cells.length; i++) if (N.cells[i] && N.cells[i][0] === q[0]) N.cells[i] = null;
    }
    let t = (S.turn + 1) % S.nSeats, guard = 0;
    while (S.ffa && !N.alive[t] && guard++ < 5) t = (t + 1) % S.nSeats;
    N.turn = t;
    return N;
  }

  function legalMoves(S) {
    const ps = pseudo(S);
    if (S.ffa) return ps;
    const c = sideOf(S, S.turn), out = [];
    for (const mv of ps) {
      const N = apply(S, mv);
      if (!inCheck(N, c)) out.push(mv);
    }
    return out;
  }

  function material(S, c) {
    let s = 0;
    for (const p of S.cells) if (p && p.charCodeAt(0) - 48 === c) for (const t of p.slice(1)) s += VAL[t];
    return s;
  }

  function status(S) {
    if (S.ffa) {
      const al = [0, 1, 2, 3].filter(c => S.alive[c]);
      if (al.length === 1) return { over: true, winner: al[0], reason: 'lastking' };
      if (S.ply >= 300) {
        let b = al[0];
        for (const c of al) if (material(S, c) > material(S, b)) b = c;
        return { over: true, winner: b, reason: 'material' };
      }
      return { over: false };
    }
    const c = sideOf(S, S.turn);
    const legal = legalMoves(S);
    if (!legal.length) {
      if (inCheck(S, c)) return { over: true, winner: 1 - c, reason: 'checkmate' };
      return { over: true, winner: -1, reason: 'stalemate' };
    }
    if (S.hm >= 100) return { over: true, winner: -1, reason: '50move' };
    // مادة غير كافية: ملك ضد ملك (+ قطعة صغيرة وحدة)
    const rest = S.cells.filter(p => p && p[1] !== 'K');
    if (rest.length === 0 || (rest.length === 1 && 'NBC'.includes(rest[0][1]) && rest[0].length === 2))
      return { over: true, winner: -1, reason: 'insufficient' };
    return { over: false };
  }
  const key = S => S.turn + S.cells.map(p => p || '.').join(',');

  /* ---------- كتابة الحركة وFEN ---------- */
  function san(S, mv) {
    const p = S.cells[mv.f], q = S.cells[mv.t], types = p.slice(1);
    const dest = sqName(S, mv.t);
    let s;
    if (types === 'P') {
      s = (q ? sqName(S, mv.f)[0] + 'x' : '') + dest + (mv.p ? '=Q' : '');
    } else {
      s = types + (mv.m ? '+' : q ? 'x' : '') + dest;
    }
    if (!S.ffa) {
      const N = apply(S, mv), c = sideOf(N, N.turn);
      if (inCheck(N, c)) s += legalMoves(N).length ? '+' : '#';
    }
    return s;
  }
  function toFEN(S) {
    if (S.ffa) return null;
    const rows = [];
    for (let y = 7; y >= 0; y--) {
      let r = '', e = 0;
      for (let x = 0; x < 8; x++) {
        const p = S.cells[y * 8 + x];
        if (!p) { e++; continue; }
        if (p.length !== 2 || p[1] === 'C') return null;
        if (e) { r += e; e = 0; }
        r += p[0] === '0' ? p[1] : p[1].toLowerCase();
      }
      if (e) r += e;
      rows.push(r);
    }
    return rows.join('/') + ' ' + (sideOf(S, S.turn) === 0 ? 'w' : 'b') + ' - - ' + S.hm + ' ' + (1 + (S.ply >> 1));
  }

  /* ---------- التقييم والبحث ---------- */
  function evaluate(S) {
    // من وجهة نظر الدور الحالي
    let sc = 0; const me = sideOf(S, S.turn), n = S.w;
    for (let i = 0; i < S.cells.length; i++) {
      const p = S.cells[i]; if (!p) continue;
      const c = p.charCodeAt(0) - 48, x = i % n, y = (i / n) | 0;
      const cx = 3.5 - Math.abs(x - 3.5), cy = 3.5 - Math.abs(y - 3.5);
      let v = 0;
      for (let k = 1; k < p.length; k++) {
        const t = p[k]; v += VAL[t];
        if (t === 'P') v += pawnRank(S, c, x, y) * 6 + cx * 3;
        else if (t === 'N' || t === 'C' || t === 'B') v += (cx + cy) * 5;
        else if (t === 'Q' || t === 'R') v += (cx + cy) * 1.5;
      }
      if (p.length === 3) v -= 25; // الدمج يخسّر مرونة قليلاً
      sc += c === me ? v : -v;
    }
    return sc;
  }
  const TV = t => VAL[t] || 0;
  function pieceV(p) { let v = 0; for (let k = 1; k < p.length; k++) v += TV(p[k]); return v; }
  function order(S, moves) {
    for (const m of moves) {
      const q = S.cells[m.t], p = S.cells[m.f];
      m.s = (q && !m.m ? 10 * pieceV(q) - pieceV(p) + 1000 : 0) + (m.p ? 800 : 0) + (m.m ? 50 : 0);
    }
    moves.sort((a, b) => b.s - a.s);
  }
  let NODES = 0, NODE_LIMIT = 150000;
  function qs(S, alpha, beta, ply, qd) {
    NODES++;
    const stand = evaluate(S);
    if (qd <= 0 || NODES > NODE_LIMIT) return stand;
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    const ms = pseudo(S).filter(m => (S.cells[m.t] && !m.m) || m.p);
    order(S, ms);
    for (const m of ms) {
      const q = S.cells[m.t];
      if (q && q[1] === 'K') return MATE - ply;
      const sc = -qs(apply(S, m), -beta, -alpha, ply + 1, qd - 1);
      if (sc >= beta) return sc;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }
  function search(S, d, alpha, beta, ply) {
    NODES++;
    if (d <= 0 || NODES > NODE_LIMIT) return qs(S, alpha, beta, ply, 4);
    const ms = pseudo(S);
    if (!ms.length) return 0;
    order(S, ms);
    let best = -Infinity;
    for (const m of ms) {
      const q = S.cells[m.t];
      if (q && q[1] === 'K' && !m.m) return MATE - ply;
      const sc = -search(apply(S, m), d - 1, -beta, -alpha, ply + 1);
      if (sc > best) best = sc;
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) break;
    }
    return best;
  }
  // يعطي كل الحركات القانونية بدرجاتها (من وجهة الدور الحالي) مرتبة من الأفضل
  function scoreRoot(S, depth) {
    NODES = 0; NODE_LIMIT = 60000 * Math.max(1, depth) * Math.max(1, depth);
    const moves = legalMoves(S), res = [];
    for (const m of moves) {
      const N = apply(S, m);
      let sc;
      const q = S.cells[m.t];
      if (S.ffa) sc = 0;
      else {
        const next = legalMoves(N);
        if (!next.length) sc = inCheck(N, sideOf(N, N.turn)) ? MATE : 0;
        else sc = -search(N, depth - 1, -Infinity, Infinity, 1);
      }
      res.push({ mv: { f: m.f, t: m.t, m: m.m, p: m.p }, cp: sc });
    }
    res.sort((a, b) => b.cp - a.cp);
    return res;
  }

  /* بوت FFA: طمّاع مع حذر */
  function ffaPick(S, level) {
    const c = S.turn, ms = pseudo(S);
    let best = null, bs = -1e9;
    for (const m of ms) {
      const p = S.cells[m.f], q = S.cells[m.t];
      let sc = Math.random() * (30 + (3 - level.depth) * 60);
      if (q && !m.m) sc += (q[1] === 'K' ? 5000 : pieceV(q)) * 1.2;
      if (m.m) sc += 40;
      if (m.p) sc += 700;
      if (level.depth >= 2 && attackedByOthers(apply(S, m), m.t, c)) sc -= pieceV(p) * 0.9;
      const x = m.t % S.w, y = (m.t / S.w) | 0;
      sc += (6.5 - Math.abs(x - 6.5)) + (6.5 - Math.abs(y - 6.5));
      if (sc > bs) { bs = sc; best = m; }
    }
    return best && { f: best.f, t: best.t, m: best.m, p: best.p };
  }
  // level: {depth, noise, blunder}
  function pickMove(S, level) {
    if (S.ffa) return ffaPick(S, level);
    const sc = scoreRoot(S, level.depth);
    if (!sc.length) return null;
    if (Math.random() < (level.blunder || 0)) {
      const k = Math.min(sc.length, 6);
      return sc[Math.floor(Math.random() * k)].mv;
    }
    let best = null, bv = -Infinity;
    for (const r of sc) {
      const v = r.cp + (Math.random() - 0.5) * 2 * (level.noise || 0);
      if (v > bv) { bv = v; best = r; }
    }
    return best.mv;
  }

  /* ---------- كائن لعبة (يتحقق من الحركات ويسجّل التاريخ) ---------- */
  class Game {
    constructor(mode, opts) {
      this.S = newState(mode, opts);
      this.moves = []; this.sans = [];
      this.keys = new Map(); this.keys.set(key(this.S), 1);
      this.result = null;
    }
    legal() { return legalMoves(this.S); }
    play(mv) {
      if (this.result) return { ok: false, err: 'over' };
      const ok = this.legal().find(m => m.f === mv.f && m.t === mv.t && !!m.m === !!mv.m);
      if (!ok) return { ok: false, err: 'illegal' };
      const s = san(this.S, ok);
      const mover = this.S.turn;
      this.S = apply(this.S, ok);
      this.moves.push({ f: ok.f, t: ok.t, m: ok.m, p: ok.p });
      this.sans.push(s);
      const k = key(this.S), n = (this.keys.get(k) || 0) + 1;
      this.keys.set(k, n);
      let st = status(this.S);
      if (!st.over && n >= 3) st = { over: true, winner: -1, reason: 'repetition' };
      if (st.over) { this.result = st; }
      return { ok: true, san: s, mover, status: st };
    }
    resign(seat) {
      if (this.result) return;
      this.result = this.S.ffa ? { over: true, winner: -2, reason: 'resign', seat } : { over: true, winner: 1 - sideOf(this.S, seat), reason: 'resign' };
    }
  }

  return {
    VAL, MATE, FILES, newState, validSq, sideOf, sqName, cloneState, gen, pseudo, legalMoves, apply, status,
    inCheck, attacked, kingSq, material, key, san, toFEN, evaluate, scoreRoot, pickMove, Game, pawnRank
  };
});
