/* The drawing engine (2.0): words, marks and shapes that move. One file, used two ways:
   - the editor preview (editor/app.js) builds a piece and poses it at the red line
   - the finished video (edits/engine.html, run by edits/render.py) poses it frame by frame into see-through pictures
   so the preview and the finished video are drawn by the same code.

   A kind is K(id, {group, sub, label, row, len, pos, set, fields, html, tick, full, back, moves}).
   - group: words, marks or shapes (the Effects tab it shows under); sub: its heading there.
   - row: the row it goes on (words or over). len: seconds on screen when it's added.
   - pos: its usual spot (the middle of it, as parts of the frame). set: its settings, with their starting values.
   - fields: the side panel's controls for its settings.
   - html(k, piece) draws it; tick(el, k, q, len, F) changes it as time goes (q = seconds in).
   - moves: the movements it starts with (pieces can add more: MOVES below).
   Sizes are pixels on a 1920 x 1080 frame (a tall or square frame is 1280 wide).
   render.py finds the kinds by itself (it looks for "K('<id>'" lines). */
'use strict';
(function (root) {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const easeOut = p => 1 - Math.pow(1 - clamp(p, 0, 1), 3);
  const easeInOut = p => { p = clamp(p, 0, 1); return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; };
  const rnd = (i, m) => { const x = Math.sin(i * 127.1 + m * 311.7) * 43758.5453; return x - Math.floor(x); };
  const chars = s => [...String(s ?? '')];
  const KINDS = {};
  root.FX_KINDS = KINDS;
  const K = (id, d) => { KINDS[id] = Object.assign({id, len: 4, pos: {x: 0.5, y: 0.45}, set: {}, fields: [], moves: []}, d); };

  root.FX_FONTS = [['', 'Inter (the usual)'], ['-apple-system,system-ui,sans-serif', 'SF Pro'], ['"Helvetica Neue",Helvetica,sans-serif', 'Helvetica Neue'], ['"Avenir Next",Avenir,sans-serif', 'Avenir Next'],
    ['Futura,sans-serif', 'Futura'], ['"Gill Sans",sans-serif', 'Gill Sans'], ['Anton,Impact,sans-serif', 'Anton (tall and bold)'], ['Georgia,serif', 'Georgia'], ['Baskerville,serif', 'Baskerville'], ['Didot,serif', 'Didot'],
    ['Rockwell,serif', 'Rockwell'], ['"American Typewriter",serif', 'American Typewriter'], ['Copperplate,serif', 'Copperplate'], ['Impact,sans-serif', 'Impact'],
    ['"Marker Felt",cursive', 'Marker Felt'], ['"Chalkboard SE",cursive', 'Chalkboard'], ['Noteworthy,cursive', 'Noteworthy'], ['"Snell Roundhand","Brush Script MT",cursive', 'Snell Roundhand'], ['Menlo,monospace', 'Menlo']];
  root.FX_COLORS = ['#FFD23F', '#ffffff', '#ff5a5a', '#4a8cff', '#22d36b', '#ff7ad9', '#ff9f1c', '#111111'];

  // Controls that many kinds share
  const F = {
    text: (k = 'a', l = 'Words', show) => ({t: 'text', k, l, show}),
    lines: (k = 'a', l = 'Lines (one per line)') => ({t: 'lines', k, l}),
    color: (k = 'color', l = 'Color', show) => ({t: 'color', k, l, show}),
    font: () => ({t: 'font', k: 'ff', l: 'Font'}),
    size: () => ({t: 'size', k: 'size', l: 'Size'}),
    range: (k, l, min, max, step, fmt, ends, show) => ({t: 'range', k, l, min, max, step, fmt, ends, show}),
    select: (k, l, opts, show) => ({t: 'select', k, l, opts, show}),
    toggle: (k, l, show) => ({t: 'toggle', k, l, show}),
    dial: (k, l) => ({t: 'dial', k, l}),
  };
  root.FX_F = F;
  const wordsFields = (extra = []) => [F.text(), F.color(), ...extra, F.font(), F.size()];
  const IN = (what, len = 0.6, x = {}) => ({what, when: 'in', len, ...x});
  const OUT = (what, len = 0.4, x = {}) => ({what, when: 'out', len, ...x});

  /* ---------------- Words ---------------- */
  const letterSpans = (s, cls = 'ch') => chars(s).map((c, i) => c === ' ' ? `<span class="${cls} sp" data-i="${i}"> </span>` : `<span class="${cls}" data-i="${i}">${esc(c)}</span>`).join('');
  K('bigword', {group: 'words', sub: 'Titles', label: 'Big word', row: 'words', len: 3,
    set: {a: 'WOW', color: '#FFD23F', ff: '', tilt: 350},
    fields: [F.text(), F.color(), F.dial('tilt', 'Tilt'), F.font(), F.size()],
    html: k => `<div class="w">${esc(k.a)}</div>`, moves: [IN('stomp', 0.6), OUT('fade', 0.3)]});
  K('writetitle', {group: 'words', sub: 'Titles', label: 'Title that writes itself', row: 'words', len: 4,
    set: {a: 'Our Summer', b: '', color: '#ffffff', ff: '"Snell Roundhand","Brush Script MT",cursive', speed: 1.6},
    fields: [F.text(), F.color(), F.text('b', 'Small line under'), F.range('speed', 'Writing time', 0.5, 3, 0.1, 'sec'), F.font(), F.size()],
    html: k => `<div class="w"><span class="ink">${esc(k.a)}</span></div>${k.b ? `<small>${esc(k.b)}</small>` : ''}`,
    tick: (el, k, q) => {
      const p = easeInOut(q / (k.speed || 1.6));
      el.querySelector('.ink').style.clipPath = `inset(-30% ${(1 - p) * 100}% -30% -8%)`;
      const sm = el.querySelector('small'); if (sm) sm.style.opacity = clamp((q - (k.speed || 1.6) + 0.2) / 0.5, 0, 1);
    }, moves: [OUT('fade', 0.4)]});
  K('quote', {group: 'words', sub: 'Titles', label: 'Quote card', row: 'words', len: 5,
    set: {a: '"Best day ever."', b: 'Grandpa', color: '#222222', bgc: '#faf6ec', ff: 'Georgia,serif'},
    fields: [F.text('a', 'Quote'), F.text('b', 'Who said it'), F.color('color', 'Words color'), F.color('bgc', 'Card color'), F.font(), F.size()],
    html: k => `<div class="card" style="background:${esc(k.bgc)}"><div class="q">${esc(k.a)}</div>${k.b ? `<div class="who">${esc(k.b)}</div>` : ''}</div>`,
    moves: [IN('rise', 0.6), OUT('fade', 0.4)]});
  K('endscreen', {group: 'words', sub: 'Titles', label: 'End screen', row: 'words', len: 5, full: true, pos: {x: 0.5, y: 0.5},
    set: {a: 'Thanks for watching', b: 'See you next time', color: '#ffffff', bg: 'dim', bgc: '#0a0c10', ff: ''},
    fields: [F.text(), F.text('b', 'Small line'), F.color(), F.select('bg', 'Behind it', [['dim', 'Darker video'], ['solid', 'A color'], ['none', 'Just the video']]), F.color('bgc', 'Its color', k => k.bg === 'solid'), F.font(), F.size()],
    back: k => k.bg === 'none' ? '' : `<div class="bk" style="background:${k.bg === 'solid' ? esc(k.bgc) : 'rgba(10,12,16,.72)'}"></div>`,
    html: k => `<div class="w">${esc(k.a)}</div>${k.b ? `<small>${esc(k.b)}</small>` : ''}`, moves: [IN('fade', 0.8), IN('rise', 0.9)]});
  K('location', {group: 'words', sub: 'Little labels', label: 'Location tag', row: 'words', len: 4, pos: {x: 0.2, y: 0.12},
    set: {a: 'Gulf Shores', color: '#111111', bgc: '#ffffff', pin: '#ee3333', ff: ''},
    fields: [F.text('a', 'Place'), F.color('color', 'Words color'), F.color('bgc', 'Tag color'), F.color('pin', 'Pin color'), F.font(), F.size()],
    html: k => `<div class="pill" style="background:${esc(k.bgc)}"><svg viewBox="0 0 24 24"><path fill="${esc(k.pin)}" d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg><span>${esc(k.a)}</span></div>`,
    moves: [IN('slide', 0.5, {dir: 'left'}), OUT('fade', 0.4)]});
  K('datestamp', {group: 'words', sub: 'Little labels', label: 'Date stamp', row: 'words', len: 4, pos: {x: 0.84, y: 0.1},
    set: {a: 'DEC 27 2025', color: '#ffb347', ff: '"Courier New",monospace'},
    fields: wordsFields(), html: k => `<div class="w">${esc(k.a)}</div>`, moves: [IN('flicker', 0.5), OUT('fade', 0.4)]});
  K('typewriter', {group: 'words', sub: 'Words that move', label: 'Typewriter', row: 'words', len: 4,
    set: {a: 'Lake day', color: '#ffffff', ff: '"American Typewriter",serif', speed: 0.09, cur: '#FFD23F'},
    fields: [F.text(), F.color(), F.range('speed', 'Typing speed', 0.03, 0.25, 0.01, 'sec', ['fast', 'slow']), F.color('cur', 'Cursor color'), F.font(), F.size()],
    html: k => `<div class="w">${letterSpans(k.a)}<span class="cur" style="color:${esc(k.cur)}">|</span></div>`,
    tick: (el, k, q) => {
      const n = Math.floor(q / (k.speed || 0.09));
      el.querySelectorAll('.ch').forEach((c, i) => { c.style.display = i < n ? '' : 'none'; });
      const done = n >= chars(k.a).length;
      el.querySelector('.cur').style.opacity = !done || Math.floor(q * 2.2) % 2 === 0 ? 1 : 0;
    }, moves: [OUT('fade', 0.4)]});
  K('scramble', {group: 'words', sub: 'Words that move', label: 'Scramble', row: 'words', len: 4,
    set: {a: 'Lake day', color: '#ffffff', ff: ''},
    fields: wordsFields(), html: k => `<div class="w">${letterSpans(k.a)}</div>`,
    tick: (el, k, q) => {
      const n = Math.floor(q / 0.07), A = chars(k.a), G = '#@%&*?$!';
      el.querySelectorAll('.ch').forEach((c, i) => {
        if (A[i] === ' ') return;
        const want = i < n - 5 ? A[i] : i < n ? G[(i + Math.floor(q * 18)) % G.length] : '';
        if (c.textContent !== want) c.textContent = want || A[i];
        c.style.visibility = want ? '' : 'hidden';
      });
    }, moves: [OUT('fade', 0.4)]});
  K('slot', {group: 'words', sub: 'Words that move', label: 'Slot', row: 'words', len: 4,
    set: {a: 'Lake day', color: '#ffffff', ff: ''},
    fields: wordsFields(),
    html: k => `<div class="w">${chars(k.a).map((c, i) => c === ' ' ? '<span class="sl sp"> </span>' : `<span class="sl"><span class="gh">${esc(c)}</span><span class="col">${[0, 1, 2].map(m => esc('ABCDEFGHJKMNPRSTUWXYZ'[Math.floor(rnd(i, m) * 21)])).join('<br>')}<br>${esc(c)}</span></span>`).join('')}</div>`,
    tick: (el, k, q) => {
      el.querySelectorAll('.col').forEach((c, i) => {
        const p = clamp((q - i * 0.07) / 0.55, 0, 1), e = p < 1 ? easeOut(p) : 1;
        c.style.transform = `translate(-50%,${-75 * e}%)`;
      });
    }, moves: [OUT('fade', 0.4)]});
  K('stagger', {group: 'words', sub: 'Words that move', label: 'Stagger', row: 'words', len: 4,
    set: {a: 'Lake day', color: '#ffffff', ff: ''},
    fields: wordsFields(), html: k => `<div class="w">${letterSpans(k.a)}</div>`,
    tick: (el, k, q) => {
      el.querySelectorAll('.ch').forEach((c, i) => {
        const p = clamp((q - i * 0.05) / 0.5, 0, 1), e = easeOut(p);
        c.style.opacity = e; c.style.transform = `translateY(${(1 - e) * 60}%)`;
      });
    }, moves: [OUT('fade', 0.4)]});
  const listKind = (id, label, mark) => K(id, {group: 'words', sub: 'Lists', label, row: 'words', len: 5, pos: {x: 0.32, y: 0.45},
    set: {a: 'Snow\nLights\nCocoa', color: '#ffffff', mark: '#22d36b', ff: ''},
    fields: [F.lines(), F.color(), F.color('mark', 'Mark color'), F.font(), F.size()],
    html: k => `<div class="ls">${String(k.a || '').split('\n').filter(x => x.trim()).map(l => `<div class="li"><i style="color:${esc(k.mark)}">${mark}</i><span>${esc(l)}</span></div>`).join('')}</div>`,
    tick: (el, k, q, len) => {
      const L = el.querySelectorAll('.li'), gap = clamp((len - 1) / Math.max(1, L.length), 0.35, 0.8);
      L.forEach((li, i) => {
        const p = easeOut((q - 0.1 - i * gap) / 0.35);
        li.style.opacity = p; li.style.transform = `translateX(${(1 - p) * -30}px)`;
        if (id === 'listcheck') li.querySelector('i').textContent = q - 0.1 - i * gap > 0.25 ? '☑' : '☐';
        if (id === 'listcross') li.classList.toggle('done', i < L.length - 1 && q - 0.1 - (i + 1) * gap > 0.2);
      });
    }, moves: [OUT('fade', 0.4)]});
  listKind('listbul', 'Bullet list', '•');
  listKind('listcheck', 'Checkbox list', '☐');
  listKind('listcross', 'Crossed off', '✓');
  const words = s => String(s || '').split(/\s+/).filter(Boolean);
  const wordTime = (k, len) => clamp((len - 0.6) / Math.max(1, words(k.a).length), 0.25, 0.7);
  K('kinslam', {group: 'words', sub: 'Kinetic words', label: 'Word by word', row: 'words', len: 3,
    set: {a: 'Best day ever', color: '#ffffff', ff: ''},
    fields: wordsFields(), html: k => `<div class="w">${words(k.a).map(w => `<span class="kw">${esc(w)}</span>`).join('')}</div>`,
    tick: (el, k, q, len) => {
      const W = el.querySelectorAll('.kw'), d = wordTime(k, len), n = clamp(Math.floor(q / d), 0, W.length - 1);
      W.forEach((w, i) => { w.style.display = i === n ? '' : 'none'; });
      const p = clamp((q - n * d) / 0.18, 0, 1); if (W[n]) W[n].style.transform = `scale(${1.5 - 0.5 * easeOut(p)})`;
    }, moves: [OUT('fade', 0.3)]});
  K('kinstack', {group: 'words', sub: 'Kinetic words', label: 'Stacked block', row: 'words', len: 3.5,
    set: {a: 'Best day ever', color: '#ffffff', ff: ''},
    fields: wordsFields(), html: k => `<div class="w">${words(k.a).map(w => `<div class="kw">${esc(w)}</div>`).join('')}</div>`,
    tick: (el, k, q, len) => {
      const d = wordTime(k, len);
      el.querySelectorAll('.kw').forEach((w, i) => { const p = easeOut((q - i * d) / 0.3); w.style.opacity = p > 0 ? 1 : 0; w.style.transform = `translateX(${(1 - p) * (i % 2 ? 40 : -40)}%)`; });
    }, moves: [OUT('fade', 0.3)]});
  K('kinzoom', {group: 'words', sub: 'Kinetic words', label: 'Fly through', row: 'words', len: 3,
    set: {a: 'Best day ever', color: '#ffffff', ff: ''},
    fields: wordsFields(), html: k => `<div class="w">${words(k.a).map(w => `<span class="kw">${esc(w)}</span>`).join('')}</div>`,
    tick: (el, k, q, len) => {
      const W = el.querySelectorAll('.kw'), d = wordTime(k, len);
      W.forEach((w, i) => {
        const p = (q - i * d) / d, last = i === W.length - 1;
        if (p < 0 || (p > 1.25 && !last)) { w.style.opacity = 0; return; }
        const s = p < 0.7 ? 0.2 + 0.8 * easeOut(p / 0.7) : last ? 1 : 1 + (p - 0.7) * 9;
        w.style.opacity = last || p < 0.85 ? clamp(p * 5, 0, 1) : clamp((1.25 - p) / 0.4, 0, 1);
        w.style.transform = `translate(-50%,-50%) scale(${s})`;
      });
    }, moves: [OUT('fade', 0.3)]});

  /* ---------------- Marks (they draw themselves on) ---------------- */
  // Each drawn line is a path with pathLength 1 and data-d="from,to": the part of the draw time it draws in.
  const markFields = (extra = [], before = []) => [...before, F.color(), F.range('thick', 'Line', 0, 1, 0.05, 'pct', ['thin', 'thick']), ...extra,
    F.range('w', 'Size', 8, 70, 1, '%'), F.range('speed', 'Draw time', 0.2, 2.5, 0.05, 'sec', ['quick', 'slow']), F.range('wobble', 'Wobble', 0, 1, 0.05, 'pct', ['smooth', 'shaky, like by hand'])];
  const markSet = x => ({color: '#FFD23F', thick: 0.5, head: 0.6, speed: 0.8, wobble: 0.5, w: 26, stretch: 1, ...x});
  const stretchF = F.range('stretch', 'Stretch', 0.4, 2, 0.05, 'shape');
  const path = (d, k, at = '0,1', extra = '') => `<path data-d="${at}" pathLength="1" fill="none" stroke="${esc(k.color)}" stroke-width="${2 + k.thick * 6}" stroke-linecap="round" stroke-linejoin="round" ${extra} d="${d}"/>`;
  const head = (x, y, ang, k, at) => {  // an arrow tip at x,y pointing along ang; it grows with the line so it never turns into a blob
    const s = 7 + k.head * 16 + k.thick * 5, a1 = ang + Math.PI * 0.82, a2 = ang - Math.PI * 0.82;
    return path(`M${(x + Math.cos(a1) * s).toFixed(1)} ${(y + Math.sin(a1) * s).toFixed(1)} L${x} ${y} L${(x + Math.cos(a2) * s).toFixed(1)} ${(y + Math.sin(a2) * s).toFixed(1)}`, k, at);
  };
  // Stretch makes the drawing taller or wider by moving its points, not by squashing the picture, so the line stays
  // the same thickness all the way around and words keep their shape. (Squashing made the top and bottom thin.)
  const stretchD = (d, f) => {  // multiply every y in an absolute path by f (arcs: their up-down radius too)
    const parts = d.match(/[A-Za-z]|-?[\d.]+/g) || []; let out = '', cmd = '', n = 0;
    parts.forEach(t => {
      if (/[A-Za-z]/.test(t)) { cmd = t; n = 0; out += t; return; }
      let v = +t;
      if (cmd === 'A') { const j = n % 7; if (j === 1 || j === 6) v *= f; }
      else if (cmd !== 'H' && cmd !== 'V' ? n % 2 === 1 : cmd === 'V') v *= f;
      out += (out && /[\d.]$/.test(out) ? ' ' : '') + +v.toFixed(2); n++;
    });
    return out;
  };
  const svg = (k, inner, ar = 0.75) => {
    const f = k.stretch || 1;
    if (f !== 1) inner = inner.replace(/ d="([^"]*)"/g, (m, d) => ` d="${stretchD(d, f)}"`);
    return `<svg viewBox="0 0 100 ${+(100 * f).toFixed(2)}" preserveAspectRatio="none" style="width:calc(var(--dw) * ${k.w / 100});height:calc(var(--dw) * ${(k.w / 100) * ar * f})" overflow="visible">${inner}</svg>`;
  };
  const drawTick = (el, k, q) => {
    const p = clamp(q / (k.speed || 0.8), 0, 1);
    el.querySelectorAll('[data-d]').forEach(pa => {
      const [a, b] = pa.dataset.d.split(',').map(Number), e = easeOut((p - a) / (b - a));
      pa.style.strokeDasharray = '1 1'; pa.style.strokeDashoffset = String(1 - e); pa.style.opacity = e > 0 ? 1 : 0;
    });
    el.querySelectorAll('[data-show]').forEach(n => { n.style.opacity = clamp((p - +n.dataset.show) / 0.15, 0, 1); });
  };
  const mark = (id, label, sub, html, x = {}) => K(id, Object.assign({group: 'marks', sub, label, row: 'over', len: 3, pos: {x: 0.52, y: 0.46},
    set: markSet(x.set), fields: markFields(x.extra, x.before), html, tick: drawTick, moves: [OUT('fade', 0.4)]}, x.more || {}));
  mark('arrow', 'Arrow', 'Point', k => { const w = k.wobble; return svg(k, path(`M6 88 Q${30 + w * 14} ${30 - w * 14} 88 18`, k, '0,.75') + head(88, 18, Math.atan2(18 - (30 - w * 14), 88 - (30 + w * 14)), k, '.7,1')); },
    {extra: [F.range('head', 'Arrow tip', 0, 1, 0.05, 'pct', ['small', 'big'])]});
  mark('scribble', 'Scribble arrow', 'Point', k => svg(k, path('M6 90 C20 40 40 90 48 52 S72 30 88 20', k, '0,.75') + head(88, 20, Math.atan2(20 - 30, 88 - 72), k, '.7,1')),
    {extra: [F.range('head', 'Arrow tip', 0, 1, 0.05, 'pct', ['small', 'big'])]});
  mark('burst', 'Burst lines', 'Point', k => svg(k, [[50, 30, 50, 4], [70, 36, 88, 14], [30, 36, 12, 14], [76, 56, 98, 52], [24, 56, 2, 52]].map(([a, b, c, d], i) => path(`M${a} ${b} L${c} ${d}`, k, `${i * 0.1},${0.5 + i * 0.1}`)).join('')));
  const ring = (k, w) => {
    if (k.shape === 'neat') return path('M50 6 A44 44 0 1 1 49.9 6', k);
    if (k.shape === 'double') return path(`M50 6 C${80 + w * 8} 6 96 30 94 52 C92 80 70 96 48 94 C22 92 4 74 6 48 C8 24 30 8 ${58 + w * 8} 10 C78 14 92 34 90 54`, k);
    return path(`M50 6 C${80 + w * 8} 6 96 30 94 52 C92 80 70 96 48 94 C22 92 4 74 6 48 C8 24 30 8 ${58 + w * 8} 10`, k);
  };
  const ringShape = F.select('shape', 'Kind of circle', [['hand', 'Hand-drawn'], ['neat', 'Neat'], ['double', 'Twice around']]);
  mark('circle', 'Circle', 'Ring it', k => svg(k, ring(k, k.wobble), 1), {set: {shape: 'hand'}, before: [ringShape], extra: [stretchF]});
  mark('circlelbl', 'Circle with a label', 'Ring it', k => svg(k, ring(k, k.wobble) + `<text data-show=".8" x="98" y="2" fill="${esc(k.color)}" font-size="${14 * (k.lsize || 1)}" font-family="'Marker Felt','Comic Sans MS',cursive">${esc(k.a)}</text>`, 1),
    {set: {shape: 'hand', a: 'look!', lsize: 1}, before: [F.text('a', 'Label'), ringShape], extra: [stretchF, F.range('lsize', 'Label size', 0.5, 4, 0.05, 'pct', ['small', 'big'])]});
  mark('box', 'Box', 'Ring it', k => {
    const w = k.wobble;
    const d = {neat: 'M6 6 L94 6 L94 94 L6 94 Z', round: 'M18 6 L82 6 Q94 6 94 18 L94 82 Q94 94 82 94 L18 94 Q6 94 6 82 L6 18 Q6 6 18 6',
      corners: 'M6 30 L6 6 L30 6 M70 6 L94 6 L94 30 M94 70 L94 94 L70 94 M30 94 L6 94 L6 70',
      hand: `M8 10 C40 ${6 - w * 4} 70 8 92 8 C94 40 ${96 + w * 3} 70 92 92 C60 94 30 ${96 + w * 3} 8 90 C6 60 ${4 - w * 3} 30 8 10`}[k.shape] || '';
    if (k.shape === 'double') return svg(k, path('M6 6 L94 6 L94 94 L6 94 Z', k, '0,.6') + path('M1 1 L99 1 L99 99 L1 99 Z', k, '.4,1'));
    if (k.shape === 'dashed') return svg(k, `<path data-show="0" fill="none" stroke="${esc(k.color)}" stroke-width="${2 + k.thick * 6}" stroke-dasharray="6 5" d="M6 6 L94 6 L94 94 L6 94 Z"/>`);
    return svg(k, path(d, k));
  }, {set: {shape: 'hand'}, before: [F.select('shape', 'Kind of box', [['hand', 'Hand-drawn'], ['neat', 'Neat'], ['round', 'Round corners'], ['double', 'Double'], ['corners', 'Just the corners'], ['dashed', 'Dashed']])], extra: [stretchF]});
  mark('underline', 'Underline', 'Under or over words', k => svg(k, k.shape === 'double' ? path(`M4 74 Q50 ${80 + k.wobble * 6} 96 70`, k, '0,.6') + path(`M8 88 Q50 ${94 + k.wobble * 6} 92 84`, k, '.4,1')
    : k.shape === 'wavy' ? path('M4 80 Q14 70 24 80 T44 80 T64 80 T84 80 T100 78', k) : path(`M4 80 Q50 ${88 + k.wobble * 6} 96 76`, k), 0.3),
    {set: {shape: 'line', w: 32}, before: [F.select('shape', 'Kind', [['line', 'One line'], ['double', 'Two lines'], ['wavy', 'Wavy']])]});
  mark('crossout', 'Cross-out or bracket', 'Under or over words', k => svg(k, k.shape === 'x' ? path('M8 10 L92 90', k, '0,.55') + path('M92 10 L8 90', k, '.45,1')
    : k.shape === 'bracket' ? path('M20 6 L8 6 L8 94 L20 94', k, '0,.5') + path('M80 6 L92 6 L92 94 L80 94', k, '.5,1') : path(`M4 52 Q50 ${44 - k.wobble * 6} 96 48`, k), k.shape === 'line' ? 0.3 : 0.6),
    {set: {shape: 'line', color: '#ff5a5a', w: 32}, before: [F.select('shape', 'Kind', [['line', 'Line through'], ['x', 'Big X'], ['bracket', 'Brackets']])]});
  const hl = (k, cap, rough) => {
    const c = esc(k.color), sw = 20 + k.hgt * 60, w = k.wobble;
    if (rough) return `<path data-d="0,.55" pathLength="1" fill="none" stroke="${c}" stroke-opacity=".55" stroke-width="${sw * 0.7}" stroke-linecap="round" d="M3 ${46 + w * 3} L97 ${42 - w * 2}"/><path data-d=".45,1" pathLength="1" fill="none" stroke="${c}" stroke-opacity=".55" stroke-width="${sw * 0.6}" stroke-linecap="round" d="M97 ${56} L5 ${58 + w * 3}"/>`;
    return `<path data-d="0,1" pathLength="1" fill="none" stroke="${c}" stroke-opacity=".6" stroke-width="${sw}" stroke-linecap="${cap}" d="M2 50 L98 ${50 - w * 4}"/>`;
  };
  // the highlighter can be made longer, taller and moved (Mark's note: it should reach past the words)
  const hlFields = [F.color(), F.range('w', 'Length', 8, 90, 1, '%'), F.range('hgt', 'Height', 0, 1, 0.05, 'pct', ['thin', 'tall']), F.range('speed', 'Draw time', 0.2, 2.5, 0.05, 'sec', ['quick', 'slow']), F.range('wobble', 'Wobble', 0, 1, 0.05, 'pct', ['smooth', 'shaky, like by hand'])];
  [['hlbar', 'Highlight bar', 'butt', false], ['highlighter', 'Highlighter', 'round', false], ['markerhl', 'Marker highlight', 'round', true]].forEach(([id, label, cap, rough]) =>
    mark(id, label, 'Under or over words', k => svg(k, hl(k, cap, rough), 0.18), {set: {w: 34, hgt: 0.4, wobble: id === 'hlbar' ? 0 : 0.4}, more: {fields: hlFields}}));

  /* ---------------- Shapes ---------------- */
  const BADGE = {badge: {}, badgering: {line: 'solid'}, badgedot: {line: 'dotted'}, badgeline: {filled: false, line: 'solid', lcol: '#FFD23F', tcol: '#FFD23F'}, badgesq: {bshape: 'square', line: 'solid'}};
  const badgeFields = [F.text('a', 'Number'), F.color('tcol', 'Number color'), F.select('bshape', 'Shape', [['circle', 'Circle'], ['square', 'Square']]), F.toggle('filled', 'Fill'),
    F.color('color', 'Fill color', k => k.filled !== false), F.select('line', 'Outline', [['none', 'None'], ['solid', 'Solid'], ['dotted', 'Dotted'], ['dashed', 'Dashed']]),
    F.toggle('dbl', 'Double line', k => k.line === 'solid'), F.color('lcol', 'Outline color', k => k.line !== 'none'), F.font(), F.size()];
  Object.entries({badge: 'Number badge', badgering: 'Number with ring', badgedot: 'Dotted ring', badgeline: 'Outline number', badgesq: 'Square number'}).forEach(([id, label]) =>
    K(id, {group: 'shapes', sub: 'Stickers', label, row: 'over', len: 3, pos: {x: 0.78, y: 0.26},
      set: {a: '1', color: '#FFD23F', tcol: '#111111', bshape: 'circle', filled: true, line: 'none', dbl: false, lcol: '#ffffff', ff: '', ...BADGE[id]},
      fields: badgeFields,
      html: k => {
        const n = chars(String(k.a).trim()).length, fs = [97, 97, 81, 60, 48, 39, 32][Math.min(n, 6)], dbl = k.dbl && k.line === 'solid';
        const st = `font-size:${fs}px;color:${esc(k.tcol)};border-radius:${k.bshape === 'square' ? '38px' : '50%'};background:${k.filled === false ? 'rgba(0,0,0,.28)' : esc(k.color)};${k.line === 'none' ? '' : `border:${dbl ? 19 : 10}px ${dbl ? 'double' : k.line} ${esc(k.lcol)}`}`;
        return `<div class="bd" style="${st}">${esc(String(k.a).trim() || ' ')}</div>`;
      }, moves: [IN('pop', 0.5), OUT('shrink', 0.3)]}));
  K('badgepop', {group: 'shapes', sub: 'Stickers', label: 'Badge pop', row: 'over', len: 3, pos: {x: 0.78, y: 0.26},
    set: {a: 'NEW!', color: '#ff5a5a', tcol: '#ffffff', ff: ''},
    fields: [F.text('a', 'Words'), F.color('color', 'Badge color'), F.color('tcol', 'Words color'), F.font(), F.size()],
    html: k => `<div class="star"><svg viewBox="0 0 100 100"><polygon fill="${esc(k.color)}" points="${Array.from({length: 24}, (_, i) => { const r = i % 2 ? 40 : 50, a = i / 24 * Math.PI * 2; return `${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`; }).join(' ')}"/></svg><b style="color:${esc(k.tcol)}">${esc(k.a)}</b></div>`,
    tick: (el, k, q) => { el.querySelector('svg').style.transform = `rotate(${q * 25}deg)`; }, moves: [IN('pop', 0.5, {peak: 1.35}), OUT('shrink', 0.3)]});
  K('check', {group: 'shapes', sub: 'Stickers', label: 'Check or X', row: 'over', len: 2.5, pos: {x: 0.78, y: 0.3},
    set: {yes: 'check', look: 'drawn', color: '', ff: ''},
    fields: [F.select('yes', 'Which', [['check', 'Check'], ['x', 'X']]), F.select('look', 'Look', [['drawn', 'Hand-drawn'], ['icon', 'Icon']]), F.color('color', 'Color'), F.size()],
    html: k => {
      const c = esc(k.color || (k.yes === 'x' ? '#ff5a5a' : '#22d36b')), icon = k.look === 'icon';
      const d = k.yes === 'x' ? ['M30 30 L70 70', 'M70 30 L30 70'] : ['M26 52 L44 70 L76 32'];
      const pth = d.map((x, i) => `<path data-d="${d.length > 1 ? (i ? '.5,1' : '0,.5') : '0,1'}" pathLength="1" fill="none" stroke="${icon ? '#fff' : c}" stroke-width="${icon ? 10 : 12}" stroke-linecap="round" stroke-linejoin="round" d="${x}"/>`).join('');
      return `<svg class="ck" viewBox="0 0 100 100">${icon ? `<circle cx="50" cy="50" r="46" fill="${c}"/>` : ''}${pth}</svg>`;
    }, tick: (el, k, q) => drawTick(el, {speed: k.look === 'icon' ? 0.35 : 0.6}, q), moves: [IN('pop', 0.4), OUT('fade', 0.3)]});
  K('callout', {group: 'shapes', sub: 'Stickers', label: 'Callout', row: 'over', len: 3, pos: {x: 0.7, y: 0.3},
    set: {a: 'So good!', color: '#ffffff', tcol: '#111111', tail: 'left', ff: ''},
    fields: [F.text('a', 'Words'), F.color('color', 'Bubble color'), F.color('tcol', 'Words color'), F.select('tail', 'Its point', [['left', 'Bottom left'], ['right', 'Bottom right'], ['none', 'None']]), F.font(), F.size()],
    html: k => `<div class="co tail-${esc(k.tail)}" style="background:${esc(k.color)};color:${esc(k.tcol)};--c:${esc(k.color)}">${esc(k.a)}</div>`, moves: [IN('pop', 0.45), OUT('fade', 0.3)]});
  K('spotlight', {group: 'shapes', sub: 'Stickers', label: 'Spotlight', row: 'over', len: 3, full: true, pos: {x: 0.5, y: 0.45},
    set: {r: 0.5, dark: 0.75},
    fields: [F.range('r', 'Light size', 0.1, 1, 0.05, 'pct', ['small', 'big']), F.range('dark', 'How dark', 0.2, 1, 0.05, 'pct')],
    html: () => '<div class="spot"></div>',
    tick: (el, k, q, len, P) => {
      const x = (P.pos && P.pos.x != null ? P.pos.x : 0.5) * 100, y = (P.pos && P.pos.y != null ? P.pos.y : 0.45) * 100, r = 8 + k.r * 22;
      el.querySelector('.spot').style.background = `radial-gradient(circle at ${x}% ${y}%,transparent ${r}%,rgba(0,0,0,${k.dark}) ${r + 6}%)`;
    }, moves: [IN('fade', 0.5), OUT('fade', 0.4)]});
  // countdown: Mark asked for more ways to show it (behind it, colors, font, look)
  K('countdown', {group: 'shapes', sub: 'Counters', label: 'Countdown', row: 'over', len: 3, pos: {x: 0.5, y: 0.5},
    set: {from: '3', look: 'circle', color: '#FFD23F', tcol: '#111111', bg: 'see', bgc: '#111111', ff: ''},
    fields: [F.select('from', 'Count from', [['3', '3'], ['5', '5'], ['10', '10']]), F.select('look', 'Look', [['circle', 'Filled circle'], ['ring', 'Ring that sweeps'], ['plain', 'Just the number']]),
      F.color('color', 'Circle color', k => k.look !== 'plain'), F.color('tcol', 'Number color'), F.select('bg', 'Behind it', [['see', 'The video'], ['dim', 'Darker video'], ['solid', 'A color']]),
      F.color('bgc', 'Its color', k => k.bg === 'solid'), F.font(), F.size()],
    back: k => k.bg === 'see' ? '' : `<div class="bk" style="background:${k.bg === 'solid' ? esc(k.bgc) : 'rgba(0,0,0,.55)'}"></div>`,
    html: k => `<div class="cd look-${esc(k.look)}" style="${k.look === 'circle' ? `background:${esc(k.color)};` : ''}color:${esc(k.tcol)}">${k.look === 'ring' ? `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="6"/><circle class="sw" cx="50" cy="50" r="46" fill="none" stroke="${esc(k.color)}" stroke-width="6" pathLength="1" stroke-dasharray="1 1" transform="rotate(-90 50 50)"/></svg>` : ''}<b></b></div>`,
    tick: (el, k, q, len) => {
      const from = +k.from || 3, each = len / from, n = Math.max(1, from - Math.floor(q / each)), p = (q % each) / each;
      const b = el.querySelector('b'); if (b.textContent !== String(n)) b.textContent = n;
      b.style.transform = `scale(${1.25 - 0.25 * easeOut(p / 0.25)})`;
      const sw = el.querySelector('.sw'); if (sw) sw.style.strokeDashoffset = String(p);
    }, moves: [IN('fade', 0.2), OUT('fade', 0.2)]});
  K('countup', {group: 'shapes', sub: 'Counters', label: 'Count up and timer', row: 'over', len: 3, pos: {x: 0.5, y: 0.3},
    set: {mode: 'number', from: '0', to: '100', pre: '', post: '', color: '#ffffff', tcol: '#111111', ff: ''},
    fields: [F.select('mode', 'Kind', [['number', 'Count up'], ['timer', 'Timer']]), F.text('from', 'Start at'), F.text('to', 'End at', k => k.mode === 'number'),
      F.text('pre', 'Before it (like $)'), F.text('post', 'After it (like miles)'), F.color('color', 'Tag color'), F.color('tcol', 'Number color'), F.font(), F.size()],
    html: k => `<div class="cu" style="background:${esc(k.color)};color:${esc(k.tcol)}">${esc(k.pre)}<b></b>${esc(k.post)}</div>`,
    tick: (el, k, q, len) => {
      const a = parseFloat(k.from) || 0, b = parseFloat(k.to) || 0;
      let s;
      if (k.mode === 'timer') { const v = Math.floor(a + q); s = `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; }
      else { const v = a + (b - a) * easeOut(q / Math.max(0.3, len - 0.5)); s = Math.round(v).toLocaleString('en-US'); }
      const el2 = el.querySelector('b'); if (el2.textContent !== s) el2.textContent = s;
    }, moves: [IN('pop', 0.4), OUT('fade', 0.3)]});
  K('progress', {group: 'shapes', sub: 'Counters', label: 'Progress bar', row: 'over', len: 4, pos: {x: 0.5, y: 0.85},
    set: {color: '#FFD23F', a: ''},
    fields: [F.color('color', 'Bar color'), F.text('a', 'Words over it'), F.size()],
    html: k => `<div class="pg">${k.a ? `<span>${esc(k.a)}</span>` : ''}<div class="tr"><i style="background:${esc(k.color)}"></i></div></div>`,
    tick: (el, k, q, len) => { el.querySelector('i').style.width = clamp(q / Math.max(0.3, len - 0.3), 0, 1) * 100 + '%'; }, moves: [IN('fade', 0.3), OUT('fade', 0.3)]});
  K('ring', {group: 'shapes', sub: 'Counters', label: 'Progress ring', row: 'over', len: 4, pos: {x: 0.8, y: 0.3},
    set: {color: '#FFD23F', to: '100', tcol: '#ffffff', ff: ''},
    fields: [F.color('color', 'Ring color'), F.text('to', 'Fills to (percent)'), F.color('tcol', 'Number color'), F.font(), F.size()],
    html: k => `<div class="rg"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="rgba(0,0,0,.35)" stroke="rgba(255,255,255,.2)" stroke-width="10"/><circle class="sw" cx="50" cy="50" r="42" fill="none" stroke="${esc(k.color)}" stroke-width="10" stroke-linecap="round" pathLength="1" stroke-dasharray="1 1" transform="rotate(-90 50 50)"/></svg><b style="color:${esc(k.tcol)}"></b></div>`,
    tick: (el, k, q, len) => {
      const to = clamp((parseFloat(k.to) || 100) / 100, 0, 1), p = easeOut(q / Math.max(0.3, len - 0.5)) * to;
      el.querySelector('.sw').style.strokeDashoffset = String(1 - p);
      const s = Math.round(p * 100) + '%', b = el.querySelector('b'); if (b.textContent !== s) b.textContent = s;
    }, moves: [IN('pop', 0.4), OUT('fade', 0.3)]});

  /* ---------------- Movements on words and shapes ----------------
     A move is {what, when: in | out | all, len (seconds, for in and out), and its own knobs}. */
  const M = (id, label, when, x = {}) => ({id, label, when, ...x});
  root.FX_MOVES = [
    M('fade', 'Fade', 'in'), M('pop', 'Pop', 'in'), M('slide', 'Slide', 'in'), M('rise', 'Rise', 'in'), M('riseline', 'Rise from a line', 'in'), M('drop', 'Drop', 'in'),
    M('drift', 'Drift', 'in'), M('blurin', 'Blur in', 'in'), M('flip', 'Flip', 'in'), M('spin', 'Spin', 'in'), M('stomp', 'Stomp', 'in'), M('wipeon', 'Wipe on', 'in'),
    M('fadeout', 'Fade out', 'out'), M('slideout', 'Slide out', 'out'), M('shrink', 'Shrink away', 'out'), M('blurout', 'Blur out', 'out'),
    M('bounce', 'Bounce', 'all'), M('float', 'Float', 'all'), M('pulse', 'Pulse', 'all'), M('shake', 'Shake', 'all'), M('wiggle', 'Wiggle', 'all'), M('flicker', 'Flicker', 'all'), M('spinloop', 'Spin loop', 'all'),
  ];
  const TYPE = {fade: 'fade', fadeout: 'fade', pop: 'pop', shrink: 'shrink', slide: 'slide', slideout: 'slide', rise: 'rise', riseline: 'rise', drop: 'drop', drift: 'drift', blurin: 'blur', blurout: 'blur', flip: 'flip', spin: 'spin', stomp: 'stomp', wipeon: 'wipe', flicker: 'flicker'};
  const MDEF = {len: 0.6, amt: 0.5, from: 'see', dir: 'left', rdir: 'up', peak: 1.2, spring: 0.5, hard: 0.6, at: 1, close: 1.35, quick: 0.12, ax: 0.5, ay: 0.5};
  root.FX_MOVE_DEF = MDEF;
  root.moveFields = m => {
    if (m.when === 'at') return [F.range('at', 'Starts at (seconds in)', 0, 15, 0.05, 'sec'), F.range('len', 'Stays close for', 0.2, 5, 0.05, 'sec'),
      F.range('close', 'How close', 1.1, 2.2, 0.01, 'pct', ['a little', 'very']), F.range('quick', 'How fast it goes in', 0.04, 0.6, 0.01, 'sec', ['snap', 'smooth']),
      F.range('ax', 'Aim across', 0, 1, 0.01, 'pct', ['left', 'right']), F.range('ay', 'Aim down', 0, 1, 0.01, 'pct', ['top', 'bottom'])];
    const t = TYPE[m.what], f = [F.select('when', 'When', [['in', 'Coming in'], ['out', 'Going out'], ['all', 'All along']])];
    if (m.when === 'all') f.push(F.range('amt', 'How much', 0.1, 1, 0.05, 'pct', ['a little', 'a lot']));
    else f.push(F.range('len', 'How long', 0.1, 2.5, 0.05, 'sec', ['quick', 'slow']));
    if (t === 'fade') f.push(F.select('from', 'Fade from', [['see', 'See-through'], ['black', 'Black'], ['white', 'White']]));
    if (t === 'slide') f.push(F.select('dir', 'Comes from', [['left', 'Left'], ['right', 'Right'], ['up', 'Below'], ['down', 'Top']]));
    if (t === 'rise') f.push(F.select('rdir', 'Rises from', [['up', 'Below'], ['down', 'Top'], ['left', 'Left'], ['right', 'Right']]));
    if (m.what === 'pop') f.push(F.range('peak', 'Peak size', 1.05, 1.6, 0.01, 'pct'), F.range('spring', 'Springiness', 0, 1, 0.05, 'pct', ['calm', 'bouncy']));
    if (m.what === 'stomp') f.push(F.range('hard', 'How hard', 0, 1, 0.05, 'pct'));
    return f;
  };
  // one move at time q (seconds into the piece, which lasts len). u = frame width / 1920, for the moves measured in pixels.
  function moveFx(m0, q, len, u, W) {
    const m = {...MDEF, ...m0}, o = {op: 1, tf: '', clip: '', filt: ''};
    if (m.when === 'all') {
      const sp = 1.6 - m.amt, s = Math.sin(q * Math.PI * 2 / sp);
      if (m.what === 'bounce') o.tf = `translateY(${-Math.abs(s) * 6 * (0.5 + m.amt)}%)`;
      else if (m.what === 'float') o.tf = `translateY(${s * 3}%)`;
      else if (m.what === 'pulse') o.tf = `scale(${1 + Math.max(0, s) * 0.12 * (0.5 + m.amt)})`;
      else if (m.what === 'shake') o.tf = `translate(${Math.sin(q * 50) * 8 * m.amt * u}px,${Math.cos(q * 41) * 6 * m.amt * u}px)`;
      else if (m.what === 'wiggle') o.tf = `rotate(${s * 6 * (0.5 + m.amt)}deg)`;
      else if (m.what === 'flicker') o.op = Math.sin(q * 23) > 0.85 ? 0.35 : 1;
      else if (m.what === 'spinloop') o.tf = `rotate(${(q / sp) * 360}deg)`;
      else if (m.what === 'fade') o.op = 0.5 + 0.5 * m.amt;
      return o;
    }
    const L = Math.max(0.05, +m.len || 0.6), out = m.when === 'out';
    const p = out ? clamp((len - q) / L, 0, 1) : clamp(q / L, 0, 1), e = easeOut(p), type = TYPE[m.what] || 'fade';
    if (type === 'fade') { o.op = easeInOut(p); if (m.from === 'black') o.filt = `brightness(${p})`; if (m.from === 'white') o.filt = `brightness(${1 + 2.5 * (1 - p)})`; }
    else if (type === 'shrink') o.tf = `scale(${e})`;
    else if (type === 'pop') {
      const peak = m.peak, sp = m.spring, aa = 0.42; let s;
      if (p < aa) s = peak * easeOut(p / aa); else { const r = (p - aa) / (1 - aa); s = 1 + (peak - 1) * Math.exp(-(6 - 3 * sp) * r) * Math.cos((1 + sp * 4) * Math.PI * r); }
      o.tf = `scale(${s})`; o.op = clamp(p * 6, 0, 1);
    } else if (type === 'slide') {
      const d = (1 - e) * 0.6 * W * (out ? -1 : 1);
      o.tf = m.dir === 'left' ? `translateX(${-d}px)` : m.dir === 'right' ? `translateX(${d}px)` : m.dir === 'down' ? `translateY(${-Math.abs(d)}px)` : `translateY(${Math.abs(d)}px)`;
    } else if (type === 'rise') {
      const d = (1 - e) * (m.what === 'riseline' ? 100 : 60);
      o.tf = m.rdir === 'down' ? `translateY(${-d}%)` : m.rdir === 'left' ? `translateX(${-d}%)` : m.rdir === 'right' ? `translateX(${d}%)` : `translateY(${d}%)`;
      if (m.what === 'riseline') {  // comes out from behind a line at its edge (the line is where the words sit when they're done)
        o.clip = m.rdir === 'down' ? `inset(${d}% -20% -20% -20%)` : m.rdir === 'left' ? `inset(-20% -20% -20% ${d}%)` : m.rdir === 'right' ? `inset(-20% ${d}% -20% -20%)` : `inset(-20% -20% ${d}% -20%)`;
      } else o.op = clamp(p * 2.5, 0, 1);
    } else if (type === 'drop') { const s = p < 0.6 ? -(1 - easeOut(p / 0.6)) * 120 : Math.sin((p - 0.6) / 0.4 * Math.PI) * -6 * (1 - p); o.tf = `translateY(${s}%)`; o.op = clamp(p * 4, 0, 1); }
    else if (type === 'drift') { o.tf = `translate(${(1 - e) * -8}%,${(1 - e) * 4}%)`; o.op = e; }
    else if (type === 'blur') { o.filt = `blur(${(1 - e) * 20 * u}px)`; o.op = e; }
    else if (type === 'flip') { o.tf = `perspective(${1400 * u}px) rotateY(${(1 - e) * 90}deg)`; o.op = p > 0 ? 1 : 0; }
    else if (type === 'spin') o.tf = `rotate(${(1 - e) * -200}deg) scale(${e})`;
    else if (type === 'wipe') o.clip = `inset(-20% ${(1 - easeInOut(p)) * 100}% -20% -20%)`;
    else if (type === 'flicker') o.op = p >= 1 ? 1 : (Math.sin(q * 40) > 0.2 - p ? 1 : 0.15);
    else if (type === 'stomp') {
      const aa = 0.32;
      if (p < aa) { const r = easeOut(p / aa) ** 2; o.tf = `scale(${1 + (1 - r) * (0.6 + m.hard)})`; o.op = clamp(p / aa * 2, 0, 1); }
      else { const r = (p - aa) / (1 - aa), amp = (1 - r) ** 2 * (2 + m.hard * 10) * u; o.tf = `translate(${Math.sin(r * 55) * amp}px,${Math.cos(r * 43) * amp}px)`; }
    }
    return o;
  }

  /* Movements on a whole photo or clip on the main row (2.0). The same moves as on words, but given as plain numbers,
     so the finished video (edits/render.py, frame by frame) and the preview move the picture exactly alike.
     Gives {op: see-through 0 to 1, x, y: shift as parts of the frame, s: size, r: turn in degrees, blur: px on a 1920-wide frame}.
     Rise from a line, wipe on and flip are for words only. */
  root.ITEM_MOVES = [...root.FX_MOVES.filter(m => !['riseline', 'wipeon', 'flip'].includes(m.id)), M('punch', 'Punch in', 'at')];
  root.itemPose = function (moves, q, len) {
    const P = {op: 1, x: 0, y: 0, s: 1, r: 0, blur: 0};
    (moves || []).forEach(m0 => {
      const m = {...MDEF, ...m0};
      if (m.when === 'at') {  // Punch in: a quick zoom toward a spot at a moment, a hold, and back out
        const Q = Math.max(0.02, m.quick), a = m.at, b = a + Math.max(0.1, m.len);
        const k = q < a || q > b + Q ? 0 : q < a + Q ? easeOut((q - a) / Q) : q <= b ? 1 : 1 - easeInOut((q - b) / Q);
        const s = 1 + (m.close - 1) * k;
        P.x += (m.ax - 0.5) * (1 - s); P.y += (m.ay - 0.5) * (1 - s); P.s *= s;
        return;
      }
      if (m.when === 'all') {
        const sp = 1.6 - m.amt, s = Math.sin(q * Math.PI * 2 / sp);
        if (m.what === 'bounce') P.y += -Math.abs(s) * 0.06 * (0.5 + m.amt);
        else if (m.what === 'float') P.y += s * 0.03;
        else if (m.what === 'pulse') P.s *= 1 + Math.max(0, s) * 0.12 * (0.5 + m.amt);
        else if (m.what === 'shake') { P.x += Math.sin(q * 50) * 8 * m.amt / 1920; P.y += Math.cos(q * 41) * 6 * m.amt / 1080; }
        else if (m.what === 'wiggle') P.r += s * 6 * (0.5 + m.amt);
        else if (m.what === 'flicker') P.op *= Math.sin(q * 23) > 0.85 ? 0.35 : 1;
        else if (m.what === 'spinloop') P.r += (q / sp) * 360;
        else if (m.what === 'fade') P.op *= 0.5 + 0.5 * m.amt;
        return;
      }
      const L = Math.max(0.05, +m.len || 0.6), out = m.when === 'out';
      const p = out ? clamp((len - q) / L, 0, 1) : clamp(q / L, 0, 1), e = easeOut(p), type = TYPE[m.what] || 'fade';
      if (type === 'fade') P.op *= easeInOut(p);
      else if (type === 'shrink') P.s *= e;
      else if (type === 'pop') {
        const peak = m.peak, sp = m.spring, aa = 0.42; let s;
        if (p < aa) s = peak * easeOut(p / aa); else { const r = (p - aa) / (1 - aa); s = 1 + (peak - 1) * Math.exp(-(6 - 3 * sp) * r) * Math.cos((1 + sp * 4) * Math.PI * r); }
        P.s *= s; P.op *= clamp(p * 6, 0, 1);
      } else if (type === 'slide') {
        const d = (1 - e) * (out ? -1 : 1);  // a whole picture slides all the way in from the edge
        if (m.dir === 'left') P.x -= d; else if (m.dir === 'right') P.x += d; else if (m.dir === 'down') P.y -= Math.abs(d); else P.y += Math.abs(d);
      } else if (type === 'rise') {
        const d = (1 - e) * 0.6; P.op *= clamp(p * 2.5, 0, 1);
        if (m.rdir === 'down') P.y -= d; else if (m.rdir === 'left') P.x -= d; else if (m.rdir === 'right') P.x += d; else P.y += d;
      } else if (type === 'drop') { P.y += p < 0.6 ? -(1 - easeOut(p / 0.6)) * 1.2 : Math.sin((p - 0.6) / 0.4 * Math.PI) * -0.06 * (1 - p); P.op *= clamp(p * 4, 0, 1); }
      else if (type === 'drift') { P.x += (1 - e) * -0.08; P.y += (1 - e) * 0.04; P.op *= e; }
      else if (type === 'blur') { P.blur += (1 - e) * 20; P.op *= e; }
      else if (type === 'spin') { P.r += (1 - e) * -200; P.s *= e; }
      else if (type === 'flicker') P.op *= p >= 1 ? 1 : (Math.sin(q * 40) > 0.2 - p ? 1 : 0.15);
      else if (type === 'stomp') {
        const aa = 0.32;
        if (p < aa) { const r = easeOut(p / aa) ** 2; P.s *= 1 + (1 - r) * (0.6 + m.hard); P.op *= clamp(p / aa * 2, 0, 1); }
        else { const r = (p - aa) / (1 - aa), amp = (1 - r) ** 2 * (2 + m.hard * 10); P.x += Math.sin(r * 55) * amp / 1920; P.y += Math.cos(r * 43) * amp / 1080; }
      }
    });
    return P;
  };
  // the whole track, one pose per frame (the finished video asks for this)
  root.itemTrack = (moves, len, fps) => Array.from({length: Math.max(1, Math.round(len * fps))}, (_, f) => { const P = root.itemPose(moves, f / fps, len); return [P.op, P.x, P.y, P.s, P.r, P.blur]; });

  /* ---------------- Building one piece ---------------- */
  root.fxSettings = p => ({...((KINDS[p.what] || {}).set || {}), ...(p.set || {})});
  root.fxMoves = p => Array.isArray(p.moves) ? p.moves : (KINDS[p.what] || {}).moves || [];
  root.fxPos = p => ({...(KINDS[p.what] || {}).pos, size: 1, ...(p.pos || {})});
  root.isFx = p => !!(p && KINDS[p.what]);
  /* Put a piece into el, on a frame W x H (design pixels), and get back pose(t): show it as it looks t seconds in. */
  root.buildFx = function (el, piece, W, H) {
    const kd = KINDS[piece.what]; if (!kd) return null;
    const k = root.fxSettings(piece), pos = root.fxPos(piece), moves = root.fxMoves(piece), len = piece.len || kd.len, u = W / 1920;
    el.innerHTML = `<div class="fe" style="width:${W}px;height:${H}px;--dw:${W}px;--dh:${H}px">${kd.back ? kd.back(k) : ''}<div class="fx-el fx-${kd.id}${kd.full ? ' full' : ''}">${kd.html(k, piece)}</div></div>`;
    const box = el.querySelector('.fx-el'), back = el.querySelector('.bk'), color = k.color;
    if (k.ff) box.style.fontFamily = k.ff;
    if (color && kd.group === 'words') box.style.color = color;
    const base = kd.full ? '' : `translate(-50%,-50%)`;
    const own = `${kd.id === 'bigword' ? `rotate(${(k.tilt || 0) > 180 ? k.tilt - 360 : k.tilt || 0}deg) ` : ''}scale(${pos.size || 1})`;
    if (!kd.full) { box.style.left = (pos.x * W) + 'px'; box.style.top = (pos.y * H) + 'px'; }
    const pose = t => {
      const q = Number.isFinite(t) ? Math.max(0, t) : 0;
      if (kd.tick) kd.tick(box, k, q, len, piece);
      let op = 1, tf = '', clip = '', filt = '';
      moves.forEach(m => { const o = moveFx(m, q, len, u, W); op *= o.op; if (o.tf) tf += ' ' + o.tf; if (o.clip) clip = o.clip; if (o.filt) filt += ' ' + o.filt; });
      box.style.opacity = op; box.style.transform = `${base} ${tf} ${kd.full ? '' : own}`.replace(/\s+/g, ' ').trim();
      box.style.clipPath = clip; box.style.filter = filt.trim();
      if (back) back.style.opacity = op;
    };
    pose(0);
    return pose;
  };

  /* The look of every kind, as one stylesheet (pixels on a 1920-wide frame). */
  root.fxCSS = () => `
    .fe{position:absolute;left:0;top:0;overflow:hidden;pointer-events:none;font-family:Inter,system-ui,sans-serif}
    .fe .bk{position:absolute;inset:0}
    .fx-el{position:absolute;white-space:nowrap;transform-origin:50% 50%;line-height:1;text-align:center}
    .fx-el.full{inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
    .fx-el .ch,.fx-el .kw{display:inline-block;white-space:pre}
    .fx-bigword{font-weight:900;font-size:216px;letter-spacing:-.01em;-webkit-text-stroke:4px #111;text-shadow:0 11px 0 #111}
    .fx-writetitle{font-size:150px;text-shadow:0 6px 30px rgba(0,0,0,.6)}
    .fx-writetitle .ink{display:inline-block;padding:0 .15em}
    .fx-writetitle small,.fx-endscreen small{display:block;font-size:46px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;margin-top:22px;font-family:Inter,system-ui,sans-serif;opacity:.9}
    .fx-quote .card{width:calc(var(--dw) * .66);white-space:normal;border-radius:22px;padding:44px 56px;box-shadow:0 22px 64px rgba(0,0,0,.55);text-align:left}
    .fx-quote .q{font-size:62px;line-height:1.3;font-style:italic;font-weight:600}
    .fx-quote .who{font-size:34px;margin-top:22px;opacity:.7;font-family:Inter,system-ui,sans-serif;font-weight:600;text-transform:uppercase;letter-spacing:.1em}
    .fx-endscreen{font-weight:900;font-size:118px;white-space:normal;padding:0 8%}
    .fx-location .pill{display:flex;align-items:center;gap:16px;border-radius:60px;padding:14px 32px 14px 20px;font-weight:800;font-size:50px;box-shadow:0 11px 32px rgba(0,0,0,.5)}
    .fx-location svg{width:52px;height:52px}
    .fx-datestamp{font-weight:700;font-size:54px;letter-spacing:.06em;text-shadow:0 0 11px rgba(255,140,0,.8)}
    .fx-typewriter,.fx-scramble,.fx-slot,.fx-stagger,.fx-kinslam,.fx-kinstack,.fx-kinzoom{font-weight:900;font-size:140px;text-shadow:0 6px 30px rgba(0,0,0,.6)}
    .fx-typewriter{font-weight:700}
    .fx-slot .sl{display:inline-block;height:1.15em;overflow:hidden;vertical-align:top;line-height:1.15}
    .fx-slot .sl{position:relative}.fx-slot .gh{visibility:hidden}.fx-slot .col{position:absolute;left:50%;top:0;text-align:center;line-height:1.15}
    .fx-kinstack .kw{display:block}.fx-kinstack{text-transform:uppercase;font-size:150px;line-height:1.05}
    .fx-kinslam,.fx-kinzoom{text-transform:uppercase;font-size:170px}
    .fx-kinzoom .w{position:relative;width:1px;height:1px}
    .fx-kinzoom .kw{position:absolute;left:0;top:0}
    .fx-listbul .ls,.fx-listcheck .ls,.fx-listcross .ls{text-align:left;font-weight:800;font-size:66px;line-height:1.6;text-shadow:0 4px 18px rgba(0,0,0,.8)}
    .fx-el .li i{font-style:normal;display:inline-block;width:1.1em}
    .fx-el .li span{position:relative}
    .fx-el .li.done span{opacity:.6}
    .fx-el .li.done span::after{content:"";position:absolute;left:-4px;right:-4px;top:52%;height:7px;background:currentColor;border-radius:4px}
    .fx-el svg{display:block;overflow:visible}
    .fx-el .bd{width:173px;height:173px;display:flex;align-items:center;justify-content:center;font-weight:900;box-shadow:0 11px 32px rgba(0,0,0,.5);box-sizing:border-box;letter-spacing:-.03em;line-height:1}
    .fx-badgepop .star{position:relative;width:230px;height:230px}
    .fx-badgepop .star svg{position:absolute;inset:0;width:100%;height:100%}
    .fx-badgepop .star b{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:54px;transform:rotate(-12deg)}
    .fx-check .ck{width:194px;height:194px}
    .fx-callout .co{position:relative;border-radius:26px;padding:18px 34px;font-weight:800;font-size:54px;box-shadow:0 11px 32px rgba(0,0,0,.5)}
    .fx-callout .co.tail-left::after,.fx-callout .co.tail-right::after{content:"";position:absolute;bottom:-28px;border:16px solid transparent;border-top:16px solid var(--c);border-width:16px 14px}
    .fx-callout .co.tail-left::after{left:18%}.fx-callout .co.tail-right::after{right:18%}
    .fx-spotlight .spot{position:absolute;inset:0}
    .fx-countdown .cd{position:relative;width:324px;height:324px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:216px}
    .fx-countdown .cd svg{position:absolute;inset:0;width:100%;height:100%}
    .fx-countdown .cd b{position:relative;display:block;line-height:1}
    .fx-countdown .cd.look-plain b,.fx-countdown .cd.look-ring b{text-shadow:0 8px 30px rgba(0,0,0,.6)}
    .fx-countup .cu{border-radius:26px;padding:18px 36px;font-weight:900;font-size:86px;box-shadow:0 11px 32px rgba(0,0,0,.5);font-variant-numeric:tabular-nums}
    .fx-progress .pg{width:calc(var(--dw) * .5)}
    .fx-progress .pg span{display:block;color:#fff;font-weight:800;font-size:40px;margin-bottom:14px;text-shadow:0 3px 12px rgba(0,0,0,.8)}
    .fx-progress .tr{height:40px;background:rgba(0,0,0,.45);border-radius:20px;overflow:hidden}
    .fx-progress .tr i{display:block;height:100%;border-radius:20px}
    .fx-ring .rg{position:relative;width:260px;height:260px}
    .fx-ring .rg svg{position:absolute;inset:0;width:100%;height:100%}
    .fx-ring .rg b{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:66px}`;
})(typeof window !== 'undefined' ? window : globalThis);
