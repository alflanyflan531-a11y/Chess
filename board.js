/* رسم الرقعة والقطع + الإعدادات */
const Settings = {
  v: { piece: 'glyph', board: 'purple', coords: 'edge', sound: true, hints: true },
  load() { try { Object.assign(this.v, JSON.parse(localStorage.getItem('pc_settings') || '{}')); } catch (e) {} },
  save() { try { localStorage.setItem('pc_settings', JSON.stringify(this.v)); } catch (e) {} }
};
Settings.load();

const THEMES = {
  purple: ['#f5f0ff', '#8e5fd0'], violet: ['#e9e3f7', '#5b3a9a'],
  lilac: ['#ffffff', '#b794f4'], night: ['#cfc3e8', '#3d2a63']
};
const GLYPH = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };
const CAMEL_SVG = '<svg viewBox="0 0 100 100"><path d="M10 88 L10 60 C10 52 18 48 24 50 C24 38 32 34 38 42 C42 34 52 34 56 44 L64 46 C66 36 68 26 74 20 C78 17 86 19 88 24 L94 30 L86 34 C84 34 80 33 78 35 C76 42 74 50 72 58 L72 88 L64 88 L62 66 L40 66 L38 88 L30 88 L28 68 L20 88 Z"/></svg>';
const FFA_COL = ['#e5484d', '#3b82f6', '#f5c518', '#30a46c'];
const FFA_NAMES = ['الأحمر', 'الأزرق', 'الأصفر', 'الأخضر'];
const colorFill = (S, c) => (S.ffa ? FFA_COL[c] : (c === 0 ? '#ffffff' : '#2a1740'));
const colorStroke = (S, c) => (S.ffa ? '#1b1230' : (c === 0 ? '#2a1740' : '#ffffff'));

function glyphOf(t, style) {
  if (style === 'letters') return t;
  return t === 'C' ? CAMEL_SVG : GLYPH[t];
}
function pieceHTML(S, p, style) {
  const c = +p[0], ts = p.slice(1);
  const g = t => (t === 'C' && style !== 'letters') ? CAMEL_SVG : `<span class="g">${glyphOf(t, style)}</span>`;
  const sub = ts.length > 1 ? `<span class="sub">${ts[1] === 'C' && style !== 'letters' ? CAMEL_SVG : (style === 'letters' ? ts[1] : GLYPH[ts[1]])}</span>` : '';
  return `<div class="pc ${style}" style="--fill:${colorFill(S, c)};--stroke:${colorStroke(S, c)}">${g(ts[0])}${sub}</div>`;
}
function rotView(n, x, y, k) { for (let i = 0; i < k; i++) { const nx = n - 1 - y; y = x; x = nx; } return [x, y]; }

/* opts: viewK, sel, targets:Map(sq->'move'|'cap'|'merge'), last:{f,t}, checkSq, arrow:{f,t,color}, onClick */
function renderBoard(el, S, opts) {
  opts = opts || {};
  const n = S.w, k = opts.viewK || 0, st = Settings.v;
  const th = THEMES[st.board] || THEMES.purple;
  el.style.gridTemplateColumns = `repeat(${n},minmax(0,1fr))`; el.style.gridTemplateRows = `repeat(${n},minmax(0,1fr))`;
  el.style.setProperty('--bl', th[0]); el.style.setProperty('--bd', th[1]);
  const grid = new Array(n * n).fill(-1);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const [vx, vy] = rotView(n, x, y, k); grid[(n - 1 - vy) * n + vx] = y * n + x; }
  const fs = Math.max(14, Math.floor((el.clientWidth || 480) / n * 0.9));
  el.style.setProperty('--fs', fs + 'px');
  let html = '';
  for (let di = 0; di < n * n; di++) {
    const i = grid[di], x = i % n, y = (i / n) | 0;
    if (!CE.validSq(S, x, y)) { html += '<div class="sq void"></div>'; continue; }
    const light = (x + y) % 2 === 1;
    const cls = ['sq', light ? 'l' : 'd'];
    if (opts.last && (opts.last.f === i || opts.last.t === i)) cls.push('last');
    if (opts.sel === i) cls.push('sel');
    if (opts.checkSq === i) cls.push('chk');
    let inner = '';
    const tg = opts.targets && opts.targets.get(i);
    if (tg && st.hints) inner += tg === 'merge' ? '<i class="ring"></i>' : tg === 'cap' ? '<i class="cap"></i>' : '<i class="dotm"></i>';
    else if (tg) inner += '';
    const nc = light ? th[1] : th[0];
    const [vx, vy] = rotView(n, x, y, k);
    if (st.coords === 'all') inner += `<span class="nm mid" style="--nc:${nc}">${CE.sqName(S, i)}</span>`;
    else if (st.coords === 'edge') {
      if (vy === 0) inner += `<span class="nm bl" style="--nc:${nc}">${CE.FILES[x]}</span>`;
      if (vx === n - 1 || (S.ffa && false)) inner += `<span class="nm tr" style="--nc:${nc}">${y + 1}</span>`;
    }
    if (S.cells[i]) inner += pieceHTML(S, S.cells[i], st.piece);
    html += `<div class="${cls.join(' ')}" data-i="${i}">${inner}</div>`;
  }
  // سهم
  if (opts.arrow) {
    const pos = sq => { const x = sq % n, y = (sq / n) | 0; const [vx, vy] = rotView(n, x, y, k); return [(vx + .5) / n * 100, (n - 1 - vy + .5) / n * 100]; };
    const a = pos(opts.arrow.f), b = pos(opts.arrow.t), col = opts.arrow.color || '#16a34a';
    html += `<svg class="arrow" viewBox="0 0 100 100"><defs><marker id="ah" markerWidth="4" markerHeight="4" refX="2.2" refY="2" orient="auto"><path d="M0 0L4 2L0 4z" fill="${col}"/></marker></defs><line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${col}" stroke-width="${120 / n / 5}" stroke-opacity=".8" marker-end="url(#ah)"/></svg>`;
  }
  el.innerHTML = html;
  if (opts.onClick) el.onclick = e => { const s = e.target.closest('.sq'); if (s && s.dataset.i) opts.onClick(+s.dataset.i); };
}

/* أصوات بسيطة */
const Snd = (() => {
  let ctx;
  return {
    beep(f, d, type) {
      if (!Settings.v.sound) return;
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type || 'triangle'; o.frequency.value = f; g.gain.value = .08;
        o.connect(g); g.connect(ctx.destination); o.start(); g.gain.exponentialRampToValueAtTime(.0001, ctx.currentTime + d); o.stop(ctx.currentTime + d);
      } catch (e) {}
    },
    move() { this.beep(420, .08); }, cap() { this.beep(260, .14, 'square'); }, over() { this.beep(180, .5, 'sawtooth'); }
  };
})();
