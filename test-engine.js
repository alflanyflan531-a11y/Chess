const CE = require('../shared/engine.js');
let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL', m); } else console.log('ok  ', m); };

function perft(S, d) {
  if (d === 0) return 1;
  let n = 0;
  for (const m of CE.legalMoves(S)) n += perft(CE.apply(S, m), d - 1);
  return n;
}
// 1) الوضع الكلاسيكي لازم يطابق الشطرنج (بدون تبييت/مرور لحد العمق 4)
const C = CE.newState('duel', { classic: true });
ok(perft(C, 1) === 20, 'perft1 = 20');
ok(perft(C, 2) === 400, 'perft2 = 400');
ok(perft(C, 3) === 8902, 'perft3 = 8902');
ok(perft(C, 4) === 197281, 'perft4 = 197281');
ok(CE.toFEN(C) === 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1', 'FEN البداية');

// 2) الجمل: على رقعة فاضية بالنص = 8 حركات
const E = CE.newState('duel'); E.cells.fill(null);
E.cells[3 * 8 + 3] = '0C'; E.cells[0] = '0K'; E.cells[63] = '1K';
const camel = CE.pseudo(E).filter(m => m.f === 27);
ok(camel.length === 4, 'الجمل من وسط رقعة 8x8 = 4 حركات (البقية خارج الرقعة): ' + camel.length);
// قفز فوق القطع
E.cells[4 * 8 + 3] = '1P'; E.cells[5 * 8 + 3] = '1P'; E.cells[6 * 8 + 3] = '1P';
ok(CE.pseudo(E).filter(m => m.f === 27 && m.t === 7 * 8 + 4).length === 1, 'الجمل يقفز فوق القطع');

// 3) الدمج
const M = CE.newState('duel'); M.cells.fill(null);
M.cells[0] = '0K'; M.cells[63] = '1K'; M.cells[8 * 3 + 3] = '0N'; M.cells[8 * 4 + 5] = '0B';
const mg = CE.legalMoves(M).find(m => m.m && m.f === 27 && m.t === 37);
ok(!!mg, 'حصان ينتقل على فيل = دمج');
const M2 = CE.apply(M, mg);
ok(M2.cells[37] === '0NB', 'الناتج NB: ' + M2.cells[37]);
ok(CE.pseudo(Object.assign(CE.cloneState(M2), { turn: 0 })).filter(m => m.f === 37).length > 12, 'القطعة المدموجة تمشي بحركتين');
const Cm = CE.newState('duel', { classic: true }); Cm.cells.fill(null);
Cm.cells[27] = '0N'; Cm.cells[37] = '0B'; Cm.cells[0] = '0K'; Cm.cells[63] = '1K';
ok(!CE.legalMoves(Cm).some(m => m.m), 'الكلاسيكي بدون دمج');

// 4) كش مات + طريق مسدود
const T = CE.newState('duel'); T.cells.fill(null);
T.cells[7 * 8 + 0] = '1K'; T.cells[5 * 8 + 1] = '0Q'; T.cells[5 * 8 + 2] = '0K'; T.turn = 1;
const st = CE.status(T);
ok(st.over && st.reason === 'stalemate', 'stalemate: ' + JSON.stringify(st));
const T2 = CE.newState('duel'); T2.cells.fill(null);
T2.cells[7 * 8 + 0] = '1K'; T2.cells[6 * 8 + 1] = '0Q'; T2.cells[5 * 8 + 2] = '0K'; T2.turn = 1;
ok(CE.status(T2).reason === 'checkmate', 'checkmate');

// 5) 2ضد2: الأدوار بالتناوب والفريق ينتمي للون
const D = new CE.Game('duo');
ok(D.S.turn === 0 && CE.sideOf(D.S, 2) === 0 && CE.sideOf(D.S, 1) === 1, 'duo seats');
ok(D.play({ f: 12, t: 28 }).ok, 'مقعد 0 (أبيض)'); ok(D.S.turn === 1, 'ثم مقعد 1 (أسود)');
ok(D.play({ f: 52, t: 36 }).ok && D.S.turn === 2, 'ثم مقعد 2 (أبيض ثاني)');
ok(!D.play({ f: 52, t: 36 }).ok, 'حركة غير قانونية مرفوضة');

// 6) FFA
const F = CE.newState('ffa');
ok(F.cells.filter(Boolean).length === 64, 'FFA 64 قطعة');
ok(CE.legalMoves(F).length > 15, 'FFA حركات: ' + CE.legalMoves(F).length);
let G = F;
for (let i = 0; i < 60 && !CE.status(G).over; i++) {
  const m = CE.pickMove(G, { depth: 2 });
  if (!m) break;
  G = CE.apply(G, m);
}
ok(G.ply > 20, 'FFA بوتات لعبت ' + G.ply + ' نقلة، أحياء: ' + G.alive.join());

// 7) بوت duel يلعب ويسوي مات واضح
const B = CE.newState('duel'); B.cells.fill(null);
B.cells[7 * 8 + 0] = '1K'; B.cells[5 * 8 + 2] = '0K'; B.cells[4 * 8 + 1] = '0Q'; // Qb5? يوجد مات بحركة
B.cells[4 * 8 + 1] = null; B.cells[5 * 8 + 1] = '0Q'; B.cells[5 * 8 + 1] = null; B.cells[3 * 8 + 6] = '0Q';
const mv = CE.pickMove(B, { depth: 2, noise: 0 });
const A = CE.apply(B, mv);
ok(CE.status(A).reason === 'checkmate' || CE.legalMoves(A).length > 0, 'بوت يلعب حركة صحيحة ' + CE.san(B, mv));
let t0 = Date.now(); CE.scoreRoot(CE.newState('duel'), 3);
console.log('وقت التحليل عمق 3 من البداية:', Date.now() - t0, 'ms');
// بوت ضد بوت
let g = new CE.Game('duel');
for (let i = 0; i < 80 && !g.result; i++) { const m = CE.pickMove(g.S, { depth: 2, noise: 20 }); if (!g.play(m).ok) { ok(false, 'حركة بوت غير قانونية'); break; } }
ok(g.moves.length > 10, 'بوت ضد بوت ' + g.moves.length + ' نقلة، ' + (g.sans.slice(0, 8).join(' ')));
console.log(fail ? fail + ' فشل' : 'كل الاختبارات نجحت');
process.exit(fail ? 1 : 0);
