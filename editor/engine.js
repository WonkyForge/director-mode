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
  // softest S curve: no speed and no push at either end (render.py ease_q uses the same one for moves)
  const easeSoft = p => { p = clamp(p, 0, 1); return p * p * p * (p * (6 * p - 15) + 10); };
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
  K('tag', {group: 'words', sub: 'Little labels', label: 'Color tag', row: 'words', len: 4, pos: {x: 0.5, y: 0.6},
    set: {a: 'What happened next', color: '#1c1a10', bgc: '#F9B625', ff: ''},
    fields: [F.text('a', 'Words'), F.color('color', 'Words color'), F.color('bgc', 'Tag color'), F.font(), F.size()],
    html: k => `<div class="pill" style="background:${esc(k.bgc)}"><span>${esc(k.a)}</span></div>`,
    moves: [IN('slide', 0.45, {dir: 'up'}), OUT('fade', 0.4)]});
  /* ---------------- Notebook pieces (a paper page, taped pictures, pen notes) ---------------- */
  const imgURL = n => root.FX_IMG ? root.FX_IMG(n) : '/media/photo/' + encodeURIComponent(n) + '.jpg';
  const penSpans = s => String(s ?? '').split('\n').map(line => `<span class="ln">${line.split(/(\s+)/).map(w => /^\s+$/.test(w) ? ' ' : w ? `<span class="pw">${chars(w).map(c => `<span class="pc">${esc(c)}</span>`).join('')}</span>` : '').join('')}</span>`).join('');
  // write the pen letters in one by one, starting t0 seconds in; gives back the second it finishes
  const penTick = (box, q, t0, step = 0.045) => {
    const cs = box.querySelectorAll('.pc');
    cs.forEach((c, i) => { const p = clamp((q - t0 - i * step) / 0.1, 0, 1); c.style.clipPath = p >= 1 ? '' : `inset(-30% ${(1 - p) * 105}% -30% -10%)`; });
    const end = t0 + cs.length * step + 0.1, ul = box.querySelector('.pul path');
    if (ul) { ul.style.strokeDashoffset = 1 - easeOut((q - end) / 0.35); ul.style.opacity = q > end ? 1 : 0; }
    return end;
  };
  const PEN_UL = `<svg class="pul" viewBox="0 0 200 12"><path pathLength="1" d="M3 7 C 40 2, 70 10, 110 5 S 170 4, 197 8"/></svg>`;
  const dropIn = (el, q, t0, tilt = 0) => { if (!el) return; const p = clamp((q - t0) / 0.45, 0, 1), e = easeOut(p); el.style.opacity = clamp((q - t0) / 0.15, 0, 1); el.style.transform = `translateY(${(1 - e) * -46}px) rotate(${tilt + (1 - e) * -5}deg) scale(${0.92 + 0.08 * e})`; };
  // the window shows the video under the page: frame the clip so the person sits in it (a clip can only zoom in, so the window is big)
  const WINS = {left: [96, 150, 640, 780], right: [1184, 150, 640, 780]};
  const sheetFace = k => WINS[k.win] || null;
  root.FX_SHEET_WINS = WINS;
  K('sheet', {group: 'shapes', sub: 'Notebook', label: 'Notebook page', row: 'over', len: 5, full: true, pos: {x: 0.5, y: 0.5},
    set: {bg: 'paper', win: 'left', img: '', tilt: 2, kick: '', head: '', note: '', noteat: 0.8, under: true, imgat: 0.15, gap: 0.09, phone: false},
    fields: [F.select('bg', 'Page', [['paper', 'Dotted paper'], ['yellow', 'Yellow cover']]), F.select('win', 'Window to the video', [['left', 'Left'], ['right', 'Right'], ['none', 'None']]),
      F.text('img', 'Picture (file names, | between)'), F.toggle('phone', 'Phone frame'), F.range('imgat', 'Picture drops in', 0, 10, 0.1, 'sec'), F.range('gap', 'Between pictures', 0, 3, 0.05, 'sec'), F.text('kick', 'Small label'), F.text('head', 'Headline'), F.lines('note', 'Pen note'), F.range('noteat', 'Note starts', 0, 10, 0.1, 'sec'), F.toggle('under', 'Underline the note')],
    html: k => {
      const r = 30, holeOf = w => w ? ` M${w[0] + r} ${w[1]} h${w[2] - 2 * r} a${r} ${r} 0 0 1 ${r} ${r} v${w[3] - 2 * r} a${r} ${r} 0 0 1 -${r} ${r} h-${w[2] - 2 * r} a${r} ${r} 0 0 1 -${r} -${r} v-${w[3] - 2 * r} a${r} ${r} 0 0 1 ${r} -${r} z` : '';
      // one page's words and pictures, laid out beside its window. `ghost` = the page before this one, drawn unseen so the picture can glide from where it was
      const areaOf = (k, ghost) => {
        const w = sheetFace(k);
        const imgs = String(k.img || '').split('|').map(x => x.trim()).filter(Boolean);
        const area = !w ? [150, 80, 1620, 920] : k.win === 'left' ? [800, 90, 1030, 900] : [90, 90, 1030, 900];
        const words = `${k.kick ? `<div class="kick">${esc(k.kick)}</div>` : ''}${k.head ? `<div class="head">${esc(k.head).replace(/\n/g, '<br>')}</div>` : ''}`;
        const note = k.note ? `<div class="pen">${penSpans(k.note)}${k.under !== false ? PEN_UL : ''}</div>` : '';
        const pics = imgs.length > 1
          ? `<div class="grid g${imgs.length <= 4 ? imgs.length : imgs.length <= 6 ? 3 : 4}">${imgs.map((n, i) => `<div class="thumb" data-i="${i}" style="--r:${((rnd(i, 3) - 0.5) * 5).toFixed(2)}deg"><img src="${esc(imgURL(n))}"></div>`).join('')}</div>`
          : imgs.length ? `<div class="card${k.phone ? ' phone' : ''}"><i class="tape"></i><img src="${esc(imgURL(imgs[0]))}"${+k.big ? ` style="width:${+k.big}px"` : ''}></div>` : '';
        return `<div class="area${ghost ? ' ghost' : ''}${imgs.length ? '' : ' solo'}" style="left:${area[0]}px;top:${area[1]}px;width:${area[2]}px;height:${area[3]}px">${words}${pics}${note}</div>`;
      };
      const pv = k.prev && typeof k.prev === 'object' ? k.prev : null, w = sheetFace(k), pw = pv ? sheetFace(pv) : null, swap = pv && (pv.win || 'none') !== (k.win || 'none');
      const rim = (w, c) => w ? `<div class="rim ${c}" style="left:${w[0]}px;top:${w[1]}px;width:${w[2]}px;height:${w[3]}px"></div>` : '';
      const shut = (w, c) => w ? `<div class="shut pap ${c}" style="left:${w[0]}px;top:${w[1]}px;width:${w[2]}px;height:${w[3]}px;background-position:${-w[0]}px ${-w[1]}px"></div>` : '';
      return `<div class="pg ${k.bg === 'yellow' ? 'yel' : 'pap'}" style="clip-path:path(evenodd,'M0 0 H1920 V1080 H0 Z${holeOf(w)}${swap ? holeOf(pw) : ''}')"></div>
        ${swap ? shut(pw, 'closing') + shut(w, 'opening') + rim(pw, 'closing') : ''}${rim(w, swap ? 'opening' : '')}
        ${pv ? areaOf(pv, true) : ''}${areaOf(k, false)}`;
    },
    tick: (el, k, q, len) => {
      const main = el.querySelector('.area:not(.ghost)'), ghost = el.querySelector('.area.ghost'), card = main.querySelector('.card'), from = ghost && ghost.querySelector('.card');
      const sm = p => p * p * (3 - 2 * p), T = 0.75;
      const same = from && String(k.prev.img || '') === String(k.img || '');
      if (card && same) {  // the same picture was on the page before: glide and grow from where it was, no second drop-in
        card.style.transform = ''; card.style.opacity = 1; from.style.transform = '';
        const a = from.getBoundingClientRect(), b = card.getBoundingClientRect(), sc = (el.getBoundingClientRect().width / 1920) || 1;
        const p = sm(clamp(q / T, 0, 1)), z = b.width ? a.width / b.width : 1, t0 = +(k.prev.tilt || 0), t1 = +k.tilt || 0;
        const dx = ((a.left + a.width / 2) - (b.left + b.width / 2)) / sc, dy = ((a.top + a.height / 2) - (b.top + b.height / 2)) / sc;
        card.style.transform = `translate(${dx * (1 - p)}px,${dy * (1 - p)}px) scale(${z + (1 - z) * p}) rotate(${t0 + (t1 - t0) * p}deg)`;
        from.style.visibility = 'hidden';
      } else if (ghost) {  // a new picture on a page that stays: the old one fades away as the new one settles in, no drop
        if (from) { from.style.transform = `rotate(${+(k.prev.tilt || 0)}deg)`; from.style.opacity = 1 - clamp(q / 0.35, 0, 1); }
        if (card) { const p = sm(clamp((q - 0.15) / 0.55, 0, 1)); card.style.opacity = p; card.style.transform = `translateY(${(1 - p) * 14}px) rotate(${+k.tilt || 0}deg)`; }
      } else dropIn(card, q, +k.imgat || 0, +k.tilt || 0);
      if (ghost) {  // the old page's words fade away; its window closes while the new one opens
        ghost.querySelectorAll('.kick,.head,.pen,.grid').forEach(x => { x.style.opacity = 1 - clamp(q / 0.25, 0, 1); });
        const c = clamp(q / 0.3, 0, 1), o = clamp((q - 0.2) / 0.35, 0, 1);
        el.querySelectorAll('.shut.closing').forEach(x => { x.style.opacity = c; });
        el.querySelectorAll('.rim.closing').forEach(x => { x.style.opacity = 1 - c; });
        el.querySelectorAll('.shut.opening').forEach(x => { x.style.opacity = 1 - o; });
        el.querySelectorAll('.rim.opening').forEach(x => { x.style.opacity = o; });
      }
      const d = ghost ? 0.3 : 0;
      ghost && ghost.querySelectorAll('.thumb').forEach(t => { t.style.transform = `rotate(${parseFloat(t.style.getPropertyValue('--r')) || 0}deg)`; });
      main.querySelectorAll('.thumb').forEach((t, i) => dropIn(t, q, (+k.imgat || 0) + i * (+k.gap || 0), parseFloat(t.style.getPropertyValue('--r')) || 0));
      const hd = main.querySelector('.head'), kk = main.querySelector('.kick');
      if (kk) kk.style.opacity = clamp((q - d) / 0.3, 0, 1);
      if (hd) { const p = easeOut(clamp((q - d - 0.08) / 0.5, 0, 1)); hd.style.opacity = p; hd.style.transform = `translateY(${(1 - p) * 26}px)`; }
      penTick(main, q, +k.noteat || 0);
      if (ghost) { const gp = ghost.querySelector('.pen'); if (gp) penTick(gp.parentNode === ghost ? ghost : gp, 99, 0); }
    }, moves: []});
  K('inknote', {group: 'words', sub: 'Notebook', label: 'Pen note', row: 'words', len: 4, pos: {x: 0.76, y: 0.3},
    set: {a: 'the most important\nwork on the planet', color: '#2346b4', paper: true, tilt: 356, under: true},
    fields: [F.lines('a', 'Words (one line per line)'), F.color('color', 'Pen color'), F.toggle('paper', 'On a paper scrap'), F.toggle('under', 'Underline'), F.dial('tilt', 'Tilt'), F.size()],
    html: k => `<div class="scrap${k.paper ? ' on' : ''}" style="--pen:${esc(k.color)};transform:rotate(${(k.tilt || 0) > 180 ? k.tilt - 360 : k.tilt || 0}deg)">${k.paper ? '<i class="tape"></i>' : ''}<div class="pen">${penSpans(k.a)}${k.under ? PEN_UL : ''}</div></div>`,
    tick: (el, k, q) => { penTick(el, q, k.paper ? 0.3 : 0.05); },
    moves: [IN('pop', 0.35), OUT('fade', 0.35)]});
  K('piccard', {group: 'shapes', sub: 'Notebook', label: 'Taped picture', row: 'over', len: 4, pos: {x: 0.77, y: 0.42},
    set: {img: '', w: 30, tilt: 3, cap: ''},
    fields: [F.text('img', 'Picture (file name)'), F.range('w', 'Width', 10, 80, 1, '%'), F.dial('tilt', 'Tilt'), F.text('cap', 'Words under it')],
    html: k => `<div class="card" style="width:calc(var(--dw) * ${(+k.w || 30) / 100});transform:rotate(${(k.tilt || 0) > 180 ? k.tilt - 360 : k.tilt || 0}deg)"><i class="tape"></i>${k.img ? `<img src="${esc(imgURL(k.img))}">` : '<div style="height:200px"></div>'}${k.cap ? `<div class="cap">${esc(k.cap)}</div>` : ''}</div>`,
    moves: [IN('drop', 0.5), OUT('fade', 0.35)]});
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
    fields: [F.lines(), F.color(), F.color('mark', 'Mark color'), F.select('shadow', 'Shadow', [['on', 'On'], ['off', 'Off (for light backgrounds)']]), F.font(), F.size()],
    html: k => `<div class="ls"${k.shadow === 'off' ? ' style="text-shadow:none"' : ''}>${String(k.a || '').split('\n').filter(x => x.trim()).map(l => `<div class="li"><i style="color:${esc(k.mark)}">${mark}</i><span>${esc(l)}</span></div>`).join('')}</div>`,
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

  /* ---------------- Captions that follow the voice (2.0 Stage 5) ----------------
     set.w holds the words said with their times, [word, from, to] in seconds from the piece's start (made from the
     transcript by edits/words.py). set.a is the same words as one paragraph you can change: when the number of words
     still matches, each word keeps its time; when it doesn't (or "Follow the voice" is off), they're spread out evenly.
     Every style works wide or tall. Sizes come from the approved examples (a 640 x 360 or 360 x 640 frame), scaled up. */
  const mcv = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  const textW = (font, s) => { if (!mcv) return 0; mcv.font = font; return mcv.measureText(s).width; };
  const lerp = (a, b, k) => a + (b - a) * k;
  const Eo = n => p => 1 - Math.pow(1 - clamp(p, 0, 1), n), Ei = n => p => Math.pow(clamp(p, 0, 1), n);
  const spring = (t, d = 0.4, b = 1.8) => t <= 0 ? 0 : 1 - Math.exp(-6 * t / d) * Math.cos(b * Math.PI * Math.min(t / d, 3));
  const popScale = (t, peak = 1.2, d = 0.45, b = 2) => { if (t < 0) return 0; const a = d * 0.35; return t < a ? peak * Eo(3)(t / a) : 1 + (peak - 1) * Math.exp(-5 * (t - a) / d) * Math.cos(b * Math.PI * (t - a) / d); };
  const kick = (t, d = 0.5, b = 1.5) => t < 0 ? 0 : Math.exp(-4 * t / d) * Math.sin(b * Math.PI * t / d);
  root.capWords = (k, len) => {
    const said = String(k.a || '').split(/\s+/).filter(Boolean), w = Array.isArray(k.w) ? k.w : [];
    if (k.voice !== false && w.length && w.length === said.length) return said.map((s, i) => ({w: s, a: +w[i][1], b: +w[i][2]}));
    const t0 = k.voice !== false && w.length ? +w[0][1] : 0.2;
    const t1 = k.voice !== false && w.length ? +w[w.length - 1][2] : t0 + said.length * 0.38;
    const st = (Math.max(t0 + 0.2, Math.min(t1, (len || 99) - 0.3)) - t0) / Math.max(1, said.length);
    return said.map((s, i) => ({w: s, a: t0 + i * st, b: t0 + (i + 0.85) * st}));
  };
  function groupWords(ws, o) {  // a new group after a pause, at the end of a sentence, or when it gets too long
    const out = []; let cur = [];
    ws.forEach((w, i) => {
      const prev = ws[i - 1];
      const tooLong = o.maxW ? textW(o.font, [...cur, w].map(x => o.up ? x.w.toUpperCase() : x.w).join(' ')) > o.maxW : false;
      if (cur.length && (cur.length >= (o.maxWords || 99) || w.a - prev.b >= (o.pause ?? 0.45) || (o.punct !== false && /[.?!,:]$/.test(prev.w) && (o.comma || !/,$/.test(prev.w))) || tooLong)) { out.push(cur); cur = []; }
      cur.push(w);
    });
    if (cur.length) out.push(cur);
    return out;
  }
  function groupAt(groups, T, lead = 0.08, hold = 0.5) {  // the group on screen at T (it stays a moment after its last word)
    for (let j = 0; j < groups.length; j++) {
      const g = groups[j], nx = groups[j + 1], a = g[0].a - lead, b = Math.min(g[g.length - 1].b + hold, nx ? nx[0].a - lead : 1e9);
      if (T >= a && T < b) return j;
    }
    return -1;
  }
  const capFont = (k, fs, wt = 800) => `${wt} ${fs}px ${(k.ff || "'Avenir Next','Helvetica Neue',Arial,sans-serif").replace(/"/g, "'")}`;  // single quotes: it sits inside style="..." 
  const mixHex = (a, b, k) => { const p = x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16)); const A = p(a), B = p(b); return `rgb(${A.map((v, i) => Math.round(lerp(v, B[i], k))).join(',')})`; };
  const EMOJI = {fish: '🐟', eyeball: '👁️', eye: '👁️', eat: '😋', horrible: '🤢', start: '🏁', sure: '👍', water: '💦', freezing: '🥶', jumped: '🤸', together: '🤝', love: '❤️', happy: '😊',
    birthday: '🎂', cake: '🎂', beach: '🏖️', sun: '☀️', snow: '❄️', christmas: '🎄', dog: '🐶', cat: '🐱', wow: '🤩', funny: '😂', laugh: '😂', party: '🎉', win: '🏆', fast: '⚡', fire: '🔥', yes: '✅', no: '🚫', music: '🎵', food: '😋', pizza: '🍕', ice: '🧊', hot: '🥵', cold: '🥶', car: '🚗', plane: '✈️', home: '🏠', friends: '🤝', family: '👨‍👩‍👧', baby: '👶', ball: '⚽', game: '🎮'};
  const FILLER = new Set('the a an and with no just that to for my is it of in on you we i so all right'.split(' '));
  const sr = s => { const v = Math.sin(s * 9999) * 10000; return v - Math.floor(v); };
  const CAP = {};
  // A box slides from word to word as each one is said.
  CAP.box = (st, ws, T, k, u, tall, W) => {
    const fs = (tall ? 34 : 38) * u, font = capFont(k, fs);
    if (!st.groups) st.groups = groupWords(ws, {maxW: W - (tall ? 40 : 80) * u, font, pause: 0.45});
    const g = groupAt(st.groups, T, 0.1, 0.5);
    if (st.gi !== g) {
      st.gi = g; st.el.innerHTML = ''; if (g < 0) return;
      st.el.innerHTML = `<div class="cl" style="position:relative;width:${W - (tall ? 40 : 80) * u}px;white-space:normal;text-align:center;font:${font};line-height:${fs * 1.4}px;color:${k.tcol};text-shadow:0 ${2 * u}px ${8 * u}px rgba(0,0,0,.7)"><div class="bx" style="position:absolute;background:${k.color};border-radius:${8 * u}px;z-index:0"></div>${st.groups[g].map(w => `<span style="position:relative;z-index:1;padding:0 ${fs * 0.18}px;display:inline-block">${esc(w.w)}</span>`).join(' ')}</div>`;
      st.els = [...st.el.querySelectorAll('span')]; st.els.forEach((e, i) => { e._w = st.groups[g][i]; }); st.bx = st.el.querySelector('.bx');
    }
    if (g < 0) return;
    let i = st.els.findIndex(e => T < e._w.b + 0.05); if (i < 0) i = st.els.length - 1;
    const cur = st.els[i], prev = st.els[Math.max(0, i - 1)], kk = i === 0 ? 1 : clamp(spring(T - cur._w.a, 0.25, 2.2), 0, 1.2), on = T >= cur._w.a - 0.02;
    Object.assign(st.bx.style, {left: lerp(prev.offsetLeft, cur.offsetLeft, kk) + 'px', top: (lerp(prev.offsetTop, cur.offsetTop, kk) - fs * 0.02) + 'px', width: lerp(prev.offsetWidth, cur.offsetWidth, kk) + 'px', height: fs * 1.32 + 'px', opacity: T < st.els[0]._w.a - 0.02 ? 0 : 1});
    st.els.forEach(e => { const now = e === cur && on; e.style.color = now ? '#111' : ''; e.style.textShadow = now ? 'none' : ''; });
  };
  // Two lines at a time; each word fills with color as it's said.
  CAP.karaoke = (st, ws, T, k, u, tall, W) => {
    const fs = (tall ? 32 : 34) * u, font = capFont(k, fs);
    if (!st.groups) st.groups = groupWords(ws, {maxW: (W - 60 * u) * 1.9, font, pause: 0.6, comma: false});
    const g = groupAt(st.groups, T, 0.1, 0.6);
    if (st.gi !== g) {
      st.gi = g; st.el.innerHTML = ''; if (g < 0) return;
      st.el.innerHTML = `<div style="width:${W - 60 * u}px;white-space:normal;text-align:center;font:${font};line-height:${fs * 1.35}px">${st.groups[g].map(w => `<span style="background:linear-gradient(90deg,${k.color} 50%,${k.tcol} 50%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 ${2 * u}px ${3 * u}px rgba(0,0,0,.8))">${esc(w.w)} </span>`).join('')}</div>`;
      st.els = [...st.el.querySelectorAll('span')]; st.els.forEach((e, i) => { e._w = st.groups[g][i]; });
    }
    if (g < 0) return;
    st.els.forEach(e => { const w = e._w, q = clamp((T - w.a) / Math.max(0.08, w.b - w.a), 0, 1); e.style.backgroundPosition = `${100 - q * 100}% 0`; });
  };
  // Two steady lines at a time, a whole phrase or sentence. Nothing moves; only the word being said changes color.
  CAP.steady = (st, ws, T, k, u, tall, W) => {
    const fs = (tall ? 28 : 32) * u, font = capFont(k, fs);
    if (!st.groups) st.groups = groupWords(ws, {maxW: (W - 60 * u) * 1.75, font, pause: 0.6, comma: false});
    const g = groupAt(st.groups, T, 0.1, 0.6);
    if (st.gi !== g) {
      st.gi = g; st.el.innerHTML = ''; if (g < 0) return;
      st.el.innerHTML = `<div style="width:${W - 60 * u}px;white-space:normal;text-align:center;font:${font};line-height:${fs * 1.35}px;color:${k.tcol};text-shadow:0 ${2 * u}px ${8 * u}px rgba(0,0,0,.8)">${st.groups[g].map(w => `<span>${esc(w.w)} </span>`).join('')}</div>`;
      st.els = [...st.el.querySelectorAll('span')]; st.els.forEach((e, i) => { e._w = st.groups[g][i]; });
    }
    if (g < 0) return;
    st.els.forEach((e, j) => { const w = e._w, nx = st.els[j + 1]; e.style.color = T >= w.a && T < (nx ? nx._w.a : w.b + 0.6) ? k.color : ''; });
  };
  // A few words at a time; each rises in as it's said, and the one being said is bigger and colored.
  CAP.bouncy = (st, ws, T, k, u, tall, W) => {
    const fs = (tall ? 44 : 40) * u, font = capFont(k, fs);
    if (!st.groups) st.groups = groupWords(ws, {maxW: W - (tall ? 40 : 120) * u, font, pause: 0.45});
    const g = groupAt(st.groups, T, 0.1, 0.5);
    if (st.gi !== g) {
      st.gi = g; st.el.innerHTML = ''; if (g < 0) return;
      st.el.innerHTML = `<div style="width:${W - 24 * u}px;white-space:normal;text-align:center;font:${font};line-height:${fs * 1.3}px;color:${k.tcol};text-shadow:0 ${3 * u}px ${10 * u}px rgba(0,0,0,.7)">${st.groups[g].map(w => `<span style="display:inline-block;margin:0 .14em">${esc(w.w)}</span>`).join('')}</div>`;
      st.els = [...st.el.querySelectorAll('span')]; st.els.forEach((e, i) => { e._w = st.groups[g][i]; });
    }
    if (g < 0) return;
    st.els.forEach((e, j) => {
      const w = e._w, nx = st.els[j + 1], q = spring(T - w.a, 0.4, 1.8), cur = T >= w.a && T < (nx ? nx._w.a : w.b + 0.5);
      e.style.transform = `translateY(${26 * u * (1 - q)}px) scale(${cur ? 1.14 : 1})`; e.style.opacity = clamp(q * 3, 0, 1); e.style.color = cur ? k.color : '';
    });
  };
  // One big word at a time pops in as it's said. Longer words get the color.
  CAP.pop = (st, ws, T, k, u, tall) => {
    let i = -1; for (let j = 0; j < ws.length; j++) { const w = ws[j], nx = ws[j + 1]; if (T >= w.a && T < Math.min(nx ? nx.a : 1e9, w.b + 0.6)) i = j; }
    if (st.gi !== i) {
      st.gi = i; st.el.innerHTML = ''; if (i < 0) return;
      const w = ws[i].w, big = (tall ? (w.length > 8 ? 62 : 84) : 56) * u;
      st.el.innerHTML = `<div style="font:${capFont(k, big, 900)};line-height:${big * 1.1}px;-webkit-text-stroke:${2 * u}px #111;paint-order:stroke fill;text-shadow:0 ${4 * u}px ${12 * u}px rgba(0,0,0,.6);color:${w.replace(/\W/g, '').length >= 5 ? k.color : k.tcol}">${esc(w)}</div>`;
      st.word = st.el.firstChild; st.r = (sr(i + 1) - 0.5) * 6;
    }
    if (i < 0) return;
    st.word.style.transform = `scale(${Math.max(0, popScale(T - ws[i].a, 1.18, 0.45, 2)).toFixed(4)}) rotate(${st.r}deg)`;
  };
  // Bold capital words; each gets its own colored box that wipes in from its left edge as it's said.
  const HL = {red: ['#ff1745', '#df1238', 'rgba(229,20,58,.32)'], yellow: ['#ffd23f', '#f2b500', 'rgba(242,181,0,.35)'], blue: ['#2f8cff', '#1663e0', 'rgba(22,99,224,.35)'], green: ['#2fd36b', '#13a84b', 'rgba(19,168,75,.35)']};
  CAP.hl = (st, ws, T, k, u, tall, W) => {
    const fs = (tall ? 30 : 26.7) * u, font = capFont(k, fs), gr = HL[k.hl] || HL.red;
    if (!st.groups) {
      const groups = groupWords(ws, {maxWords: 4, pause: 0.5, maxW: W - 2 * (100 / 3) * u - 20 * u, font, up: true});
      st.groups = groups.map((g, j) => { const nx = groups[j + 1]; return {g, a: g[0].a, end: Math.min(g[g.length - 1].b + 0.5, nx ? nx[0].a - 0.05 : 1e9)}; });
    }
    let g = st.groups.findIndex(G => T >= G.a && T <= G.end);
    if (st.gi !== g) {
      st.gi = g; st.el.innerHTML = ''; if (g < 0) return;
      st.el.innerHTML = `<div style="width:${W - 2 * (100 / 3) * u}px;display:flex;flex-wrap:wrap;justify-content:center;align-items:flex-end;gap:${(8 / 3 + 1) * u}px">${st.groups[g].g.map(w => `<span class="sp" style="position:relative;display:inline-block;padding:${fs * 0.075}px ${fs * 0.15}px ${fs * 0.1}px;font:${font};line-height:1;letter-spacing:.02em;text-transform:uppercase;color:${k.tcol};text-shadow:0 ${2 * u}px ${6 * u}px rgba(0,0,0,.45);transform-origin:50% 58%"><span class="bx" style="position:absolute;inset:0;border-radius:${fs / 8}px;background:linear-gradient(135deg,${gr[0]} 0%,${gr[1]} 100%);box-shadow:0 ${4 * u}px ${10 * u}px ${gr[2]};transform-origin:0 50%;opacity:0"></span><span style="position:relative">${esc(w.w)}</span></span>`).join('')}</div>`;
      st.els = [...st.el.querySelectorAll('.sp')].map((sp, i) => ({sp, bx: sp.firstChild, w: st.groups[g].g[i]}));
    }
    if (g < 0) return;
    const G = st.groups[g];
    st.el.firstChild.style.opacity = Math.min(Eo(2)((T - G.a) / 0.12), 1 - Ei(2)((T - (G.end - 0.1)) / 0.1));
    st.els.forEach(W2 => {
      const w = W2.w, d = Math.min(0.15, w.b - w.a); let o = 0, sx = 0;
      if (T >= w.a && T < w.b) { const q = Eo(2)((T - w.a) / d); o = q; sx = q; } else if (T >= w.b && T < w.b + 0.1) { const q = Ei(2)((T - w.b) / 0.1); o = 1 - q; sx = lerp(1, 1.02, q); }
      W2.bx.style.opacity = o; W2.bx.style.transform = `scaleX(${sx.toFixed(4)})`;
    });
  };
  // A soft pill with up to 4 small words; each turns dark as it's said and stays dark.
  const PILL = {light: ['#e7e5e7', '#A6A6A6', '#1C1E1D'], white: ['#ffffff', '#b4b4b4', '#111111'], yellow: ['#ffe36b', '#b39a3a', '#1c1a10'], dark: ['#1d1d1f', '#6b6b70', '#ffffff']};
  CAP.pill = (st, ws, T, k, u, tall, W) => {
    const fs0 = (tall ? 28 : 24) * u, cols = PILL[k.pill] || PILL.light, maxLine = W - 2 * (tall ? 22 : 40) * u;
    if (!st.groups) {
      const groups = groupWords(ws, {maxWords: 4, pause: 0.1, comma: true});
      st.groups = groups.map((g, j) => {
        let fs = fs0, font, lines;
        for (; ; fs -= 2 * u) {  // shrink until it fits on two lines
          font = capFont(k, fs, 700);
          const txt = g.map(w => w.w.toLowerCase());
          if (textW(font, txt.join(' ')) * 1.05 <= maxLine) { lines = [g]; break; }
          let best = null; for (let n = 1; n < g.length; n++) { const a = textW(font, txt.slice(0, n).join(' ')), b = textW(font, txt.slice(n).join(' ')); if (Math.max(a, b) * 1.05 <= maxLine && (!best || Math.abs(a - b) < best.d)) best = {n, d: Math.abs(a - b)}; }
          if (best) { lines = [g.slice(0, best.n), g.slice(best.n)]; break; }
          if (fs <= 14 * u) { lines = [g]; break; }
        }
        const nx = groups[j + 1], end = j === groups.length - 1 ? g[g.length - 1].b + 0.6 : Math.min(nx[0].a, g[g.length - 1].b + 0.3);
        return {g, lines, fs, font, a: g[0].a, end};
      });
    }
    const g = st.groups.findIndex(G => T >= G.a - 0.05 && T < G.end);
    if (st.gi !== g) {
      st.gi = g; st.el.innerHTML = ''; if (g < 0) return;
      const G = st.groups[g];
      st.el.innerHTML = `<div style="background:${cols[0]};border-radius:${G.fs * 0.3}px;box-shadow:0 ${u}px ${3 * u}px rgba(0,0,0,.12);padding:${G.fs * 0.25}px ${20 * u}px ${G.fs * 0.28}px;white-space:nowrap">${G.lines.map(l => `<div style="display:flex;justify-content:center;gap:${G.fs * 0.22}px;font:${G.font};line-height:1.16">${l.map(w => `<span style="color:${cols[1]}">${esc(w.w.toLowerCase())}</span>`).join('')}</div>`).join('')}</div>`;
      st.els = [...st.el.querySelectorAll('span')]; const flat = G.lines.flat(); st.els.forEach((e, i) => { e._w = flat[i]; });
    }
    if (g < 0) return;
    const G = st.groups[g];
    st.els.forEach((e, i) => { const q = i === 0 ? 1 : clamp((T - Math.max(G.a, e._w.a - 0.05)) / 0.1, 0, 1); e.style.color = mixHex(cols[1], cols[2], q); });
  };
  // Up to 3 heavy words with a black outline and a colored glow, squeezing in sideways; an emoji pops above key words.
  CAP.emoji = (st, ws, T, k, u, tall, W) => {
    const fs = (tall ? 30 : 24) * u * (k.big ? 1.5 : 1), font = capFont(k, fs, 900);
    if (!st.groups) {
      const groups = groupWords(ws, {maxWords: 3, pause: 0.1, comma: true, maxW: W * (1400 / 1920) / 1.14, font, up: true});
      const acc = ['#FF76FF', '#FF0002', '#B2F7FF'], own = k.emojis || {};
      st.groups = groups.map((g, gi) => {
        let emo = '';
        const words = g.map((w, i) => {
          const bare = w.w.toLowerCase().replace(/[^a-z]/g, ''); if (!emo && (own[bare] || EMOJI[bare])) emo = own[bare] || EMOJI[bare];
          const c = FILLER.has(bare) ? '#FFFFFF' : EMOJI[bare] || bare.length >= 6 ? acc[Math.floor(sr(gi * 23 + i * 31) * 3)] : sr(gi * 13 + i) > 0.55 ? acc[1 + Math.floor(sr(gi * 7 + i) * 2)] : '#FFFFFF';
          return {w, c};
        });
        return {g, words, emo};
      });
      st.groups.forEach((G, j) => { const prev = st.groups[j - 1], gap = prev ? G.g[0].a - prev.g[prev.g.length - 1].b : 1; G.vs = Math.max(0, G.g[0].a - Math.min(4 / 30, gap)); });
      st.groups.forEach((G, j) => { const nx = st.groups[j + 1]; G.ve = Math.min(nx ? nx.vs : 1e9, G.g[G.g.length - 1].b + 1.2); });
    }
    const g = st.groups.findIndex(G => T >= G.vs && T < G.ve);
    if (st.gi !== g) {
      st.gi = g; st.el.innerHTML = ''; if (g < 0) return;
      const G = st.groups[g], rgb = c => [1, 3, 5].map(n => parseInt(c.slice(n, n + 2), 16)).join(',');
      st.el.innerHTML = `<div class="eg" style="position:relative;display:flex;justify-content:center;gap:${fs * 0.2}px;white-space:nowrap;transform-origin:50% 50%">${G.words.map(({w, c}) => `<span style="font:${font};line-height:1.1;letter-spacing:-.03em;color:${c};-webkit-text-stroke:${Math.max(1, fs / 24)}px #000;paint-order:stroke fill;text-shadow:0 ${fs / 18}px ${fs / 9}px rgba(0,0,0,.7),0 0 2px rgba(${rgb(c)},1),0 0 ${fs / 9}px rgba(${rgb(c)},.6)">${esc(w.w.toUpperCase())}</span>`).join('')}${G.emo && k.emoji !== 'none' ? `<div class="em" style="position:absolute;left:50%;top:${-fs * 0.95}px;font:${fs * 0.78}px/1 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji';transform:translate(-50%,-50%)">${G.emo}</div>` : ''}</div>`;
      st.eg = st.el.firstChild; st.em = st.el.querySelector('.em');
    }
    if (g < 0) return;
    const G = st.groups[g], a = T - G.vs, ex = T - (G.ve - 0.1);
    let sx = lerp(0.8, 1, Eo(3)(a / 0.1333)), o = Eo(3)(a / 0.1333);
    if (ex > 0) { const q = Ei(2)(ex / 0.1); sx = lerp(1, 0.75, q); o = lerp(1, 0.8, q); }
    st.eg.style.opacity = o; st.eg.style.transform = `scaleX(${sx.toFixed(4)})`;
    if (st.em) st.em.style.transform = k.emoji === 'pop' ? `translate(-50%,-50%) scaleX(${(1 / sx).toFixed(4)}) scale(${Math.max(0, popScale(a - 0.06, 1.35, 0.5, 1.8)).toFixed(3)}) rotate(${(-12 * Math.max(0, kick(a - 0.06, 0.5, 1.5))).toFixed(2)}deg)` : 'translate(-50%,-50%)';
  };
  const capTick = style => (el, k, q, len) => {
    const fe = el.parentNode, W = parseFloat(fe.style.width) || 1920, H = parseFloat(fe.style.height) || 1080, tall = H > W, u = W / (tall ? 360 : 640);
    const key = JSON.stringify([k.a, k.w, k.voice, k.ff, k.color, k.tcol, k.hl, k.pill, k.emoji, k.big, len, W, H]);
    if (!el._cap || el._cap.key !== key) { el._cap = {key, el, gi: -2}; el.innerHTML = ''; }
    const ws = root.capWords(k, len);
    if (ws.length) CAP[style](el._cap, ws, q, k, u, tall, W);
  };
  const capFields = (look = []) => [F.lines('a', 'Words said'), F.toggle('voice', 'Follow the voice'), ...look, F.color('tcol', 'Words color'), F.font(), F.size()];
  const capKind = (id, style, label, x = {}) => K(id, Object.assign({group: 'captions', sub: 'Words that follow what people say', label, row: 'words', len: 6, pos: {x: 0.5, y: 0.8},
    set: {a: 'Words that follow what people say', w: [], voice: true, color: '#FFD23F', tcol: '#ffffff', ff: '', ...(x.set || {})},
    fields: capFields(x.look || [F.color('color', 'Highlight color')]), html: () => '', tick: capTick(style), moves: []}, x.more || {}));
  capKind('capbox', 'box', 'Highlight box');
  capKind('capkaraoke', 'karaoke', 'Karaoke fill');
  capKind('capsteady', 'steady', 'Steady phrase');
  capKind('capbouncy', 'bouncy', 'Bouncy phrase', {set: {color: '#5dff7a'}});
  capKind('cappop', 'pop', 'One word pop', {more: {pos: {x: 0.5, y: 0.62}}});
  capKind('caphl', 'hl', 'Highlight caption', {set: {hl: 'red'}, look: [F.select('hl', 'Box color', [['red', 'Red'], ['yellow', 'Yellow'], ['blue', 'Blue'], ['green', 'Green']])]});
  capKind('cappill', 'pill', 'Karaoke pill', {set: {pill: 'light'}, look: [F.select('pill', 'Pill color', [['light', 'Light gray'], ['white', 'White'], ['yellow', 'Yellow'], ['dark', 'Dark']])]});
  capKind('capemoji', 'emoji', 'Emoji pop', {set: {emoji: 'pop', big: false}, look: [F.select('emoji', 'Emoji', [['pop', 'Pops in'], ['still', 'Still'], ['none', 'None']]), F.toggle('big', 'Bigger words')]});

  /* ---------------- Name bars (lower thirds, 2.0 Stage 5) ----------------
     Each comes in on its own clock (Speed makes it quicker), holds, and goes out at the end of the piece.
     Sizes are pixels on a 1920-wide frame, from the approved examples. */
  const tw = (t, a, d, e = Eo(2)) => e(clamp((t - a) / d, 0, 1));
  const Eback = s => p => { p = clamp(p, 0, 1) - 1; return 1 + (s + 1) * p * p * p + s * p * p; };
  const Eio = n => p => { p = clamp(p, 0, 1); return p < 0.5 ? Math.pow(2 * p, n) / 2 : 1 - Math.pow(2 - 2 * p, n) / 2; };
  const F_OSWALD = "'Oswald','DIN Condensed','Avenir Next Condensed',sans-serif", F_MONO = "'Space Mono',Menlo,monospace", F_MONT = "'Montserrat','Avenir Next',sans-serif", F_ARCH = "'Archivo Black','Avenir Next',sans-serif", F_AV = "'Avenir Next',sans-serif";
  const ff = (k, d) => (k.ff || d).replace(/"/g, "'");
  const ltFields = (x = []) => [F.text('a', 'Name'), F.text('b', 'Second line'), ...x, F.range('speed', 'Speed', 0.5, 2, 0.05, 'pct', ['slow', 'quick']), F.font(), F.size()];
  const lt = (id, label, x) => K(id, Object.assign({group: 'lower', sub: 'Name bars', label, row: 'words', len: 5, pos: {x: 0.27, y: 0.8}, moves: []}, x,
    {set: {a: 'Grandma Jo', b: 'Best cookie maker', speed: 1, ff: '', ...x.set}}));
  const ltClock = (q, len, k) => { const s = k.speed || 1; return {s, ti: q * s, to: 4.25 + (q - Math.max(1.2 / s, len - 0.7 / s)) * s}; };
  // ours: two bars wipe on, then wipe off
  lt('ltwipe', 'Wipe bars', {set: {color: '#FFD23F', tcol: '#111111', soft: false}, fields: ltFields([F.color('color', 'Bar color'), F.color('tcol', 'Name color'), F.toggle('soft', 'Soft edge')]),
    html: k => `<div class="lt" style="text-align:left"><div class="b1" style="display:inline-block;background:${esc(k.color)};color:${esc(k.tcol)};font:800 90px ${ff(k, F_AV)};padding:24px 54px;letter-spacing:.02em">${esc(String(k.a).toUpperCase())}</div><br>${k.b ? `<div class="b2" style="display:inline-block;background:rgba(0,0,0,.78);color:#fff;font:600 48px ${F_AV};letter-spacing:.14em;padding:21px 54px;margin-top:6px">${esc(String(k.b).toUpperCase())}</div>` : ''}</div>`,
    tick: (el, k, q, len) => {
      const s = k.speed || 1, din = 0.5 / s, out = Math.max(0.3 + din + 0.3, len - din - 0.3), sf = k.soft ? 12 : 0;
      el.querySelectorAll('.b1,.b2').forEach((b, i) => {
        const d = i * 0.1 / s; let m;
        if (q < out + d) { const p = Eio(3)((q - 0.3 - d) / din) * (100 + sf); m = `linear-gradient(to right,#000 ${p - sf}%,transparent ${p}%)`; }
        else { const p = Eio(3)((q - out - d) / din) * (100 + sf); m = `linear-gradient(to right,transparent ${p - sf}%,#000 ${p}%)`; }
        b.style.webkitMaskImage = b.style.maskImage = m;
      });
    }});
  // ours: a line draws across, the name rises out of it and the second line drops out of it
  lt('ltline', 'Line and rise', {pos: {x: 0.3, y: 0.8}, set: {color: '#FFD23F'}, fields: ltFields([F.color('color', 'Line color')]),
    html: k => `<div style="position:relative;width:1000px;height:240px;text-align:left"><div class="ln" style="position:absolute;left:0;top:132px;width:900px;height:9px;background:${esc(k.color)};transform-origin:0 50%;border-radius:6px"></div>
      <div style="position:absolute;left:0;top:0;height:132px;width:1680px;overflow:hidden"><div class="nm" style="position:absolute;left:0;bottom:6px;font:700 102px ${ff(k, F_AV)};color:#fff;text-shadow:0 4px 18px rgba(0,0,0,.5)">${esc(k.a)}</div></div>
      <div style="position:absolute;left:0;top:141px;height:90px;width:1680px;overflow:hidden"><div class="ti" style="position:absolute;left:0;top:12px;font:500 51px ${F_AV};color:${esc(k.color)};letter-spacing:.06em;text-shadow:0 3px 12px rgba(0,0,0,.5)">${esc(k.b)}</div></div></div>`,
    tick: (el, k, q, len) => {
      const s = k.speed || 1, out = Math.max(1.2, len - 0.6);
      let lk = Eio(3)((q - 0.3) / (0.4 / s)); if (q > out + 0.2) lk = 1 - Eio(3)((q - out - 0.2) / (0.3 / s));
      el.querySelector('.ln').style.transform = `scaleX(${lk})`;
      let a = 1 - clamp(spring(q - 0.55 / s, 0.35 / s, 1.1), 0, 1.2), b = 1 - clamp(spring(q - 0.68 / s, 0.35 / s, 1.1), 0, 1.2);
      if (q > out - 0.1) { a = Ei(2)((q - out + 0.1) / 0.3); b = a; }
      el.querySelector('.nm').style.transform = `translateY(${a * 138}px)`; el.querySelector('.ti').style.transform = `translateY(${-b * 96}px)`;
    }});
  // ours: a white card slides in on a spring, then the words come in a beat later
  lt('ltcard', 'Slide card', {set: {color: '#FFD23F'}, fields: ltFields([F.color('color', 'Stripe color')]),
    html: k => `<div class="cd" style="position:relative;background:#fff;border-radius:30px;padding:36px 66px 36px 78px;box-shadow:0 24px 72px rgba(0,0,0,.3);overflow:hidden;text-align:left"><div style="position:absolute;left:0;top:0;bottom:0;width:24px;background:${esc(k.color)}"></div><div class="n" style="font:700 84px ${ff(k, F_AV)};color:#111">${esc(k.a)}</div>${k.b ? `<div class="n" style="font:500 45px ${F_AV};color:#666;margin-top:6px">${esc(k.b)}</div>` : ''}</div>`,
    tick: (el, k, q, len) => {
      const s = k.speed || 1, out = Math.max(1.4, len - 0.6), cd = el.querySelector('.cd');
      let p = clamp(spring(q - 0.3, 0.45 / s, 1.1), 0, 1.3); if (q > out) p = 1 - Ei(2.2)((q - out) / (0.4 / s));
      cd.style.transform = `translateX(${-1320 * (1 - p)}px)`;
      el.querySelectorAll('.n').forEach((e, i) => { const r = clamp(spring(q - 0.5 - i * 0.1, 0.35 / s, 1.2), 0, 1.2); e.style.transform = `translateY(${42 * (1 - r)}px)`; e.style.opacity = q > out ? 1 : clamp(r * 2, 0, 1); });
    }});
  // ours: the name with a hand-drawn marker swipe under it, the second line in handwriting
  lt('ltmarker', 'Marker swipe', {pos: {x: 0.3, y: 0.8}, set: {color: '#FFD23F'}, fields: ltFields([F.color('color', 'Marker color')]),
    html: k => `<div style="position:relative;width:1000px;height:260px;text-align:left"><svg viewBox="0 0 1050 260" style="position:absolute;left:0;top:0;width:1050px;height:260px" overflow="visible"><path class="mk" pathLength="1" d="M12 150 Q420 168 905 120" fill="none" stroke="${esc(k.color)}" stroke-width="48" stroke-linecap="round" opacity=".9"/></svg>
      <div style="position:absolute;left:30px;top:6px;font:800 102px ${ff(k, F_AV)};color:#fff;text-shadow:0 4px 16px rgba(0,0,0,.45)">${[...String(k.a)].map(c => `<span class="lt-l" style="display:inline-block;white-space:pre">${esc(c)}</span>`).join('')}</div>
      <div class="hw" style="position:absolute;left:42px;top:180px;font:700 66px 'Bradley Hand','Marker Felt',cursive;color:#fff;text-shadow:0 6px 18px rgba(0,0,0,.6);transform:rotate(-1.5deg)">${esc(k.b)}</div></div>`,
    tick: (el, k, q, len) => {
      const s = k.speed || 1, out = Math.max(1.6, len - 0.6), mk = el.querySelector('.mk');
      const d = Eio(2)((q - 0.55) / (0.5 / s)) * (q > out ? 1 - clamp((q - out) / 0.3, 0, 1) : 1);
      mk.style.strokeDasharray = '1 1'; mk.style.strokeDashoffset = String(1 - d);
      el.querySelectorAll('.lt-l').forEach((l, i) => { const r = clamp(spring(q - 0.3 - i * 0.025 / s, 0.35 / s, 1.3), 0, 1.2); l.style.transform = `translateY(${54 * (1 - r)}px)`; l.style.opacity = q > out ? 1 - clamp((q - out) / 0.3, 0, 1) : clamp(r * 2, 0, 1); });
      el.querySelector('.hw').style.opacity = q > out ? 1 - clamp((q - out) / 0.3, 0, 1) : clamp((q - 0.9) / 0.3, 0, 1);
    }});
  // rebuilt: the name slides up, a colored line draws under it, the second line fades up below
  lt('ltaccent', 'Accent underline', {pos: {x: 0.27, y: 0.8, size: 1.3}, set: {color: '#46e5b7'}, fields: ltFields([F.color('color', 'Accent color')]),
    html: k => `<div class="lt4" style="display:flex;flex-direction:column;align-items:flex-start;gap:14px"><div class="n" style="font:700 76px/0.96 ${ff(k, F_OSWALD)};color:#fff;letter-spacing:.005em;text-transform:uppercase;text-shadow:0 3px 21px rgba(0,0,0,.45)">${esc(k.a)}</div><div class="r" style="height:6px;width:100%;background:${esc(k.color)};border-radius:3px;transform-origin:0 50%"></div><div class="ro" style="font:400 28px/1.2 ${F_MONO};color:#e7eaf0;letter-spacing:.04em;text-shadow:0 3px 15px rgba(0,0,0,.45)">${esc(k.b)}</div></div>`,
    tick: (el, k, q, len) => {
      const {ti, to} = ltClock(q, len, k), n = tw(ti, 0.1, 0.55, Eo(3)), nO = tw(to, 4.35, 0.32, Ei(2)), $ = c => el.querySelector(c);
      $('.n').style.transform = `translateY(${28 * (1 - n) - 16 * nO}px)`; $('.n').style.opacity = n * (1 - nO);
      $('.r').style.transform = `scaleX(${tw(ti, 0.3, 0.5, Eo(4)) * (1 - tw(to, 4.3, 0.3, Ei(2)))})`;
      const r = tw(ti, 0.46, 0.5, Eo(3)); $('.ro').style.transform = `translateY(${16 * (1 - r)}px)`; $('.ro').style.opacity = r * (1 - tw(to, 4.25, 0.3, Ei(2)));
    }});
  // rebuilt: a card wipes open from the left, a colored tab grows down, the name and second line rise in
  lt('ltclean', 'Clean bar', {pos: {x: 0.27, y: 0.8, size: 1.3}, set: {color: '#ff5a36', card: 'light'}, fields: ltFields([F.color('color', 'Tab color'), F.select('card', 'Card', [['light', 'White'], ['dark', 'Dark']])]),
    html: k => { const dk = k.card === 'dark'; return `<div class="c" style="display:flex;align-items:stretch;border-radius:16px;overflow:hidden;box-shadow:0 14px 44px rgba(15,17,21,.18);text-align:left"><div class="tab" style="width:12px;background:${esc(k.color)};flex-shrink:0;transform-origin:50% 0"></div><div style="background:${dk ? '#15171c' : '#fff'};padding:22px 40px 24px 30px;display:flex;flex-direction:column;gap:7px"><div class="n" style="font:700 52px/1.06 ${ff(k, F_MONT)};color:${dk ? '#fff' : '#0f1115'};letter-spacing:-.015em">${esc(k.a)}</div><div class="ro" style="font:400 27px/1.2 ${F_MONT};color:${dk ? '#aab0bd' : '#5a6170'};letter-spacing:.01em">${esc(k.b)}</div></div></div>`; },
    tick: (el, k, q, len) => {
      const {ti, to} = ltClock(q, len, k), $ = c => el.querySelector(c), c = $('.c');
      c.style.clipPath = `inset(0 ${(100 * (1 - tw(ti, 0.1, 0.55, Eo(3)))).toFixed(2)}% 0 0)`;
      $('.tab').style.transform = `scaleY(${tw(ti, 0.28, 0.45, Eo(2))})`;
      [['.n', 0.34], ['.ro', 0.44]].forEach(([s2, a]) => { const r = tw(ti, a, 0.5, Eo(3)), e = $(s2); e.style.transform = `translateY(${22 * (1 - r)}px)`; e.style.opacity = r; });
      const o = tw(to, 4.3, 0.35, Ei(2)); c.style.transform = `translateY(${18 * o}px)`; c.style.opacity = 1 - o;
    }});
  // rebuilt: a small colored tag drops in with a bounce, the name pops up, and a line draws under it
  lt('ltkicker', 'Tag and name', {pos: {x: 0.27, y: 0.8, size: 1.3}, set: {a: 'Grandma Jo', b: 'Christmas 2026', color: '#46e5b7'}, fields: [F.text('b', 'Small tag'), F.text('a', 'Name'), F.color('color', 'Tag color'), F.range('speed', 'Speed', 0.5, 2, 0.05, 'pct', ['slow', 'quick']), F.font(), F.size()],
    html: k => `<div style="display:flex;flex-direction:column;align-items:flex-start;gap:14px"><div style="overflow:hidden"><span class="kk" style="display:inline-block;font:700 22px ${F_MONO};color:#141518;background:${esc(k.color)};padding:6px 14px;letter-spacing:.1em;text-transform:uppercase">${esc(k.b)}</span></div><div class="n" style="font:900 70px/.98 ${ff(k, F_ARCH)};color:#fff;letter-spacing:-.015em;text-transform:uppercase;text-shadow:0 3px 21px rgba(0,0,0,.5)">${esc(k.a)}</div><div class="bl" style="height:5px;width:100%;background:${esc(k.color)};border-radius:3px;transform-origin:0 50%"></div></div>`,
    tick: (el, k, q, len) => {
      const {ti, to} = ltClock(q, len, k), $ = c => el.querySelector(c);
      $('.kk').style.transform = `translateY(${-40 * (1 - tw(ti, 0.1, 0.42, Eback(2))) - 40 * tw(to, 4.32, 0.3, Ei(2))}px)`;
      const n = tw(ti, 0.32, 0.45, Eback(1.5)), nO = tw(to, 4.3, 0.32, Ei(2));
      $('.n').style.transform = `translateY(${34 * (1 - n) - 16 * nO}px)`; $('.n').style.opacity = tw(ti, 0.32, 0.45, Eo(2)) * (1 - nO);
      $('.bl').style.transform = `scaleX(${tw(ti, 0.5, 0.5, Eo(4)) * (1 - tw(to, 4.25, 0.3, Ei(2)))})`;
    }});
  // rebuilt: a thin colored bar sweeps across and uncovers the name; the second line fades up
  lt('ltmask', 'Mask reveal', {pos: {x: 0.27, y: 0.8, size: 1.3}, set: {color: '#ffd23f'}, fields: ltFields([F.color('color', 'Bar color')]),
    html: k => `<div style="display:flex;flex-direction:column;align-items:flex-start;gap:14px"><div class="nw" style="position:relative;overflow:hidden;padding:2px 0"><div class="n" style="font:900 72px/.98 ${ff(k, F_MONT)};color:#fff;letter-spacing:-.02em;text-shadow:0 3px 21px rgba(0,0,0,.45)">${esc(k.a)}</div><div class="sw" style="position:absolute;top:0;bottom:0;left:0;width:8px;background:${esc(k.color)};opacity:0"></div></div><div class="ro" style="font:500 28px/1.2 ${F_MONT};color:#e7eaf0;letter-spacing:.02em;text-shadow:0 3px 15px rgba(0,0,0,.45)">${esc(k.b)}</div></div>`,
    tick: (el, k, q, len) => {
      const {ti, to} = ltClock(q, len, k), $ = c => el.querySelector(c), Wd = $('.nw').offsetWidth;
      $('.sw').style.opacity = tw(ti, 0.1, 0.12) * (1 - tw(ti, 0.6, 0.15)); $('.sw').style.transform = `translateX(${Wd * tw(ti, 0.12, 0.55, Eio(2))}px)`;
      const rv = tw(ti, 0.16, 0.5, Eio(2)), out = tw(to, 4.3, 0.4, Ei(2));
      $('.n').style.clipPath = `inset(0 ${(100 * (1 - rv)).toFixed(2)}% 0 ${(100 * out).toFixed(2)}%)`;
      const r = tw(ti, 0.55, 0.5, Eo(3)); $('.ro').style.transform = `translateY(${14 * (1 - r)}px)`; $('.ro').style.opacity = r * (1 - tw(to, 4.25, 0.3, Ei(2)));
    }});
  // rebuilt: a rounded pill springs up from its corner, a colored dot pops, and the words slide in
  lt('ltpill', 'Soft pill', {pos: {x: 0.27, y: 0.8, size: 1.3}, set: {color: '#ff5a36', card: 'light'}, fields: ltFields([F.color('color', 'Dot color'), F.select('card', 'Pill', [['light', 'White'], ['dark', 'Dark']])]),
    html: k => { const dk = k.card === 'dark'; return `<div class="p" style="display:flex;align-items:center;gap:22px;background:${dk ? '#15171c' : '#fff'};border-radius:999px;padding:20px 40px 20px 26px;box-shadow:0 16px 46px rgba(15,17,21,.2);transform-origin:0 100%;text-align:left"><div class="dot" style="width:18px;height:18px;border-radius:50%;background:${esc(k.color)};flex-shrink:0"></div><div style="display:flex;flex-direction:column;gap:4px"><div class="n" style="font:700 46px/1.04 ${ff(k, F_MONT)};color:${dk ? '#fff' : '#0f1115'};letter-spacing:-.015em">${esc(k.a)}</div><div class="ro" style="font:400 25px/1.2 ${F_MONT};color:${dk ? '#aab0bd' : '#5a6170'};letter-spacing:.01em">${esc(k.b)}</div></div></div>`; },
    tick: (el, k, q, len) => {
      const {ti, to} = ltClock(q, len, k), $ = c => el.querySelector(c), kk = tw(ti, 0.1, 0.55, Eback(1.7)), o = tw(to, 4.3, 0.35, Ei(2));
      $('.p').style.transform = `translateY(${18 * (1 - kk) + 14 * o}px) scale(${lerp(0.88, 1, kk) * lerp(1, 0.94, o)})`; $('.p').style.opacity = tw(ti, 0.1, 0.3) * (1 - o);
      $('.dot').style.transform = `scale(${Math.max(0, tw(ti, 0.4, 0.4, Eback(3)))})`;
      [['.n', 0.42], ['.ro', 0.5]].forEach(([s2, a]) => { const r = tw(ti, a, 0.45, Eo(3)), e = $(s2); e.style.opacity = r; e.style.transform = `translateX(${-10 * (1 - r)}px)`; });
    }});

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
  // Darken one side so words beside a person pop. It fades in with the same soft curve as a slide, and it's
  // darkest at the very edge, so if the person slid past the end of their video, that edge goes black.
  K('shade', {group: 'shapes', sub: 'Panels', label: 'Darken one side', row: 'over', len: 4, full: true, pos: {x: 0.5, y: 0.5},
    set: {side: 'right', dark: 0.6, from: 0.42, fin: 1.8},
    fields: [F.select('side', 'Side', [['right', 'Right'], ['left', 'Left']]), F.range('dark', 'How dark', 0.2, 0.95, 0.05, 'pct'),
      F.range('from', 'Starts at', 0.1, 0.8, 0.02, 'pct', ['edge of frame', 'middle']), F.range('fin', 'Fades in over', 0, 3, 0.1, 'sec', ['at once', 'slowly'])],
    html: () => '<div class="shade"></div>',
    tick: (el, k, q) => {
      const d = +k.dark || 0.6, f = (+k.from || 0.42) * 100, dir = k.side === 'left' ? 'to left' : 'to right';
      const sh = el.querySelector('.shade');
      sh.style.background = `linear-gradient(${dir},rgba(0,0,0,0) ${f}%,rgba(0,0,0,${(d * 0.55).toFixed(3)}) ${(f + (100 - f) * 0.45).toFixed(1)}%,` +
        `rgba(0,0,0,${d}) ${(f + (100 - f) * 0.8).toFixed(1)}%,rgba(0,0,0,1) 93%,rgba(0,0,0,1) 100%)`;
      sh.style.opacity = +k.fin > 0 ? easeSoft(q / k.fin) : 1;
    }, moves: [OUT('fade', 0.5)]});
  // sliding wall: a solid color panel that slides in from one side (2026-12-20). Used with a face slide-over:
  // the wall travels twice as far as the face in the same time, on the same S curve, so it covers the empty side.
  K('wall', {group: 'shapes', sub: 'Panels', label: 'Sliding wall', row: 'over', len: 4, full: true, pos: {x: 0.5, y: 0.5},
    set: {side: 'right', color: '#ffd000', w: 0.4, fin: 1.8},
    fields: [F.select('side', 'Side', [['right', 'Right'], ['left', 'Left']]), F.color('color', 'Color'),
      F.range('w', 'How wide', 0.1, 0.9, 0.02, 'pct', ['thin', 'most of the frame']), F.range('fin', 'Slides in over', 0, 3, 0.1, 'sec', ['at once', 'slowly'])],
    html: () => '<div class="wall"></div>',
    tick: (el, k, q) => {
      const w = el.querySelector('.wall'), left = k.side === 'left', p = +k.fin > 0 ? clamp(q / k.fin, 0, 1) : 1;
      const e = p * p * p * (p * (6 * p - 15) + 10);  // the same S curve as a smooth move
      w.style.background = k.color || '#ffd000'; w.style.width = ((+k.w || 0.4) * 100) + '%';
      w.style.left = left ? '0' : 'auto'; w.style.right = left ? 'auto' : '0';
      w.style.boxShadow = `${left ? 8 : -8}px 0 28px rgba(0,0,0,.22)`;
      w.style.transform = `translateX(${(1 - e) * (left ? -102 : 102)}%)`;
    }, moves: []});  // no fade out: it ends on the cut and the next screen simply replaces it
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

  /* ---------------- Looks over the whole picture ----------------
     Each one draws on a canvas from the time alone (no randomness that changes between runs), so the preview and the
     finished video draw the same thing. Normal blending only: the finished video lays them over the clips afterwards. */
  const rng = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rgba = (hex, a) => { const h = String(hex || '#ffffff').replace('#', ''), n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16) || 0; return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`; };
  const lookCanvas = (el, scale = 1) => {  // the look's canvas, sized to the frame (scale < 1 draws smaller and stretches it)
    const fe = el.parentNode, W = parseFloat(fe.style.width), H = parseFloat(fe.style.height), c = el.querySelector('canvas');
    const cw = Math.max(1, Math.round(W * scale)), ch = Math.max(1, Math.round(H * scale));
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, cw, ch); x.setTransform(scale, 0, 0, scale, 0, 0);
    return {x, W, H, c, u: Math.max(W, H) / 1920};
  };
  const look = (id, label, o) => K(id, {group: 'overall', sub: 'Looks', label, row: 'over', len: 6, full: true, pos: {x: 0.5, y: 0.5},
    html: () => '<canvas style="position:absolute;left:0;top:0;width:100%;height:100%"></canvas>', moves: [IN('fade', 0.8), OUT('fade', 0.8)], ...o});
  // Snow with depth: far flakes are small, slow and soft; near ones big, quick and out of focus.
  look('snow', 'Snow', {set: {amt: 0.5, big: 0.5, speed: 0.5, wind: 0.15, depth: true},
    fields: [F.range('amt', 'How much', 0.1, 1, 0.05, 'pct', ['a little', 'a lot']), F.range('big', 'Flake size', 0.1, 1, 0.05, 'pct', ['small', 'big']),
      F.range('speed', 'Speed', 0.1, 1, 0.05, 'pct', ['slow', 'fast']), F.range('wind', 'Wind', -1, 1, 0.05, 'pct', ['left', 'right']), F.toggle('depth', 'Depth (near flakes big and soft)')],
    tick: (el, k, q) => {
      const {x, W, H, u} = lookCanvas(el), n = Math.round(40 + k.amt * 260);
      for (let i = 0; i < n; i++) {
        const r = rng(i * 7919 + 17), x0 = r(), y0 = r(), z = k.depth ? r() : 0.35 + r() * 0.3, ph = r() * 6.283, f = 0.4 + r() * 0.8;
        const rad = (1.6 + z * z * z * 20) * (0.35 + k.big * 1.3) * u * 1.6, fall = H * (0.04 + 0.22 * k.speed) * (0.35 + z);
        const span = H + rad * 4, y = ((y0 * span + q * fall) % span) - rad * 2;
        let xx = x0 * W + q * k.wind * W * 0.07 * (0.4 + z) + Math.sin(q * f + ph) * 18 * u * (0.5 + z);
        xx = ((xx % (W + rad * 4)) + W + rad * 4) % (W + rad * 4) - rad * 2;
        const hard = k.depth ? Math.max(0.05, 0.55 - Math.abs(z - 0.5) * 1.1) : 0.45, a = k.depth ? 0.45 + 0.5 * (1 - Math.abs(z - 0.55)) : 0.85;
        const g = x.createRadialGradient(xx, y, 0, xx, y, rad);
        g.addColorStop(0, `rgba(255,255,255,${a.toFixed(3)})`); g.addColorStop(hard, `rgba(255,255,255,${(a * 0.85).toFixed(3)})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.beginPath(); x.arc(xx, y, rad, 0, 6.283); x.fill();
      }
    }});
  // Film grain: fresh specks 24 times a second, and an old-film flicker if wanted.
  look('grain', 'Film grain', {set: {amt: 0.4, big: 0.3, flick: false},
    fields: [F.range('amt', 'How strong', 0.05, 1, 0.05, 'pct', ['light', 'heavy']), F.range('big', 'Grain size', 0, 1, 0.05, 'pct', ['fine', 'coarse']), F.toggle('flick', 'Old film flicker')],
    tick: (el, k, q) => {
      const {x, W, H} = lookCanvas(el, 1 / (1.4 + k.big * 3)), fr = Math.floor(q * 24), r = rng(fr * 977 + 13), a = 40 + k.amt * 150;
      if (!el._tiles || el._tiles.a !== a) {  // 4 tiles of noise made once; each frame shows one, shifted to a new spot
        el._tiles = Array.from({length: 4}, (_, t) => {
          const c2 = document.createElement('canvas'); c2.width = c2.height = 256;
          const g2 = c2.getContext('2d'), img = g2.createImageData(256, 256), d = img.data, rr = rng(t * 131 + 7);
          for (let i = 0; i < d.length; i += 4) { const v = rr(), g = v < 0.5 ? 0 : 255, e = Math.abs(v - 0.5) * 2; d[i] = d[i + 1] = d[i + 2] = g; d[i + 3] = e * e * a; }
          g2.putImageData(img, 0, 0); return c2;
        });
        el._tiles.a = a;
      }
      const pat = x.createPattern(el._tiles[fr % 4], 'repeat'), ox = Math.floor(r() * 256), oy = Math.floor(r() * 256);
      x.save(); x.translate(-ox, -oy); x.fillStyle = pat; x.fillRect(0, 0, W + 256, H + 256); x.restore();
      if (k.flick) { x.fillStyle = `rgba(255,236,200,${(r() * 0.09 * k.amt).toFixed(3)})`; x.fillRect(0, 0, W, H); }
    }});
  // Light leak: big soft glows of warm color drifting slowly in from the edges.
  const LEAK = {warm: ['#ff7a1a', '#ff2d55', '#ffc23f'], gold: ['#ffcf5a', '#ff9f1c', '#fff1b8'], pink: ['#ff5fa2', '#b35cff', '#ffb3c7'], blue: ['#4ac8ff', '#7a5cff', '#b8f0ff']};
  look('leak', 'Light leak', {set: {amt: 0.6, tint: 'warm', speed: 0.5},
    fields: [F.range('amt', 'How strong', 0.1, 1, 0.05, 'pct', ['soft', 'strong']), F.select('tint', 'Colors', [['warm', 'Warm orange'], ['gold', 'Gold'], ['pink', 'Pink and purple'], ['blue', 'Cool blue']]),
      F.range('speed', 'Speed', 0.1, 1, 0.05, 'pct', ['slow', 'quick'])],
    tick: (el, k, q) => {
      const {x, W, H} = lookCanvas(el, 0.25), cols = LEAK[k.tint] || LEAK.warm;
      x.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        const r = rng(i * 31 + 5), sp = (0.15 + k.speed * 0.6) * (0.7 + r() * 0.6), p1 = r() * 6.283, p2 = r() * 6.283, p3 = r() * 6.283;
        const cx = W * (i % 2 ? 0.02 : 0.98) + W * 0.22 * Math.sin(q * sp + p1), cy = H * (0.15 + 0.7 * r()) + H * 0.25 * Math.sin(q * sp * 0.7 + p2);
        const rad = Math.max(W, H) * (0.3 + 0.2 * r()) * (1 + 0.15 * Math.sin(q * sp * 1.3)), a = k.amt * (0.8 + 0.2 * Math.sin(q * sp * 1.7 + p3));
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad), c = cols[i % cols.length];
        g.addColorStop(0, rgba(c, a)); g.addColorStop(0.5, rgba(c, a * 0.55)); g.addColorStop(1, rgba(c, 0));
        x.fillStyle = g; x.fillRect(0, 0, W, H);
      }
    }});
  // Vignette: the edges of the picture go darker (or any color).
  look('vignette', 'Vignette', {set: {amt: 0.6, size: 0.5, color: '#000000'},
    fields: [F.range('amt', 'How dark', 0.1, 1, 0.05, 'pct', ['light', 'dark']), F.range('size', 'Clear middle', 0, 1, 0.05, 'pct', ['small', 'big']), F.color('color', 'Edge color')],
    html: k => `<div style="position:absolute;left:0;top:0;width:100%;height:100%;background:radial-gradient(ellipse at 50% 50%,${rgba(k.color, 0)} ${Math.round(25 + k.size * 40)}%,${rgba(k.color, k.amt * 0.7)} ${Math.round(62 + k.size * 25)}%,${rgba(k.color, Math.min(1, k.amt * 1.15))} 105%)"></div>`,
    moves: [IN('fade', 0.6), OUT('fade', 0.6)]});
  // Confetti: pours down from the top, or bursts up from the bottom corners.
  const CONF = {party: ['#ff5a5a', '#FFD23F', '#4a8cff', '#22d36b', '#ff7ad9', '#ff9f1c'], gold: ['#FFD23F', '#ffcf5a', '#fff1b8', '#e8b33a', '#ffffff'], pastel: ['#ffb3c7', '#b8f0ff', '#fff1b8', '#c9f7c5', '#e0c3ff'], white: ['#ffffff', '#f2f2f2', '#dfe8ff']};
  look('confetti', 'Confetti', {set: {amt: 0.5, mode: 'rain', tint: 'party', big: 0.5},
    fields: [F.select('mode', 'How it comes', [['rain', 'Pours down'], ['burst', 'Bursts up']]), F.range('amt', 'How much', 0.1, 1, 0.05, 'pct', ['a little', 'a lot']),
      F.select('tint', 'Colors', [['party', 'Party'], ['gold', 'Gold'], ['pastel', 'Pastel'], ['white', 'White']]), F.range('big', 'Piece size', 0.1, 1, 0.05, 'pct', ['small', 'big'])],
    tick: (el, k, q) => {
      const {x, W, H, u} = lookCanvas(el), cols = CONF[k.tint] || CONF.party, n = Math.round(40 + k.amt * 220), s = (0.5 + k.big) * u;
      for (let i = 0; i < n; i++) {
        const r = rng(i * 4243 + 99), c = cols[Math.floor(r() * cols.length)], w = (15 + r() * 10) * s, h = (8 + r() * 6) * s, spin = (r() - 0.5) * 8, flip = 3 + r() * 9, ph = r() * 6.283;
        let px, py;
        if (k.mode === 'burst') {
          const left = i % 2 === 0, t = q - r() * 0.25; if (t < 0) continue;
          const ang = (left ? -1 : 1) * (0.15 + r() * 0.45), sp = H * (1.3 + r() * 1.1), kk = 1.4, vt = H * (0.12 + r() * 0.1);
          const vx = Math.sin(ang) * sp * -1, vy = -Math.cos(ang) * sp, e = (1 - Math.exp(-kk * t)) / kk;
          px = (left ? 0.04 : 0.96) * W + vx * e + Math.sin(t * 2 + ph) * 25 * u; py = H + 20 * u + vy * e + vt * (t - e);
        } else {
          const fall = H * (0.28 + r() * 0.2), y = q * fall - r() * H * 1.1 - 30 * u, span = H + 60 * u; if (y < -30 * u) continue;
          py = ((y + 30 * u) % span) - 30 * u; px = r() * W + Math.sin(q * (0.8 + r()) + ph) * 40 * u;
        }
        if (py > H + 40 * u || px < -40 * u || px > W + 40 * u) continue;
        x.save(); x.translate(px, py); x.rotate(ph + spin * q); x.scale(1, Math.cos(q * flip + ph)); x.fillStyle = c; x.fillRect(-w / 2, -h / 2, w, h); x.restore();
      }
    }, moves: [OUT('fade', 0.6)]});

  /* ---------------- Maps (2.0 Stage 6): Map route, Flight map, Pin drop on real outlines ----------------
     Outlines ship with the app (editor/maps/outlines.js: Natural Earth countries, US states). The places are spots in the
     piece's settings (fromLL / toLL, [longitude, latitude]): Claude saves them, or the editor finds them (edits/places.py),
     so the finished video never looks anything up. "Follow the roads" keeps the road's points in set.road the same way. */
  const D2R = Math.PI / 180;
  const merc = ([lon, lat]) => [lon, Math.log(Math.tan(Math.PI / 4 + clamp(lat, -84, 84) * D2R / 2)) / D2R];
  let GEO = null, geoLoad = null;
  function topoRings(topo, obj) {
    const t = topo.transform, arcs = topo.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return t ? [x * t.scale[0] + t.translate[0], y * t.scale[1] + t.translate[1]] : [dx, dy]; }); });
    const arc = i => i >= 0 ? arcs[i] : arcs[~i].slice().reverse();
    const ring = idx => { const out = []; idx.forEach((i, k) => { const a = arc(i); out.push(...(k ? a.slice(1) : a)); }); return out; };
    return topo.objects[obj].geometries.map(g => {
      const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [], rings = [];
      polys.forEach(pp => pp.forEach(r => rings.push(ring(r))));
      return {id: g.id, rings: rings.map(r => { const m = r.map(merc); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; m.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }); return {m, b: [x0, y0, x1, y1]}; })};
    });
  }
  // Load the outlines once (a script tag works in the editor and in the finished video's hidden page). Resolves when ready.
  root.mapsReady = () => geoLoad || (geoLoad = new Promise(res => {
    if (root.MAP_OUTLINES || typeof document === 'undefined') return res();
    const sc = document.createElement('script'); sc.src = (root.MAP_BASE || 'maps/') + 'outlines.js'; sc.onload = sc.onerror = () => res(); document.head.appendChild(sc);
  }).then(() => { const O = root.MAP_OUTLINES; if (O) GEO = {countries: topoRings(O.world, 'countries').filter(f => f.id !== '840'), nation: topoRings(O.us, 'nation'), states: topoRings(O.us, 'states')}; }));
  const MAP_KNOWN = {atlanta: [-84.388, 33.749], 'gulf shores': [-87.701, 30.246], 'new york': [-74.006, 40.714]};
  root.isMap = what => /^map(route|flight|pin)$/.test(what || '');
  const MAPSTY = {
    route: {sea: '#b9d3e6', land: '#f1ead8', other: '#e6dfcb', edge: '#cdbf9c', line: '#e33333', dot: '#111111', txt: '#222222', halo: '#ffffff'},
    flight: {sea: '#10202f', land: '#24384d', other: '#1d3043', edge: '#3c5873', line: '#FFD23F', dot: '#ffffff', txt: '#ffffff', halo: '#0b1622'},
  };
  function arcLL(a, b, lift) {
    const out = [], [x0, y0] = a, [x1, y1] = b, dx = x1 - x0, dy = y1 - y0, cx = (x0 + x1) / 2 - dy * lift * 2, cy = (y0 + y1) / 2 + dx * lift * 2;
    for (let i = 0; i <= 60; i++) { const t = i / 60, u = 1 - t; out.push([u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]); }
    return out;
  }
  const llOk = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
  let mapN = 0;
  function mapSVG(k, kind, W, H) {
    const pin = kind === 'mappin', flight = kind === 'mapflight' || (!pin && !!k.plane), sty = MAPSTY[flight ? 'flight' : 'route'];
    const note = t => ({svg: `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" style="display:block;background:${sty.sea}"><text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-size="${(Math.min(W, H * 1.6) / 22).toFixed(1)}" font-family="Inter,system-ui,sans-serif" fill="${sty.txt}">${esc(t)}</text></svg>`, wait: true});
    if (!GEO) return note('Loading the map…');
    const A = llOk(k.fromLL) ? k.fromLL : MAP_KNOWN[String(k.from || '').toLowerCase().trim()], B = llOk(k.toLL) ? k.toLL : MAP_KNOWN[String(k.to || '').toLowerCase().trim()];
    if ((!pin && !llOk(A)) || !llOk(B)) return note(`Finding ${(!pin && !llOk(A)) ? k.from || 'the start' : k.to || 'the place'}…`);
    const line = pin ? [B] : (!flight && k.roads && Array.isArray(k.road) && k.road.length > 1) ? k.road : arcLL(A, B, flight ? 0.22 : 0.08);
    const pts = line.map(merc);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    pts.forEach(([x, y]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    let sx = Math.max(x1 - x0, pin ? 3 : 0.6), sy = Math.max(y1 - y0, pin ? 2 : 0.4);
    const pad = 0.45 / (k.zoom || 1);
    sx *= 1 + pad * 2; sy *= 1 + pad * 2;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    if (sx / sy > W / H) sy = sx * H / W; else sx = sy * W / H;
    const bx0 = cx - sx / 2, by1 = cy + sy / 2, sc = W / sx;
    const P = ([x, y]) => [(x - bx0) * sc, (by1 - y) * sc];
    const vis = b => b[2] >= bx0 && b[0] <= bx0 + sx && b[3] >= by1 - sy && b[1] <= by1;
    const pathOf = feats => feats.map(f => f.rings.filter(r => vis(r.b)).map(r => 'M' + r.m.map(q => { const [a, b] = P(q); return a.toFixed(1) + ',' + b.toFixed(1); }).join('L') + 'Z').join('')).join('');
    const U = Math.min(W, H * 1.6), sw = Math.max(0.6, U / 900), r = U / 80, proj = pts.map(P);
    const d = 'M' + proj.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join('L');
    const lbl = (q, t, anchor, dy = -U / 38) => t ? `<text x="${q[0].toFixed(1)}" y="${(q[1] + dy).toFixed(1)}" text-anchor="${anchor}" font-size="${(U / 26).toFixed(1)}" font-weight="800" font-family="Inter,system-ui,sans-serif" fill="${sty.txt}" stroke="${sty.halo}" stroke-width="${(U / 130).toFixed(1)}" paint-order="stroke">${esc(t)}</text>` : '';
    const a0 = proj[0], a1 = proj[proj.length - 1], anc = q => q[0] < W * 0.2 ? 'start' : q[0] > W * 0.8 ? 'end' : 'middle', id = 'mk' + (++mapN);
    const col = k.color || sty.line;
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" style="display:block;background:${sty.sea}">
      <path d="${pathOf(GEO.countries)}" fill="${sty.other}" stroke="${sty.edge}" stroke-width="${sw}"/>
      <path d="${pathOf(GEO.nation)}" fill="${sty.land}" stroke="${sty.edge}" stroke-width="${sw}"/>
      <path d="${pathOf(GEO.states)}" fill="none" stroke="${sty.edge}" stroke-width="${sw * 0.8}" stroke-dasharray="${sw * 3} ${sw * 2}"/>`;
    if (pin) svg += `<g transform="translate(${a0[0].toFixed(1)},${a0[1].toFixed(1)})"><g class="mpin"><path d="M0 0 C${-r * 3} ${-r * 4} ${-r * 3} ${-r * 8} 0 ${-r * 8} C${r * 3} ${-r * 8} ${r * 3} ${-r * 4} 0 0Z" fill="${col}" stroke="#fff" stroke-width="${sw * 1.5}"/><circle cy="${-r * 5.6}" r="${r * 1.1}" fill="#fff"/></g></g>${lbl(a0, k.to, 'middle', U / 14)}`;
    else svg += `<mask id="${id}"><path class="mrev" d="${d}" fill="none" stroke="#fff" stroke-width="${sw * 14}" stroke-linecap="round" pathLength="1000" stroke-dasharray="1000"/></mask>
      <path d="${d}" fill="none" stroke="${col}" stroke-width="${sw * 3.2}" stroke-linecap="round" stroke-linejoin="round" ${k.line === 'solid' ? '' : `stroke-dasharray="${sw * 7} ${sw * 5}"`} mask="url(#${id})"/>
      <circle cx="${a0[0].toFixed(1)}" cy="${a0[1].toFixed(1)}" r="${r}" fill="${sty.dot}" stroke="${sty.halo}" stroke-width="${sw}"/>
      <circle class="mend" cx="${a1[0].toFixed(1)}" cy="${a1[1].toFixed(1)}" r="${r * 1.2}" fill="${col}" stroke="${sty.halo}" stroke-width="${sw}"/>
      ${lbl(a0, k.from, anc(a0))}${lbl(a1, k.to, anc(a1))}
      ${flight ? `<g class="mplane"><text font-size="${(U / 16).toFixed(1)}" text-anchor="middle" dominant-baseline="central" fill="#fff" stroke="${sty.halo}" stroke-width="${sw}" paint-order="stroke">✈</text></g>` : ''}`;
    return {svg: svg + '</svg>', pts: proj, H};
  }
  const mapFields = pin => [...(pin ? [] : [F.text('from', 'From')]), F.text('to', pin ? 'Place' : 'To'),
    ...(pin ? [] : [F.select('line', 'Line', [['dashes', 'Dashes'], ['solid', 'Solid']])]), F.color('color', pin ? 'Pin color' : 'Line color'),
    F.toggle('full', 'Fill the screen'), F.range('zoom', 'Zoom', 0.5, 3, 0.05, 'pct', ['out', 'in']), F.range('speed', 'Draw time', 0.5, 4, 0.1, 'sec'), F.size()];
  const mapKind = (id, label, o) => K(id, {group: 'maps', sub: 'Maps', label, row: 'over', len: 5, pos: {x: 0.7, y: 0.36},
    fullIf: k => !!k.full, html: () => '<div class="mapbox"></div>', moves: [IN('pop', 0.5), OUT('fade', 0.4)], ...o,
    tick: (el, k, q) => {
      const fe = el.parentNode, DW = parseFloat(fe.style.width), DH = parseFloat(fe.style.height);
      const W = Math.round(k.full ? DW : Math.min(DH * 0.58, DW * 0.86)), H = Math.round(k.full ? DH : W * 36 / 58);
      const box = el.firstChild, key = JSON.stringify([k, W, H, !!GEO]);
      if (el._mk !== key) {
        if (!GEO) root.mapsReady();
        const m = mapSVG(k, id, W, H); el._m = m; el._mk = m.wait ? null : key;
        Object.assign(box.style, {width: W + 'px', height: H + 'px', borderRadius: k.full ? '0' : Math.round(H * 0.055) + 'px', boxShadow: k.full ? 'none' : `0 ${H * 0.045}px ${H * 0.11}px rgba(0,0,0,.6)`});
        box.innerHTML = m.svg;
      }
      const m = el._m; if (!m || m.wait) return;
      const p = easeInOut((q - 0.3) / (k.speed || 1.5));
      const rev = box.querySelector('.mrev'); if (rev) rev.style.strokeDashoffset = String(1000 * (1 - p));
      const end = box.querySelector('.mend'); if (end) end.style.opacity = p >= 0.99 ? 1 : 0.25;
      const pl = box.querySelector('.mplane');
      if (pl) {
        const pts = m.pts, f0 = p * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f0)), a = pts[i], b = pts[i + 1], f = f0 - i;
        pl.setAttribute('transform', `translate(${(a[0] + (b[0] - a[0]) * f).toFixed(1)},${(a[1] + (b[1] - a[1]) * f).toFixed(1)}) rotate(${(Math.atan2(b[1] - a[1], b[0] - a[0]) / D2R).toFixed(0)})`);
        pl.style.opacity = p > 0.01 && p < 0.995 ? 1 : 0;
      }
      const pin = box.querySelector('.mpin');
      if (pin) { const qq = clamp(((q - 0.3) / (k.speed || 1.5)) * 1.6, 0, 1); pin.style.transform = `translateY(${((1 - qq * qq) * -m.H * 0.5).toFixed(1)}px)`; pin.style.opacity = qq > 0 ? 1 : 0; }
    }});
  // the starting places' spots are known, so the shelf's little pictures need no lookups (any other place needs its own spot)
  mapKind('maproute', 'Map route', {set: {from: 'Atlanta', to: 'Gulf Shores', line: 'dashes', color: '#e33333', plane: false, roads: false, full: false, zoom: 1, speed: 1.5},
    fields: [...mapFields(false).slice(0, 2), F.toggle('roads', 'Follow the roads', k => !k.plane), ...mapFields(false).slice(2, 4), F.toggle('plane', 'Fly instead'), ...mapFields(false).slice(4)]});
  mapKind('mapflight', 'Flight map', {set: {from: 'Atlanta', to: 'New York', line: 'dashes', color: '#FFD23F', full: false, zoom: 1, speed: 2}, fields: mapFields(false)});
  mapKind('mappin', 'Pin drop', {set: {to: 'Gulf Shores', color: '#e33333', full: false, zoom: 1, speed: 1}, fields: mapFields(true)});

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
    const full = kd.full || (kd.fullIf && kd.fullIf(k));
    el.innerHTML = `<div class="fe" style="width:${W}px;height:${H}px;--dw:${W}px;--dh:${H}px">${kd.back ? kd.back(k) : ''}<div class="fx-el fx-${kd.id}${full ? ' full' : ''}">${kd.html(k, piece)}</div></div>`;
    const box = el.querySelector('.fx-el'), back = el.querySelector('.bk'), color = k.color;
    if (k.ff) box.style.fontFamily = k.ff;
    if (color && kd.group === 'words') box.style.color = color;
    const base = full ? '' : `translate(-50%,-50%)`;
    const own = `${kd.id === 'bigword' ? `rotate(${(k.tilt || 0) > 180 ? k.tilt - 360 : k.tilt || 0}deg) ` : ''}scale(${pos.size || 1})`;
    if (!full) { box.style.left = (pos.x * W) + 'px'; box.style.top = (pos.y * H) + 'px'; }
    const pose = t => {
      const q = Number.isFinite(t) ? Math.max(0, t) : 0;
      if (kd.tick) kd.tick(box, k, q, len, piece);
      let op = 1, tf = '', clip = '', filt = '';
      moves.forEach(m => { const o = moveFx(m, q, len, u, W); op *= o.op; if (o.tf) tf += ' ' + o.tf; if (o.clip) clip = o.clip; if (o.filt) filt += ' ' + o.filt; });
      box.style.opacity = op; box.style.transform = `${base} ${tf} ${full ? '' : own}`.replace(/\s+/g, ' ').trim();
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
    .fx-el[class*="fx-cap"]{white-space:normal}
    .fx-el[class*="fx-map"] .mapbox{position:relative;overflow:hidden}
    .fx-el.full{inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
    .fx-el .ch,.fx-el .kw{display:inline-block;white-space:pre}
    .fx-bigword{font-weight:900;font-size:216px;letter-spacing:-.01em;-webkit-text-stroke:4px #111;text-shadow:0 11px 0 #111}
    .fx-writetitle{font-size:150px;text-shadow:0 6px 30px rgba(0,0,0,.6)}
    .fx-writetitle .ink{display:inline-block;padding:0 .15em}
    .fx-writetitle small,.fx-endscreen small{display:block;font-size:46px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;margin-top:22px;font-family:Inter,system-ui,sans-serif;opacity:.9}
    @font-face{font-family:"FxHand";src:url("${root.FX_BASE || ''}fonts/covered-by-your-grace.ttf") format("truetype")}
    @font-face{font-family:"FxSora";src:url("${root.FX_BASE || ''}fonts/sora.woff2") format("woff2");font-weight:100 800}
    .fx-el .tape{position:absolute;top:-17px;left:50%;margin-left:-62px;width:124px;height:36px;background:rgba(255,255,255,.72);border-left:2px dashed rgba(17,17,17,.18);border-right:2px dashed rgba(17,17,17,.18);box-shadow:0 1px 0 rgba(17,17,17,.12);transform:rotate(-4deg)}
    .fx-el .pen{font-family:"FxHand","Bradley Hand",cursive;color:var(--pen,#2346b4);font-size:76px;line-height:1.02;white-space:normal;text-align:center}
    .fx-el .pen .ln{display:block}.fx-el .pen .pw,.fx-el .pen .pc{display:inline-block;white-space:pre}
    .fx-el .pul{display:block;width:78%;margin:4px auto 0;overflow:visible}
    .fx-el .pul path{fill:none;stroke:var(--pen,#2346b4);stroke-width:3.2;stroke-linecap:round;stroke-dasharray:1;stroke-dashoffset:1}
    .fx-sheet{display:block !important;text-align:left;white-space:normal}
    .fx-sheet .pg{position:absolute;inset:0}
    .fx-sheet .pap{background-color:#fbf8f0;background-image:radial-gradient(rgba(17,17,17,.15) 1.7px,transparent 2px);background-size:38px 38px}
    .fx-sheet .yel{background:#ffd000}
    .fx-sheet .shut{position:absolute;border-radius:30px;opacity:0}
    .fx-sheet .ghost{pointer-events:none}
    .fx-sheet .rim{position:absolute;border:5px solid #111;border-radius:30px;box-shadow:10px 12px 0 rgba(17,17,17,.14)}
    .fx-sheet .area,.fx-sheet .side{position:absolute;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:30px}
    .fx-sheet .side{align-items:flex-start;justify-content:flex-start;gap:16px}
    .fx-sheet .kick{font:700 25px/1.2 Inter,system-ui,sans-serif;letter-spacing:.2em;text-transform:uppercase;color:#d34400;align-self:flex-start}
    .fx-sheet .head{font:800 78px/1 "FxSora",Inter,sans-serif;letter-spacing:-.04em;color:#111;align-self:flex-start}
    .fx-sheet .side .head{font-size:58px}
    .fx-sheet .solo .head{font-size:120px;align-self:center;text-align:center}.fx-sheet .solo .kick{align-self:center}
    .fx-sheet .side .pen{font-size:64px;text-align:left;transform:rotate(-3deg);margin-top:14px}
    .fx-sheet .area .pen{transform:rotate(-3deg)}
    .fx-sheet .solo .pen{font-size:170px}
    .fx-sheet .card,.fx-piccard .card{position:relative;background:#fff;padding:20px 20px 18px;box-shadow:10px 12px 0 rgba(17,17,17,.16);flex:0 1 auto;min-height:0;display:flex;flex-direction:column}
    .fx-sheet .card{max-width:100%;max-height:100%}
    .fx-sheet .card img{display:block;max-width:100%;max-height:100%;min-height:0;object-fit:contain;flex:0 1 auto}
    .fx-sheet .card.phone{padding:14px;border-radius:44px;background:#111}.fx-sheet .card.phone img{border-radius:32px}.fx-sheet .card.phone .tape{display:none}
    .fx-sheet .grid{display:grid;gap:26px;width:100%}
    .fx-sheet .g1{grid-template-columns:1fr}.fx-sheet .g2{grid-template-columns:repeat(2,1fr)}.fx-sheet .g3{grid-template-columns:repeat(3,1fr)}.fx-sheet .g4{grid-template-columns:repeat(4,1fr)}
    .fx-sheet .thumb{background:#fff;padding:9px;box-shadow:6px 7px 0 rgba(17,17,17,.16)}
    .fx-sheet .thumb img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;object-position:50% 0}
    .fx-piccard .card img{display:block;width:100%}
    .fx-piccard .cap{font:600 26px/1.2 Inter,system-ui,sans-serif;color:#4d4a45;padding-top:12px;white-space:normal}
    .fx-inknote .scrap{position:relative;padding:6px 10px}.fx-inknote .pen{white-space:nowrap;font-size:66px}
    .fx-inknote .scrap.on{background:#fff;padding:40px 44px 30px;box-shadow:8px 10px 0 rgba(17,17,17,.16)}
    .fx-quote .card{width:calc(var(--dw) * .66);white-space:normal;border-radius:22px;padding:44px 56px;box-shadow:0 22px 64px rgba(0,0,0,.55);text-align:left}
    .fx-quote .q{font-size:62px;line-height:1.3;font-style:italic;font-weight:600}
    .fx-quote .who{font-size:34px;margin-top:22px;opacity:.7;font-family:Inter,system-ui,sans-serif;font-weight:600;text-transform:uppercase;letter-spacing:.1em}
    .fx-endscreen{font-weight:900;font-size:118px;white-space:normal;padding:0 8%}
    .fx-tag .pill{display:inline-block;max-width:1500px;text-align:center;border-radius:14px;padding:16px 34px 18px;font-weight:800;font-size:58px;line-height:1.18;box-shadow:0 11px 32px rgba(0,0,0,.45)}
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
    .fx-shade .shade{position:absolute;inset:0}
    .fx-wall .wall{position:absolute;top:0;bottom:0}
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
