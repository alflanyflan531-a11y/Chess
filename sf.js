/* محلل موحّد: Stockfish 19 (للوضع الكلاسيكي) أو المحرك الداخلي (للقوانين الخاصة) */
const Analyzer = (() => {
  const MATE_CP = 3000;
  let sf = null, sfReady = null, sfOK = false, sfBusy = Promise.resolve();
  const ew = new Worker('engine-worker.js'); let eid = 0; const pend = new Map();
  ew.onmessage = e => { const p = pend.get(e.data.id); if (p) { pend.delete(e.data.id); p(e.data); } };
  const callW = o => new Promise(r => { const id = ++eid; pend.set(id, r); ew.postMessage(Object.assign({ id }, o)); });

  function initSF() {
    if (sfReady) return sfReady;
    sfReady = new Promise(res => {
      try {
        sf = new Worker('/sf/stockfish-19-lite-single.js');
        const t = setTimeout(() => { sfOK = false; res(false); }, 12000);
        sf.onerror = () => { clearTimeout(t); sfOK = false; res(false); };
        sf.onmessage = e => {
          const l = String(e.data);
          if (l === 'uciok') sf.postMessage('isready');
          if (l === 'readyok') { clearTimeout(t); sfOK = true; sf.onmessage = null; sf.postMessage('setoption name MultiPV value 2'); res(true); }
        };
        sf.postMessage('uci');
      } catch (e) { res(false); }
    });
    return sfReady;
  }
  function sfAnalyze(fen, depth) {
    // تسلسل الطلبات (Stockfish يحلل موقع واحد بالمرة)
    const run = () => new Promise(res => {
      const lines = {};
      sf.onmessage = e => {
        const l = String(e.data);
        if (l.startsWith('info') && l.includes(' pv ')) {
          const mp = +(/multipv (\d+)/.exec(l) || [0, 1])[1];
          const sc = /score (cp|mate) (-?\d+)/.exec(l);
          const pv = /pv ([a-h][1-8][a-h][1-8])/.exec(l);
          if (sc && pv) {
            let cp = sc[1] === 'cp' ? +sc[2] : Math.sign(+sc[2]) * (MATE_CP - Math.min(50, Math.abs(+sc[2])) * 5);
            lines[mp] = { uci: pv[1], cp: Math.max(-MATE_CP, Math.min(MATE_CP, cp)) };
          }
        } else if (l.startsWith('bestmove')) { sf.onmessage = null; res(Object.keys(lines).sort().map(k => lines[k])); }
      };
      sf.postMessage('ucinewgame');
      sf.postMessage('position fen ' + fen);
      sf.postMessage('go depth ' + depth);
    });
    sfBusy = sfBusy.then(run, run);
    return sfBusy;
  }
  const uciToMove = (S, u) => {
    const f = (u.charCodeAt(0) - 97) + (+u[1] - 1) * 8, t = (u.charCodeAt(2) - 97) + (+u[3] - 1) * 8;
    return CE.legalMoves(S).find(m => m.f === f && m.t === t);
  };
  const clamp = v => Math.max(-MATE_CP, Math.min(MATE_CP, v >= 90000 ? MATE_CP : v <= -90000 ? -MATE_CP : v));

  // يرجع { engine:'stockfish'|'builtin', lines:[{mv,cp}] } من وجهة اللاعب صاحب الدور
  async function analyze(S, opts) {
    opts = opts || {};
    const fen = S.classic ? CE.toFEN(S) : null;
    if (fen && !opts.noSF) {
      if (await initSF()) {
        const raw = await sfAnalyze(fen, opts.sfDepth || 11);
        const lines = raw.map(r => ({ mv: uciToMove(S, r.uci), cp: r.cp })).filter(r => r.mv);
        if (lines.length) return { engine: 'stockfish', lines };
      }
    }
    const r = await callW({ cmd: 'score', state: S, depth: opts.depth || 3 });
    return { engine: 'builtin', lines: (r.lines || []).map(l => ({ mv: l.mv, cp: clamp(l.cp) })) };
  }
  function pick(S, level) { return callW({ cmd: 'pick', state: S, level }).then(r => r.mv); }
  return { analyze, pick, initSF, isSF: () => sfOK, MATE_CP };
})();
