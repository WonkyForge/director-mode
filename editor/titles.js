/* The title collection (started 2026-12-03). Claude can design new animated titles here; you look at them,
   and the ones you like stay. Ask Claude for a new one any time.
   (The plain "Title card", "Section banner", "Caption" and "Up next" types are older and live in app.js + render.py.)

   One file, used two ways:
   - the editor preview (editor/app.js) builds a title and poses it at the red line
   - the finished video (edits/anim.html, run by edits/render.py) poses it frame by frame into see-through pictures
   To add a title, add STYLES.<name> = {label, fields (what the a/b/c boxes mean), defaults, css, html(a, b, c),
   moves(len)}. css is for a 1920 x 1080 frame and can be a function of fontBase (font files go in editor/fonts/).
   moves are animations {sel, frames, at, dur, ease, stagger}; a negative "at" counts back from the end.
   render.py finds new styles by itself (it looks for "STYLES.<name> =" lines). */
'use strict';
(function (root) {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const OUT = 'cubic-bezier(.16,.84,.24,1)', IN = 'cubic-bezier(.7,0,.84,0)', INOUT = 'cubic-bezier(.65,0,.35,1)';
  const letters = s => [...s].map(ch => ch === ' ' ? '<span class="ch sp"> </span>' : `<span class="ch">${ch}</span>`).join('');
  const STYLES = {};
  root.TITLE_STYLES = STYLES;

  /* The fonts and every style's look, as one stylesheet. fontBase = where the font files are. */
  root.titleCSS = fontBase => `
    .ft{position:absolute;left:0;top:0;width:var(--dw,1920px);height:var(--dh,1080px);overflow:hidden;pointer-events:none}
    .ft .ch{display:inline-block;white-space:pre}
    .ft .shade{position:absolute;inset:0;background:#231F23}
    ${Object.values(STYLES).map(s => typeof s.css === 'function' ? s.css(fontBase) : s.css).join('\n')}`;

  /* Put a title into an element and get back pose(t): show the title as it looks t seconds in. */
  root.buildTitle = function (el, tx) {
    const st = STYLES[tx.type]; if (!st) return null;
    el.innerHTML = `<div class="ft ft-${tx.type}">${st.html(esc(tx.a), esc(tx.b), esc(tx.c))}</div>`;
    const len = tx.len || 4, anims = [], k = Math.min(1, len / 4);  // short titles move a little faster
    for (const m of st.moves(len)) {
      const at = m.at < 0 ? Math.max(0, len + m.at * k) : m.at * k;
      el.querySelectorAll(m.sel).forEach((node, i) => {
        const a = node.animate(m.frames, {duration: m.dur * k * 1000, delay: (at + (m.stagger || 0) * k * (m.order ? m.order(i) : i)) * 1000, easing: m.ease || OUT, fill: 'both'});
        a.pause(); anims.push(a);
      });
    }
    const pose = t => anims.forEach(a => { a.currentTime = (Number.isFinite(t) ? Math.max(0, t) : 0) * 1000; });
    pose(0);
    return pose;
  };
  /* ---- The collection ----  */

  /* Top headline (2026-12-03): big words across the top over fast photos.
     A yellow tag drops in, each word rises up out of a slot, a yellow line draws out, the little line spreads in.
     At the end the whole thing lifts up and fades. */
  STYLES.headline = {
    label: 'Top headline (big words at the top)',
    fields: ['Small yellow tag', 'Big words', 'Little line under (Chinese is fine)'],
    defaults: ['WHAT A WEEK', 'GUANGZHOU WAS AMAZING', '广州'],
    css: `
      .ft-headline .tshade{position:absolute;left:0;right:0;top:0;height:560px;background:linear-gradient(180deg,rgba(0,0,0,.6),rgba(0,0,0,.25) 55%,rgba(0,0,0,0))}
      .ft-headline .wrap{position:absolute;left:0;right:0;top:64px;text-align:center}
      .ft-headline .kick{display:inline-block;background:#FFD23F;color:#111;font:800 30px Inter,sans-serif;letter-spacing:.22em;padding:9px 22px 8px}
      .ft-headline .big{margin-top:14px;font:400 156px/1.12 Anton,Impact,sans-serif;color:#fff;white-space:nowrap;text-shadow:0 6px 30px rgba(0,0,0,.45)}
      .ft-headline .big .w{display:inline-block;overflow:hidden;vertical-align:top;padding:0 .11em}
      .ft-headline .big .w span{display:inline-block}
      .ft-headline .line{width:440px;height:8px;background:#FFD23F;margin:14px auto 0}
      .ft-headline .sub{margin-top:14px;font:700 46px 'Noto Sans SC',Inter,sans-serif;color:#FFD23F;letter-spacing:.32em;padding-left:.32em;text-shadow:0 2px 12px rgba(0,0,0,.7)}`,
    html: (a, b, c) => `<div class="tshade"></div><div class="wrap">${a ? `<div class="kick">${a}</div>` : ''}<div class="big">${
      b.split(/\s+/).filter(Boolean).map(w => `<span class="w"><span>${w}</span></span>`).join('')}</div><div class="line"></div>${c ? `<div class="sub">${c}</div>` : ''}</div>`,
    moves: len => [
      {sel: '.kick', frames: [{transform: 'translateY(-40px)', opacity: 0}, {transform: 'none', opacity: 1}], at: 0, dur: .4},
      {sel: '.big .w span', frames: [{transform: 'translateY(105%)'}, {transform: 'none'}], at: .12, dur: .5, stagger: .11},
      {sel: '.line', frames: [{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], at: .45, dur: .55, ease: INOUT},
      {sel: '.sub', frames: [{opacity: 0, letterSpacing: '.9em'}, {opacity: 1, letterSpacing: '.32em'}], at: .6, dur: .7},
      {sel: '.ft-headline', frames: [{opacity: 1, transform: 'none'}, {opacity: 0, transform: 'translateY(-50px)'}], at: -.45, dur: .45, ease: IN},
    ],
  };

  /* Bottom title (2026-12-03): like the Title card, but low on the screen so faces stay clear. */
  STYLES.bottomtitle = {
    label: 'Bottom title (keeps faces clear)',
    fields: ['Small yellow tag (at the bottom)', 'Big words', 'Little line under'],
    defaults: ['YOUR NAME HERE', 'THANK YOU', 'FOR WATCHING'],
    css: `
      .ft-bottomtitle .bshade{position:absolute;left:0;right:0;bottom:0;height:470px;background:linear-gradient(0deg,rgba(0,0,0,.72),rgba(0,0,0,.35) 55%,rgba(0,0,0,0))}
      .ft-bottomtitle .wrap{position:absolute;left:0;right:0;bottom:56px;text-align:center;color:#fff}
      .ft-bottomtitle .kick{display:inline-block;background:#FFD23F;color:#111;font:800 28px Inter,sans-serif;letter-spacing:.2em;padding:8px 20px 7px}
      .ft-bottomtitle .kickrow{margin-top:22px}
      .ft-bottomtitle .big{margin-top:0;font:400 150px/1.08 Anton,Impact,sans-serif;white-space:nowrap;text-shadow:0 6px 30px rgba(0,0,0,.5)}
      .ft-bottomtitle .big .w{display:inline-block;overflow:hidden;vertical-align:top;padding:0 .1em}
      .ft-bottomtitle .big .w span{display:inline-block}
      .ft-bottomtitle .sub{margin-top:4px;font:600 34px Inter,sans-serif;letter-spacing:.34em;padding-left:.34em;text-shadow:0 2px 12px rgba(0,0,0,.7)}`,
    html: (a, b, c) => `<div class="bshade"></div><div class="wrap"><div class="big">${
      b.split(/\s+/).filter(Boolean).map(w => `<span class="w"><span>${w}</span></span>`).join('')}</div>${c ? `<div class="sub">${c}</div>` : ''}${a ? `<div class="kickrow"><div class="kick">${a}</div></div>` : ''}</div>`,
    moves: len => [
      {sel: '.bshade', frames: [{opacity: 0}, {opacity: 1}], at: 0, dur: .4},
      {sel: '.kick', frames: [{transform: 'translateY(30px)', opacity: 0}, {transform: 'none', opacity: 1}], at: .85, dur: .4},
      {sel: '.big .w span', frames: [{transform: 'translateY(105%)'}, {transform: 'none'}], at: .15, dur: .5, stagger: .12},
      {sel: '.sub', frames: [{opacity: 0, letterSpacing: '.8em'}, {opacity: 1, letterSpacing: '.34em'}], at: .5, dur: .6},
      {sel: '.wrap', frames: [{opacity: 1}, {opacity: 0}], at: -.35, dur: .35, ease: IN},
    ],
  };

})(typeof window !== 'undefined' ? window : globalThis);
