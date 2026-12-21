/* Director: a co-editor. You and Claude edit the same video together.
   It plays a rough preview; Claude makes the finished video from the saved project file. */
'use strict';
let glow = new Set(), glowMusic = new Set();
let videoWait = false, waitedFor = 0;  // the red line waits for a clip that's still starting (see runVideo)  // pieces Claude just changed (see showChanges)
const $ = s => document.querySelector(s);
const NAME = new URLSearchParams(location.search).get('p') || 'video1';
const FPS = 30;
let OPEN_PROJECT = null, P = null, LIB = {videos: [], photos: []}, VDUR = {}, ASPECT = {}, LIVE = {};
let SAMPLE = null;         // an effect sample playing on the picture (see playSample); nothing about it is saved
let sel = null;            // {type:'item'|'over'|'text'|'mclip'|'song', id (the main-row item), pid (a words or Over piece)}
let playhead = 0, playing = false, total = 0, pps = 10;
let dragging = false, claudeTurn = 0;
let undo = [], redo = [], saveTimer = null, libTab = 'videos', VERSION = '', SONGS = {library: [], loops: []};
const music = new Audio(); music.preload = 'auto';

/* ---------- helpers ---------- */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r1 = v => Math.round(v * 100) / 100;
const fmt = t => { t = Math.max(0, t); const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(1).padStart(4, '0')}`; };
const fmtShort = t => { const m = Math.floor(t / 60), s = Math.round(t - m * 60); return `${m}:${String(s).padStart(2, '0')}`; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const isPhoto = n => /\.(heic|jpe?g|png)$/i.test(n) || /@[\d.]+$/.test(n);  // "clip.MOV@3.2" is a freeze frame's still
const thumbURL = n => n.includes('@') ? photoURL(n) : '/media/thumb/' + encodeURIComponent(n) + '.jpg';
const photoURL = n => '/media/photo/' + encodeURIComponent(n) + '.jpg';
const prevURL = n => '/media/preview/' + encodeURIComponent(n.replace(/\.[^.]+$/, '')) + '.mp4';
let idn = 1;
const newId = () => { let id; do { id = 'n' + (idn++); } while (P.items.some(i => i.id === id)); return id; };
// whole video frames (30 a second), the same rule as edits/render.py, so music and pictures never drift apart
const dur = it => Math.max(1, Math.round((it.kind === 'clip' ? it.out - it.in : it.dur) * 30)) / 30;
const findItem = id => P.items.find(i => i.id === id);
const MOVES = {
  in: () => ({start: {x: 0, y: 0, w: 1}, end: box(1 / 1.14)}),
  out: () => ({start: box(1 / 1.14), end: {x: 0, y: 0, w: 1}}),
  right: () => ({start: box(1 / 1.12, 0), end: box(1 / 1.12, 1 - 1 / 1.12)}),
  left: () => ({start: box(1 / 1.12, 1 - 1 / 1.12), end: box(1 / 1.12, 0)}),
  up: () => ({start: box(1 / 1.12, null, 1 - 1 / 1.12), end: box(1 / 1.12, null, 0)}),
  still: () => ({start: {x: 0, y: 0, w: 1}, end: {x: 0, y: 0, w: 1}}),
  closer: () => ({start: box(0.6), end: box(0.6)}),
};
function box(w, x = null, y = null) { return {x: r4(x ?? (1 - w) / 2), y: r4(y ?? (1 - w) / 2), w: r4(w)}; }
function r4(v) { return Math.round(v * 10000) / 10000; }

/* ---------- transitions and color (Phase 2, 2026-12-02) ---------- */
// Transitions that overlap two pieces. "black" is a dip (fade out, fade in), "cut" is nothing.
const TRANS = [['cut', 'Straight cut'], ['crossfade', 'Mix (crossfade)'], ['black', 'Dip to black'], ['white', 'Dip to white'],
  ['slideleft', 'Push left'], ['slideright', 'Push right'], ['slideup', 'Push up'], ['slidedown', 'Push down'],
  ['wipe', 'Wipe left'], ['wiperight', 'Wipe right'], ['wipeup', 'Wipe up'], ['wipedown', 'Wipe down'],
  ['smoothleft', 'Soft wipe left'], ['smoothright', 'Soft wipe right'], ['smoothup', 'Soft wipe up'], ['smoothdown', 'Soft wipe down'],
  ['whip', 'Whip (blur)'], ['zoom', 'Zoom through'], ['circle', 'Circle open']];
const OVERLAP = new Set(['crossfade', 'white', 'slideleft', 'slideright', 'slideup', 'slidedown', 'wipe', 'wiperight', 'wipeup', 'wipedown',
  'smoothleft', 'smoothright', 'smoothup', 'smoothdown', 'whip', 'zoom', 'circle']);
const TRANS_TAG = {crossfade: '⤫ mix', black: '◐ dip', white: '○ dip', slideleft: '← push', slideright: '→ push', slideup: '↑ push', slidedown: '↓ push',
  wipe: '← wipe', wiperight: '→ wipe', wipeup: '↑ wipe', wipedown: '↓ wipe', smoothleft: '← soft', smoothright: '→ soft', smoothup: '↑ soft', smoothdown: '↓ soft',
  whip: '≋ whip', zoom: '⊕ zoom', circle: '◯ circle'};
// The shelf and the side panel show kinds of transition; the direction (or the dip's color) is picked in the side panel.
// The edit file still names the exact one (wipe, wiperight ...), so older videos keep working.
const TRANS_KINDS = [
  {id: 'cut', label: 'Straight cut', v: {'': 'cut'}}, {id: 'mix', label: 'Mix (crossfade)', v: {'': 'crossfade'}},
  {id: 'dip', label: 'Dip to color', v: {'': 'black'}, also: ['white']},
  {id: 'push', label: 'Push', v: {left: 'slideleft', right: 'slideright', up: 'slideup', down: 'slidedown'}},
  {id: 'wipe', label: 'Wipe', v: {left: 'wipe', right: 'wiperight', up: 'wipeup', down: 'wipedown'}},
  {id: 'soft', label: 'Soft wipe', v: {left: 'smoothleft', right: 'smoothright', up: 'smoothup', down: 'smoothdown'}},
  {id: 'whip', label: 'Whip (blur)', v: {'': 'whip'}}, {id: 'zoom', label: 'Zoom through', v: {'': 'zoom'}}, {id: 'circle', label: 'Circle open', v: {'': 'circle'}}];
const DIRS = [['left', 'Left'], ['right', 'Right'], ['up', 'Up'], ['down', 'Down']];
const transKind = v => TRANS_KINDS.find(k => Object.values(k.v).includes(v) || (k.also || []).includes(v)) || TRANS_KINDS[0];
const transDir = v => (Object.entries(transKind(v).v).find(e => e[1] === v) || [''])[0];
const transName = it => it.transition === 'black' && it.trans_color ? 'Dip to color' : (TRANS.find(x => x[0] === it.transition) || TRANS[0])[1];
const dipColor = it => it.transition === 'white' ? '#ffffff' : it.transition === 'black' ? (it.trans_color || '#000000') : '#000000';
// Soft wipe (ffmpeg xfade smoothleft/smoothright): how much of the new picture shows across the frame, as a mask.
// The new picture's share at x (0 to 1 across) is smoothstep(x + 2p - 1), mirrored for the right-hand one.
function softMask(p, kind) {  // smoothleft, smoothright, smoothup, smoothdown (up and down are the same down the frame)
  const ss = v => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); }, st = [], flip = kind === 'smoothright' || kind === 'smoothdown';
  for (let i = 0; i <= 20; i++) { const x = i / 20; st.push(`rgba(0,0,0,${ss((flip ? 1 - x : x) + 2 * p - 1).toFixed(3)}) ${i * 5}%`); }
  return `linear-gradient(${kind === 'smoothup' || kind === 'smoothdown' ? 'to bottom' : 'to right'},${st.join(',')})`;
}
const SOFT = new Set(['smoothleft', 'smoothright', 'smoothup', 'smoothdown']);
// Color sliders, each -1 to 1 (0 = untouched). The finished video uses the same numbers (edits/render.py color_filter).
const hasColor = c => c && ['b', 'c', 'w', 's'].some(k => Math.abs(c[k] || 0) > 1e-3);
function applyColor(wrap, c) {
  const box = wrap._c; if (!box) return;
  let tint = box._tint;
  if (!hasColor(c)) { if (box.style.filter) box.style.filter = ''; if (tint) tint.style.opacity = 0; return; }
  const b = c.b || 0, k = c.c || 0, w = c.w || 0, s = c.s || 0;
  box.style.filter = `brightness(${1 + b * 0.3}) contrast(${1 + k * 0.35}) saturate(${s > 0 ? 1 + s * 0.6 : 1 + s})`;
  if (!tint) { tint = document.createElement('div'); tint.className = 'tint'; box.appendChild(tint); box._tint = tint; }
  tint.style.background = w >= 0 ? '#ff8a2a' : '#2a7dff'; tint.style.opacity = Math.abs(w) * 0.45;
}

/* ---------- layout: where each item sits on the timeline ---------- */
function layout() {
  let t = 0;
  P.items.forEach((it, i) => {
    it._start = t; it._dur = dur(it);
    const x = (OVERLAP.has(it.transition) && i < P.items.length - 1)
      ? Math.min(it.trans_len, it._dur / 2, dur(P.items[i + 1]) / 2) : 0;
    it._x = x; t += it._dur - x;
  });
  total = t;
  // music pieces stay connected to the clip they start on (like Final Cut), so trimming earlier clips carries them along
  if (MC()) MC().forEach(c => { const it = c.at && P.items.find(x => x.id === c.at); if (it) c.start = r2(Math.max(0, it._start + (c.off || 0))); else anchorPiece(c); });
  placePieces();
}
/* ---------- 2.0 pieces: the words and pictures on the Words and Over rows ----------
   One "pieces" list in the video file. Each piece rides on the main-row item it starts on ("at", "off" seconds into it),
   so moving or trimming earlier clips carries it along. edits/pieces.py has the same rules (the helper turns 1.x files into
   pieces before the editor sees them, and the video maker puts them back on their items). Extra rows are listed in "rows". */
const PCS = () => (P.pieces = P.pieces || []);
const xrows = () => (P.rows = P.rows || []);
const pieceById = id => id && PCS().find(p => p.id === id);
const rowKind = r => String(r || 'words').replace(/\d+$/, '');
const rowNum = r => +((String(r).match(/\d+$/) || [1])[0]);
const ROW_NAMES = {words: 'Words', over: 'Over', sfx: 'Sounds'};
const rowName = r => (ROW_NAMES[rowKind(r)] || 'Over') + (rowNum(r) > 1 ? ' ' + rowNum(r) : '');
const isWords = p => rowKind(p.row) === 'words';
const rowsOf = kind => [kind, ...xrows().filter(r => rowKind(r) === kind && rowNum(r) > 1).sort((a, b) => rowNum(a) - rowNum(b))];
const txOf = p => ({type: p.what, ...(p.set || {}), len: p.len});  // a words piece in the shape the drawing code knows
// 2.0 drawing engine (editor/engine.js): words, marks and shapes. The finished video draws them with the same file.
const FXK = w => (window.FX_KINDS || {})[w];
const isFx = p => !!(p && FXK(p.what));
const homeOf = what => what === 'sound' ? 'sfx' : FXK(what) ? FXK(what).row : /^(photo|video)$/.test(what) ? 'over' : 'words';
const fxName = p => (FXK(p.what) || {}).label || p.what;
/* ---------- Sounds (2.0): short sound effects on their own Sounds rows, under the clips' sound.
   A sound piece: {what: 'sound', sound: 'pop.mp3', row: 'sfx', at, off, len, in, vol}. The files and what's known about
   them (name, length, and "hit", the moment it lands) are in editor/sounds. A dropped sound lands its hit on the spot.
   The finished video mixes them in the same way (edits/render.py sounds_track). */
let SOUNDS = [];
fetch('sounds/sounds.json').then(r => r.json()).then(j => { SOUNDS = j; try { if (fxTab === 'sounds') renderEffects(); renderTimeline(); } catch (e) { /* the video isn't open yet */ } }).catch(() => {});
const soundInfo = f => SOUNDS.find(x => x.file === f) || {file: f, label: String(f || '').replace(/\.[^.]+$/, ''), dur: 1, hit: 0};
const isSound = p => !!(p && p.what === 'sound');
function addSound(file, t, row) {
  const S = soundInfo(file), start = Math.max(0, t - S.hit), it = itemAt(clamp(start, 0, Math.max(0, total - 0.01)));
  if (!it) return status('Add a photo or video first');
  let p; commit(() => { p = newPieceOn(it, start - it._start, {what: 'sound', sound: file, len: r2(S.dur), in: 0, vol: 1}, rowKind(row || '') === 'sfx' ? row : 'sfx'); sel = {type: 'sound', pid: p.id, id: it.id}; });
  previewSound(file);
  status(`Added ${S.label}. Its main moment lands where you dropped it. Drag it to move it.`);
}
const sfxAudio = new Map();  // sound piece id -> its own Audio
const previewAudio = new Audio();
function previewSound(file, from = 0, vol = 1) { previewAudio.src = 'sounds/' + encodeURIComponent(file); previewAudio.currentTime = from; previewAudio.volume = clamp(vol, 0, 1); previewAudio.play().catch(() => {}); }
function playSounds(t) {
  const live = new Set();
  if (playing) PCS().forEach(p => {
    if (!isSound(p) || t < p._start || t >= p._start + p.len) return;
    live.add(p.id);
    let a = sfxAudio.get(p.id);
    if (!a || a._file !== p.sound) { if (a) a.pause(); a = new Audio('sounds/' + encodeURIComponent(p.sound)); a.preload = 'auto'; a._file = p.sound; sfxAudio.set(p.id, a); }
    a.volume = clamp(p.vol ?? 1, 0, 1);
    const want = (p.in || 0) + t - p._start;
    if (a.paused) { a.currentTime = want; a.play().catch(() => {}); } else if (Math.abs(a.currentTime - want) > 0.25) a.currentTime = want;
  });
  sfxAudio.forEach((a, id) => { if (!live.has(id) && !a.paused) a.pause(); });
}
// sounds for the next moments load early, so the first one isn't late
function warmSounds() { PCS().forEach(p => { if (isSound(p) && !sfxAudio.has(p.id)) { const a = new Audio('sounds/' + encodeURIComponent(p.sound)); a.preload = 'auto'; a._file = p.sound; sfxAudio.set(p.id, a); } }); }
const FX_ICON = {words: 'Aa', marks: '✎', shapes: '●', overall: '❄', maps: '⌖'};
/* Maps (2.0 Stage 6): a map needs the spot of each place ([longitude, latitude] in set.fromLL / set.toLL). Claude saves them;
   otherwise the editor asks the Mac (edits/places.py: the town list, then one saved online lookup) and saves them in the file,
   so the finished video never looks anything up. "Follow the roads" keeps the road's points in set.road. */
let mapsIn = false;
const mapAsk = new Set();
function mapSpots(p) {
  if (!(window.isMap && isMap(p.what))) return;
  if (!mapsIn && window.mapsReady) mapsReady().then(() => { mapsIn = true; renderFrame(); });
  const k = p.set || {};
  (p.what === 'mappin' ? ['to'] : ['from', 'to']).forEach(w => {
    const name = k[w]; if (!name || Array.isArray(k[w + 'LL'])) return;
    const ask = p.id + '|' + w + '|' + name; if (mapAsk.has(ask)) return; mapAsk.add(ask);
    fetch('/api/place?q=' + encodeURIComponent(name)).then(r => r.json()).then(j => {
      const cur = pieceById(p.id); if (!cur || (cur.set || {})[w] !== name) return;
      if (j.place) { cur.set = {...cur.set, [w + 'LL']: j.place.ll}; changed(); renderFrame(); }
      else status(`I can't find "${name}" on the map. Try adding the state or country, like "Paris, TX".`);
    }).catch(() => mapAsk.delete(ask));
  });
  if (p.what === 'maproute' && k.roads && !k.plane && !Array.isArray(k.road) && Array.isArray(k.fromLL) && Array.isArray(k.toLL)) mapRoad(p);
}
function mapRoad(p) {  // the free OSRM route finder; if it can't, the line stays a curve
  const k = p.set, ask = 'road|' + p.id + '|' + k.fromLL + '|' + k.toLL; if (mapAsk.has(ask)) return; mapAsk.add(ask);
  fetch(`https://router.project-osrm.org/route/v1/driving/${k.fromLL.join(',')};${k.toLL.join(',')}?overview=full&geometries=geojson`).then(r => r.json()).then(j => {
    const cur = pieceById(p.id); if (!cur || !cur.set.roads) return;
    const pts = j.routes && j.routes[0] && j.routes[0].geometry.coordinates;
    if (!pts) return status('No roads found between those places, so the line stays a curve');
    const n = Math.min(150, pts.length), out = Array.from({length: n}, (_, i) => pts[Math.round(i * (pts.length - 1) / (n - 1))].map(v => Math.round(v * 1e4) / 1e4));
    cur.set = {...cur.set, road: out}; changed(); renderFrame();
  }).catch(() => status("Couldn't reach the road finder, so the line stays a curve"));
}
function placePieces() {
  PCS().forEach(p => {
    mapSpots(p);
    if (!p.row) p.row = homeOf(p.what);
    if (!(p.len > 0)) p.len = 3;
    const it = p.at && findItem(p.at);
    if (it) { p._start = Math.max(0, it._start + (+p.off || 0)); p.start = r2(p._start); }
    else { p._start = Math.max(0, +p.start || 0); anchorP(p); }  // its clip is gone: it stays put and rides on what's there now
  });
}
function anchorP(p) {  // remember which item a piece starts on, and how far into it
  const it = itemAt(clamp(p._start, 0, Math.max(0, total - 1e-3))) || P.items[0]; if (!it) return;
  p.at = it.id; p.off = r2(p._start - it._start); p.start = r2(p._start);
}
// Is this row free between a and b? Then the first free row (wanted one first), adding Words 2, Over 2... when none is.
function fits(row, a, b, self) { return !PCS().some(q => q !== self && q.row === row && a < q._start + q.len - 1e-3 && q._start < b - 1e-3); }
function freeRow(kind, a, b, self, want) {
  const list = rowsOf(kind), w = want && rowKind(want) === kind ? want : kind;
  for (const r of [w, ...list.filter(x => rowNum(x) > rowNum(w))]) if (fits(r, a, b, self)) return r;
  const r = kind + (Math.max(...list.map(rowNum)) + 1); xrows().push(r); return r;
}
let pidn = 1;
function newPid() { let id; do { id = 'g' + (pidn++); } while (pieceById(id) || findItem(id)); return id; }
function newPieceOn(it, off, fields, want) {  // a new piece "off" seconds into item it, on the wanted row or the next free one
  const p = {id: newPid(), ...fields, at: it.id, off: r2(off)};
  p._start = it._start + p.off; p.start = r2(p._start);
  p.row = freeRow(homeOf(p.what), p._start, p._start + p.len, p, want);
  PCS().push(p); return p;
}
const delPiece = p => { const k = PCS().indexOf(p); if (k >= 0) PCS().splice(k, 1); };
function itemAt(t) {
  let cur = null;
  for (const it of P.items) if (it._start <= t + 1e-6) cur = it; else break;
  return cur;
}
function effFadeIn(i) { const it = P.items[i], pv = P.items[i - 1]; return Math.max(it.fade_in || 0, pv && pv.transition === 'black' ? pv.trans_len / 2 : 0); }
function effFadeOut(i) { const it = P.items[i]; return Math.max(it.fade_out || 0, it.transition === 'black' ? it.trans_len / 2 : 0); }

/* ---------- loading ---------- */
async function load() {
  // An archived project gets rebuilt before it can be edited; otherwise make sure this video is in the open project.
  const rd = await fetch('/api/ready').then(r => r.json()).catch(() => ({state: 'ready'}));
  $('#projName').textContent = rd.project || ''; OPEN_PROJECT = rd.folder || null;
  if (rd.state !== 'ready') return waitUntilReady(rd);
  const vids = await fetch('/api/projects').then(r => r.json());
  if (!vids.length) return openProjects();  // a project with no video yet: show My projects instead of a dead end
  if (!vids.includes(NAME)) { location.replace('?p=' + vids[0]); return; }
  const [proj, lib] = await Promise.all([
    fetch('/api/project?name=' + NAME).then(r => r.json()),
    fetch('/api/library').then(r => r.ok ? r.json() : {videos: [], photos: []}).catch(() => ({videos: [], photos: []})),
  ]);
  P = proj.project; VERSION = proj.version; myVersions.add(VERSION); baseP = JSON.parse(JSON.stringify(P)); LIB = lib;
  try { SONGS = await fetch('/api/songs').then(r => r.json()); } catch (e) {}
  try { LIVE = await fetch('/api/live').then(r => r.json()); } catch (e) {}
  if (P.music && P.music.song && !P.music.track) { P.music.track = P.music.song; delete P.music.song; }
  LIB.videos.forEach(v => VDUR[v.name] = v.dur);
  $('#projTitle').textContent = P.title || NAME;
  layout();
  if (ensurePieces()) changed();
  renderLibrary(); renderTimeline(); renderInspector(); renderFrame();
  if (isSimple()) fitSimple();
  loadMusic();
  status('Ready');
  maybeFirstTour();
  const q = new URLSearchParams(location.search);
  if (q.get('reframe')) {  // a Tall or Square copy was just made: Claude fixes the framing right away
    history.replaceState(null, '', '?p=' + NAME);
    localStorage.tourDone = '1';
    await openChat();
    sendChat(`I just made this ${SHAPES[shapeOf()].name} copy of the video. Everything is centered for now. Please fix the framing for the ${SHAPES[shapeOf()].name.toLowerCase()} shape: for each piece, set its focus so the people and the action stay in the frame, use fit "whole" where the whole picture should show, and check that the words fit. Then tell me in a sentence what you changed.`);
  }
}
// Wide / Tall / Square buttons under the picture. Tall and Square are separate copies of the video
// (the Wide one stays as it is). Switching opens the copy, making it first if needed.
// The Video shape button (beside ♪) opens a small chooser.
const SHAPE_USE = {wide: 'YouTube, TV', tall: 'Phone, Reels, Stories', square: 'Facebook, Instagram posts'};
const shapeIc = s => `<i class="shIc ${s}"></i>`;
let shapeOpen = false;
function renderShapeBtn() {
  const sh = shapeOf(), b = $('#shapeBtn'), pop = $('#shapePop');
  b.innerHTML = shapeIc(sh) + SHAPES[sh].name; b.classList.toggle('open', shapeOpen);
  if (!shapeOpen) { pop.hidden = true; return; }
  pop.innerHTML = Object.keys(SHAPES).map(k => `<button data-shape="${k}" class="${k === sh ? 'on' : ''}">${shapeIc(k)}<b>${SHAPES[k].name}</b><small>${SHAPE_USE[k]}</small></button>`).join('');
  pop.title = 'Tall and Square make their own copy of this video; Claude fixes the framing.';
  pop.hidden = false;
  const r = b.getBoundingClientRect(); pop.style.left = Math.max(8, r.left - 20) + 'px'; pop.style.top = (r.top - pop.offsetHeight - 10) + 'px';
}
$('#shapeBtn').onclick = e => { e.stopPropagation(); shapeOpen = !shapeOpen; beatOpen = false; renderBeat(); renderShapeBtn(); };
addEventListener('pointerdown', e => {
  if (shapeOpen && !e.target.closest('#shapePop, #shapeBtn')) { shapeOpen = false; renderShapeBtn(); }
  if (beatOpen && !e.target.closest('#beatPop, #beatBtn')) { beatOpen = false; renderBeat(); }
});
$('#shapePop').onclick = async e => {
  const b = e.target.closest('button'); if (!b || !P) return;
  shapeOpen = false; renderShapeBtn();
  if (b.dataset.shape === shapeOf()) return;
  if (locked()) return status('Claude is still working. Try again when it\'s done.');
  if (!confirm(`Switch to the ${SHAPES[b.dataset.shape].name} version of this video?\n\nIf there isn't one yet, Director makes a separate ${SHAPES[b.dataset.shape].name.toLowerCase()} copy and Claude fixes the framing. This video stays as it is.`)) return;
  await flushSave();
  const r = await fetch(`/api/shape-copy?name=${NAME}&shape=${b.dataset.shape}`, {method: 'POST'}).then(r => r.json()).catch(() => ({}));
  if (!r.name) return status('Could not change the shape.');
  location.href = '/?p=' + r.name + (r.made && P.items.length ? '&reframe=1' : '');
};
const songAudio = new Map();  // song name -> Audio
function songURL(name) { return SONGS.loops.includes(name) ? null : '/media/lib/' + name.split('/').map(encodeURIComponent).join('/'); }
async function audioFor(name) {
  if (songAudio.has(name)) return songAudio.get(name);
  const a = new Audio(); a.preload = 'auto'; a.loop = true; songAudio.set(name, a); a._song = name; for (const k of ['seeking', 'waiting', 'stalled', 'pause', 'play', 'playing']) a.addEventListener(k, () => logEvt(k, a));
  let url = songURL(name);
  if (!url) { try { url = (await fetch(`/api/music?song=${encodeURIComponent(name)}&len=600`).then(r => r.json())).url; } catch (e) { return a; } }
  a.src = url; return a;
}
function songSpans() {
  if (MC()) return [];
  const first = P.music && (P.music.track || P.music.song);
  if (!first) return [];
  const sp = [{start: 0, name: first, vol: P.music.track_vol ?? 1, owner: null}];
  P.items.forEach(it => { if (it.song && it._start > 0.5) sp.push({start: it._start, name: it.song, vol: it.song_vol ?? 1, owner: it}); });
  sp.forEach((s, i) => { s.end = i + 1 < sp.length ? sp[i + 1].start : total; s.endOn = i + 1 === sp.length && !!(s.owner && s.owner.song_end); });
  return sp;
}
function loadMusic() { if (MC()) { MC().forEach(c => { audioForClip(c); songWave(c.song); }); return; } songSpans().forEach(s => audioFor(s.name)); }

/* ---------- music pieces (2026-12-03: "like Final Cut Pro") ----------
   P.music.clips = [{id, song, start, in, len, row, vol, fin, fout}]: a part of a song ("in" seconds into it) placed
   anywhere on one of two Music rows, with its own volume and fades. Pieces can overlap. edits/render.py uses the same. */
const MC = () => (P && P.music && Array.isArray(P.music.clips)) ? P.music.clips : null;
const SONGDUR = {};
const MROW_H = 38;  // inside height of a music piece, in pixels
const r2 = v => Math.round(v * 100) / 100;
function songWave(name) {
  const key = '♪' + name;
  if (WAVES[key]) return WAVES[key];
  if (!waveAsked[key]) {
    waveAsked[key] = true;
    fetch('/api/wave?song=' + encodeURIComponent(name)).then(r => r.json()).then(d => { WAVES[key] = d; SONGDUR[name] = d.dur; drawMusicWaves(); })
      .catch(() => { waveAsked[key] = false; });
  }
  return null;
}
async function songDur(name) {
  songWave(name);
  for (let i = 0; i < 100 && !SONGDUR[name]; i++) await new Promise(r => setTimeout(r, 100));
  return SONGDUR[name] || 120;
}
const clipAudio = new Map();  // piece id -> its own Audio (two pieces of one song can overlap)
function audioForClip(c) {
  let a = clipAudio.get(c.id);
  if (!a || a._song !== c.song) {
    if (a) a.pause();
    a = new Audio(); a.preload = 'auto'; a.loop = true; a._song = c.song; for (const k of ['seeking', 'waiting', 'stalled', 'pause', 'play', 'playing']) a.addEventListener(k, () => logEvt(k, a));
    const u = songURL(c.song); if (u) a.src = u;
    clipAudio.set(c.id, a);
  }
  return a;
}
function anchorPiece(c) {  // remember which clip a music piece starts on, and how far into it
  const it = itemAt(clamp(c.start, 0, Math.max(0, total - 1e-3))) || P.items[0]; if (!it) return;
  c.at = it.id; c.off = r2(c.start - it._start);
}
function newClipId() { const ids = new Set((MC() || []).map(c => c.id)); let n = 1; while (ids.has('m' + n)) n++; return 'm' + n; }
function gainAt(c, t) {  // a piece's fade in / fade out at time t
  const x = t - c.start; let g = 1;
  if (c.fin > 0) g = Math.min(g, x / c.fin);
  if (c.fout > 0) g = Math.min(g, (c.len - x) / c.fout);
  return clamp(g, 0, 1);
}
// older projects had "a new song starts at this clip": turn those into music pieces once
function ensurePieces() {
  if (!P.music || MC() || !(P.music.track || P.music.song)) return false;
  const sp = songSpans(), XF = 1.5;
  const clips = sp.map((s, k) => {
    const last = k + 1 === sp.length;
    return {id: 'm' + (k + 1), song: s.name, start: r2(s.start), in: 0, len: r2(s.end - s.start + (last ? 0 : XF)), row: k % 2,
            vol: s.vol, fin: k ? XF : 1.5, fout: last ? (s.endOn ? 0.3 : 4) : XF, endOn: s.endOn};
  });
  P.items.forEach(it => { delete it.song; delete it.song_vol; delete it.song_end; });
  delete P.music.track; delete P.music.song; delete P.music.track_vol;
  P.music.clips = clips.map(({endOn, ...c}) => c);
  P.music.clips.forEach(anchorPiece);
  clips.forEach((c, k) => { if (c.endOn) songDur(c.song).then(d => { P.music.clips[k].in = r2(Math.max(0, d - c.len)); renderTimeline(); changed(); }); });
  return true;
}
function pieceHTML(c) {
  const W = Math.max(8, c.len * pps), H = MROW_H, y = 2 + (H - 4) * (1 - clamp(c.vol ?? 1, 0, 2) / 2), yb = H - 1;
  const a = Math.min((c.fin || 0) * pps, W), b = Math.max(a, W - (c.fout || 0) * pps);
  const on = sel && sel.type === 'mclip' && sel.mid === c.id, pts = `0,${yb} ${a},${y} ${b},${y} ${W},${yb}`;
  return `<div class="mblk${on ? ' sel' : ''}${glowMusic.has(c.id) ? ' glow' : ''}" data-mid="${c.id}" style="left:${c.start * pps}px;width:${W}px">
    <canvas class="mwave" data-mid="${c.id}"></canvas>
    <svg class="mvol" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polygon points="${pts}"/><polyline points="${pts}"/></svg>
    <div class="lbl">♪ ${esc(songShort(c.song))} · ${Math.round((c.vol ?? 1) * 100)}%</div>
    <div class="vbar" data-mvol style="left:${a}px;width:${Math.max(0, b - a)}px;top:${y}px" title="Drag up or down: this music's volume"></div>
    <div class="h l" data-medge="l" title="Drag to trim the start"></div><div class="h r" data-medge="r" title="Drag to trim the end"></div>
    <div class="fdot" data-mfade="in" style="left:${a}px;top:${y}px" title="Drag right to fade in"></div>
    <div class="fdot" data-mfade="out" style="left:${b}px;top:${y}px" title="Drag left to fade out"></div></div>`;
}
function drawMusicWaves() {
  document.querySelectorAll('canvas.mwave').forEach(cv => {
    const c = MC() && MC().find(x => x.id === cv.dataset.mid); if (!c) return;
    const w = songWave(c.song); if (w) paintWave(cv, w, c.in || 0, (c.in || 0) + c.len, 0.9);
  });
}
// Keep a song in step with the red line. The music leads: if it's a little ahead (a clip was slow to start, which
// happens in Safari and the Mac app), the red line catches up to it. Pulling the music back made it repeat a beat at
// the start of clips (heard in the Mac app). Only a big gap moves the music.
// During photos (no video clip on screen) the music is the clock: if it falls a little behind the red line, the red
// line waits for it instead of the music being moved. Moving it was a small skip in the music at every picture change
// in the Mac app, where a new picture takes a moment to load.
let musicLead = 0, musicBehind = 0;
function musicSync(a, want) {
  if (!playing) { if (!a.paused) a.pause(); return; }
  const ahead = a.currentTime - want;
  if (a.paused) { if (Math.abs(ahead) > 0.3) a.currentTime = want; a.play().catch(() => {}); return; }
  if (a.seeking) return;
  if (ahead > 0.03 && ahead < 1.5) { musicLead = Math.max(musicLead, ahead); logEvt('lead ' + ahead.toFixed(3), a); return; }
  if (!activeIt && ahead < -0.03 && ahead > -1.5) { musicBehind = Math.max(musicBehind, -ahead); return; }
  if (Math.abs(ahead) > 0.4) { logEvt('jump ' + ahead.toFixed(3), a); a.currentTime = want; }
}
function playPieces(t, it) {
  const lvl = it ? musicLevel(it) : 0, live = new Set();
  MC().forEach(c => {
    if (t < c.start || t >= c.start + c.len) return;
    live.add(c.id);
    const a = audioForClip(c); if (!a.src) return;
    a.volume = clamp(lvl * (c.vol ?? 1) * gainAt(c, t), 0, 1);
    const d = a.duration || 1e9, want = ((c.in || 0) + t - c.start) % d;
    musicSync(a, want);
  });
  clipAudio.forEach((a, id) => { if (!live.has(id) && !a.paused) a.pause(); });
}
async function addPiece(name, t, row) {
  const d = await songDur(name);
  commit(() => {
    const c = {id: newClipId(), song: name, start: r2(t), in: 0, len: r2(Math.max(1, Math.min(d, total - t))), row: row ?? 0, vol: 1, fin: 0.5, fout: 1.5};
    if (row == null) { const busy = r => MC().some(o => o.row === r && o.start < c.start + c.len && c.start < o.start + o.len); c.row = busy(0) && !busy(1) ? 1 : 0; }
    anchorPiece(c); MC().push(c); sel = {type: 'mclip', mid: c.id, id: (itemAt(c.start) || P.items[0]).id};
  });
  loadMusic(); renderLibrary(); status('Added ' + songShort(name) + '. Drag it to move, drag its ends to trim, drag the dots to fade.');
}
function dragPiece(e, mb) {
  const c = MC().find(x => x.id === mb.dataset.mid); if (!c) return;
  const tg = e.target.dataset;
  const mode = tg.mfade ? 'f' + tg.mfade : tg.medge ? 'e' + tg.medge : tg.mvol !== undefined ? 'vol' : 'move';
  sel = {type: 'mclip', mid: c.id, id: (itemAt(clamp(c.start, 0, total)) || P.items[0]).id};
  const x0 = e.clientX, y0 = e.clientY, orig = {...c, fin: c.fin || 0, fout: c.fout || 0, in: c.in || 0, vol: c.vol ?? 1};
  let started = false; dragging = true;
  const pts = [playhead, 0, total];
  P.items.forEach(o => pts.push(o._start, o._start + o._dur));
  MC().forEach(o => { if (o !== c) pts.push(o.start, o.start + o.len); });
  renderTimeline(); renderInspectorSoon();
  const move = ev => {
    const dx = ev.clientX - x0, dy = ev.clientY - y0;
    if (!started && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
    if (!started) { started = true; pushUndo(); }
    const dt = dx / pps;
    if (mode === 'fin') c.fin = r2(clamp(orig.fin + dt, 0, c.len - (c.fout || 0)));
    else if (mode === 'fout') c.fout = r2(clamp(orig.fout - dt, 0, c.len - (c.fin || 0)));
    else if (mode === 'vol') { c.vol = r2(clamp(orig.vol - dy / ((MROW_H - 4) / 2), 0, 2)); status('Music volume ' + Math.round(c.vol * 100) + '%'); }
    else if (mode === 'el') {
      const s2 = Math.max(0, clamp(snapTo(orig.start + dt, pts), orig.start - orig.in, orig.start + orig.len - 0.5)), d = s2 - orig.start;
      c.start = r2(s2); c.in = r2(orig.in + d); c.len = r2(orig.len - d);
    } else if (mode === 'er') {
      const most = SONGDUR[c.song] ? Math.max(orig.len, SONGDUR[c.song] - orig.in) : 3600;
      c.len = r2(clamp(snapTo(orig.start + orig.len + dt, pts) - c.start, 0.5, most));
    } else {
      const s1 = orig.start + dt, e1 = s1 + orig.len, ss = snapTo(s1, pts), ee = snapTo(e1, pts);
      const a = ss !== s1 && (ee === e1 || Math.abs(ss - s1) <= Math.abs(ee - e1)) ? ss : ee !== e1 ? ee - orig.len : s1;
      c.start = r2(Math.max(0, a));
      const top2 = $('#rowMusic2').getBoundingClientRect().top;
      c.row = ev.clientY >= top2 ? 1 : 0;
    }
    anchorPiece(c); renderTimeline();
    if (mode === 'el') seek(c.start, true); else if (mode === 'er') seek(c.start + c.len - 0.05, true);
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); dragging = false; showSnap(null);
    if (!started) { seek(clamp(tlX(e) / pps, 0, total), true); renderTimeline(); renderInspector(); return; }
    refresh();
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}
function renderPiecePanel(el) {
  const c = MC() && MC().find(x => x.id === sel.mid); if (!c) { sel = null; return renderProjectPanel(el); }
  const d = SONGDUR[c.song];
  el.innerHTML = head(songShort(c.song), 'Drag the piece to move it, or up and down to switch rows. Drag its ends to trim, the white dots to fade, and the line up or down for volume. Drop songs from the Music tab onto either Music row.', '♪', 'mclip') +
    `<div class="sub">${fmt(c.start)} to ${fmt(c.start + c.len)}</div>
    ${field('Song', `<select data-mc="song">${songOptions(c.song, '(pick a song)')}</select>`)}
    ${field('Volume', slider('data-mc="vol"', c.vol ?? 1, 2))}
    ${field('Fade in', `<input type="number" step="0.1" min="0" data-mc="fin" value="${c.fin || 0}"> s`)}
    ${field('Fade out', `<input type="number" step="0.1" min="0" data-mc="fout" value="${c.fout || 0}"> s`)}
    <div class="pair"><button id="pEnd" title="Slides the song so its own ending lands right where this piece ends">End on the song's ending</button></div>` +
    sect('timing', 'Exact timing',
      field('Starts at', `<input type="number" step="0.1" min="0" data-mc="start" value="${c.start}"> s`) +
      field('How long', `<input type="number" step="0.1" min="0.5" data-mc="len" value="${c.len}"> s`) +
      field('Into the song', `<input type="number" step="0.1" min="0" data-mc="in" value="${c.in || 0}"> s${d ? ` <span class="note">of ${d.toFixed(1)}</span>` : ''}`)) +
    musicSect() + byClaude(c);
}
const songShort = n => (n || '').split('/').pop().replace(/\.[^.]+$/, '').replace(/[-_]?VideoHeroMusic\d+/, '').replace(/_/g, ' ');
function songOptions(cur, none) {
  const o = v => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(songShort(v))}</option>`;
  return `<option value="">${none}</option><optgroup label="Your music">${SONGS.library.map(o).join('')}</optgroup><optgroup label="Simple loops">${SONGS.loops.map(o).join('')}</optgroup>`;
}

/* ---------- undo / save ----------
   One undo list for you and Claude. Each step remembers who made it and what the video looked like
   before, so the History list can say "Claude shortened clip 4" or "You moved a photo". */
function snapshot() { return JSON.stringify({items: P.items, pieces: P.pieces || [], rows: P.rows || [], music: P.music, notes: P.notes, brief: P.brief, beat: P.beat}, (k, v) => k.startsWith('_') ? undefined : v); }
function pushUndo(who = 'you', tag = null) {
  const top = undo[undo.length - 1], now = snapshot();
  if (top && top.snap === now && !top.label) undo.pop();  // the last step turned out to change nothing
  undo.push({snap: snapshot(), who, tag, at: Date.now()}); if (undo.length > 200) undo.shift(); redo = []; renderHistory(); }
function restore(s) { const o = JSON.parse(s); P.items = o.items; P.pieces = o.pieces || []; P.rows = o.rows || []; P.music = o.music; P.notes = o.notes; P.brief = o.brief; if (o.beat) P.beat = o.beat; else delete P.beat; if (sel && sel.pid && !pieceById(sel.pid)) sel = null; refresh(); }
function doUndo() {
  if (!undo.length || locked()) return;
  const label = labelOf(undo.length - 1), e = undo.pop(); redo.push({...e, label, snap: snapshot()}); restore(e.snap);
  e.label = label;
  status('Undone: ' + e.label); renderHistory();
}
function doRedo() {
  if (!redo.length || locked()) return;
  const label = labelOf(redo.length - 1, redo), e = redo.pop(); undo.push({...e, label, snap: snapshot()}); restore(e.snap);
  e.label = label;
  status('Redone: ' + e.label); renderHistory();
}
function cleanJSON() { return JSON.stringify(P, (k, v) => k.startsWith('_') ? undefined : v); }
let baseP = null;  // the file as this window last saw it (to tell whose change is whose when both edit at once)
const myVersions = new Set();  // file versions this window loaded or saved itself (not someone else's change)
let saving = false;
async function save(keep) {
  clearTimeout(saveTimer); saveTimer = null;
  saving = true;
  try {
    const body = cleanJSON();
    const r = await fetch(`/api/project?name=${NAME}&keep=${keep ? 1 : 0}&base=${VERSION}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body});
    if (r.status === 409) {
      // Someone else changed the file a moment before this save: show theirs and put ours back on top.
      saving = false;
      await checkForChanges(true, JSON.parse(body));
      return;
    }
    if (r.ok) { VERSION = (await r.json()).version; myVersions.add(VERSION); baseP = JSON.parse(body); }
    if (r.ok && !keep && Date.now() - statusAt < 3000) return;
    status(r.ok ? (keep ? 'Saved a copy at ' + new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : 'Changes kept') : 'Save FAILED', r.ok && !keep);
  } finally { saving = false; }
}
function changed() { if (locked()) return; clearTimeout(saveTimer); saveTimer = setTimeout(() => save(false), 600); if (Date.now() - statusAt > 3000) status('Changes not saved yet…', true); }

/* ---------- live sharing: pick up changes made anywhere else (Claude in the editor box or in a chat) ---------- */
let pendingFrom = null;  // a newer file is waiting because you're in the middle of something
const busyHere = () => dragging || !$('#projModal').hidden || !$('#motionModal').hidden || !$('#srcModal').hidden || ($('#inspector').contains(document.activeElement) && document.activeElement.matches('input[type=text],input[type=number],textarea'));
let checking = false;
async function checkForChanges(force = false, mine = null) {
  if (!P || saving || (checking && !force)) return;
  checking = true;
  try { await checkNow(force, mine); } finally { checking = false; }
}
async function checkNow(force, mine) {
  let v;
  let vr;
  try { vr = await fetch('/api/version?name=' + NAME).then(r => r.json()); v = vr.version; } catch (e) { return; }
  if (!!vr.claude !== !!outsideBusy) await setOutside(vr.claude);
  // Director's own code changed (an update, or Claude changed the editor): reload at a quiet moment
  if (vr.code) { if (!CODE) CODE = vr.code; else if (vr.code !== CODE && !playing && !locked() && !busyHere() && !saveTimer) { status('Director was updated. Reloading…'); location.reload(); return; } }
  // this video's file was removed (say, a Tall copy put in the Trash): open the project's other video instead
  if (!v && VERSION && vr.project === OPEN_PROJECT) { status('This video was removed. Opening the other one…'); location.replace('/'); return; }
  // Claude (or another window) opened a different project: show that one
  if (OPEN_PROJECT && vr.project && vr.project !== OPEN_PROJECT) { status('Opening ' + vr.project + '…'); location.replace('/'); return; }
  if (!v || v === VERSION || (myVersions.has(v) && !force)) return;
  if (busyHere() && !force) { if (!pendingFrom) status('Claude changed the video. It will show as soon as you finish this.'); pendingFrom = v; return; }
  let proj;
  try { const r = await fetch('/api/project?name=' + NAME); if (!r.ok) return; proj = await r.json(); } catch (e) { return; }
  if (saving || !proj.project || proj.version === VERSION || (myVersions.has(proj.version) && !force)) return;
  pendingFrom = null;
  applyOutside(proj, mine || (saveTimer ? JSON.parse(cleanJSON()) : null));
}
// Three-way merge: a piece only you changed keeps your version; anything Claude changed keeps Claude's.
function mergeEdits(base, mine, theirs) {
  const J = v => JSON.stringify(v ?? null), pick = (b, m, t) => J(m) !== J(b) && J(t) === J(b) ? m : t;
  const out = {...theirs};
  new Set([...Object.keys(mine), ...Object.keys(theirs)]).forEach(k => { if (k !== 'items' && k !== 'pieces') { const v = pick(base[k], mine[k], theirs[k]); if (v === undefined) delete out[k]; else out[k] = v; } });
  // words and Over pieces: the same rule, one piece at a time
  const pm = new Map((mine.pieces || []).map(x => [x.id, x])), pt = new Map((theirs.pieces || []).map(x => [x.id, x])), pb = new Map((base.pieces || []).map(x => [x.id, x]));
  const pids = [...new Set([...pt.keys(), ...pm.keys()])].filter(id => !(pb.has(id) && (!pm.has(id) || !pt.has(id))));
  out.pieces = pids.map(id => pm.has(id) && pt.has(id) ? pick(pb.get(id), pm.get(id), pt.get(id)) : (pt.get(id) || pm.get(id)));
  const ids = p => p.items.map(x => x.id), M = new Map(mine.items.map(x => [x.id, x])), T = new Map(theirs.items.map(x => [x.id, x])), B = new Map(base.items.map(x => [x.id, x]));
  let order = J(ids(theirs)) === J(ids(base)) ? ids(mine) : ids(theirs);
  order = order.filter(id => !(B.has(id) && (!M.has(id) || !T.has(id))));   // removed by either of us
  const addNew = (src, other) => src.items.forEach((x, i) => {                // pieces added by either of us
    if (B.has(x.id) || order.includes(x.id)) return;
    const prev = src.items.slice(0, i).reverse().find(y => order.includes(y.id));
    order.splice(prev ? order.indexOf(prev.id) + 1 : 0, 0, x.id);
  });
  addNew(mine); addNew(theirs);
  out.items = order.map(id => M.has(id) && T.has(id) ? pick(B.get(id), M.get(id), T.get(id)) : (T.get(id) || M.get(id)));
  return out;
}
function applyOutside(proj, mine = null) {
  if (SAMPLE) { P.items = JSON.parse(SAMPLE.snap); endSample(false); }
  const before = snapshot(), beforeJ = J0(P);
  clearTimeout(saveTimer); saveTimer = null;
  VERSION = proj.version; myVersions.add(VERSION);
  const o = proj.project, fresh = JSON.parse(JSON.stringify(o));  // a clean copy before the editor adds its own timing notes
  const after = J0(o);
  P = o;
  if (P.music && P.music.song && !P.music.track) { P.music.track = P.music.song; delete P.music.song; }
  if (after !== beforeJ) {
    // While Claude works inside the editor box, its several saves become one undo step.
    const top = undo[undo.length - 1];
    if (claudeBusy && top && top.tag === claudeTurn) { /* same step */ }
    else {
      // name only what Claude did: compare the file as this window last saw it with Claude's version
      const label = !claudeBusy && baseP ? 'Claude ' + describe(J0(baseP), J0(fresh)) : undefined;
      undo.push({snap: before, who: 'claude', tag: claudeBusy ? claudeTurn : null, at: Date.now(), label}); if (undo.length > 200) undo.shift(); redo = [];
    }
  }
  if (sel && (!findItem(sel.id) || (sel.pid && !pieceById(sel.pid)))) sel = null;
  const tl = $('#timeline'), keepScroll = tl.scrollLeft;
  layout(); playhead = clamp(playhead, 0, Math.max(0, total - 0.001));
  renderTimeline(); renderInspector(); renderFrame(); markUsed(); loadMusic();
  tl.scrollLeft = keepScroll;
  renderHistory();
  if (after !== beforeJ) status(labelOf(undo.length - 1) + ' (Undo takes it back)');
  const base = baseP; baseP = fresh;
  if (mine && base) {
    // you changed something at the same moment: put your change back on top of Claude's
    const merged = mergeEdits(base, mine, JSON.parse(JSON.stringify(fresh)));
    if (J0(merged) !== J0(JSON.parse(snapshot()))) {
      pushUndo('you'); P.items = merged.items; P.pieces = merged.pieces || []; P.rows = merged.rows || []; P.music = merged.music; P.notes = merged.notes; P.brief = merged.brief; if (merged.beat) P.beat = merged.beat; else delete P.beat;
      if (sel && (!findItem(sel.id) || (sel.pid && !pieceById(sel.pid)))) sel = null;
      refresh(); renderInspector();
      status('You and Claude changed the video at the same moment. Both changes are kept.');
    } else if (J0(mine) !== J0(base)) status('Claude changed the same piece you did at the same moment, so Claude\'s version was kept');
  }
}
const J0 = p => JSON.stringify({items: p.items, pieces: p.pieces || [], rows: p.rows || [], music: p.music, notes: p.notes, brief: p.brief}, (k, v) => k.startsWith('_') ? undefined : v);
setInterval(() => { checkForChanges(); }, 1000);
addEventListener('focus', () => checkForChanges());
document.addEventListener('focusout', () => { if (pendingFrom) setTimeout(() => checkForChanges(), 50); });

/* ---------- describing a change in plain words ---------- */
const shortName = s => String(s || '').replace(/\.[^.]+$/, '');
function describe(beforeStr, afterStr) {
  let a, b;
  try { a = JSON.parse(beforeStr); b = JSON.parse(afterStr); } catch (e) { return 'changed the video'; }
  const A = new Map(a.items.map((x, i) => [x.id, {x, i}])), B = new Map(b.items.map((x, i) => [x.id, {x, i}]));
  const what = (x, i) => `${x.kind === 'photo' ? 'photo' : 'clip'} ${i + 1} (${shortName(x.src)})`;
  const out = [];
  a.items.forEach((x, i) => { if (!B.has(x.id)) out.push('removed ' + what(x, i)); });
  b.items.forEach((x, i) => { if (!A.has(x.id)) out.push('added ' + what(x, i)); });
  // moved: compare the order of the pieces both versions have
  const keptA = a.items.filter(x => B.has(x.id)).map(x => x.id), keptB = b.items.filter(x => A.has(x.id)).map(x => x.id);
  if (keptA.join() !== keptB.join()) {
    // the one piece that, taken out of both lists, makes them match again
    const one = keptB.find(id => keptA.filter(x => x !== id).join() === keptB.filter(x => x !== id).join());
    out.push(one ? 'moved ' + what(B.get(one).x, B.get(one).i) : 'changed the order');
  }
  const len = x => x.kind === 'clip' ? x.out - x.in : x.dur;
  const J = v => JSON.stringify(v ?? null);
  b.items.forEach((x, i) => {
    const p = A.get(x.id); if (!p) return; const y = p.x, nm = what(x, i);
    if (Math.abs(len(x) - len(y)) > 0.04) out.push((len(x) < len(y) ? 'shortened ' : 'lengthened ') + nm);
    else if (x.kind === 'clip' && (x.in !== y.in || x.out !== y.out)) out.push('picked a different part of ' + nm);
    if (x.src !== y.src) out.push('swapped ' + nm);
    if (J(x.motion) !== J(y.motion)) out.push('changed the movement on ' + nm);
    if ((x.volume ?? 1) !== (y.volume ?? 1)) out.push('changed the sound of ' + nm);
    if (J(x.live) !== J(y.live)) out.push((x.live ? 'turned on' : 'turned off') + ' the Live clip on ' + nm);
    if ((x.music ?? 1) !== (y.music ?? 1) || J(x.song) !== J(y.song) || J(x.song_vol) !== J(y.song_vol) || J(x.song_end) !== J(y.song_end)) out.push('changed the music at ' + nm);
    if ((x.fade_in || 0) !== (y.fade_in || 0) || (x.fade_out || 0) !== (y.fade_out || 0)) out.push('changed the fade on ' + nm);
    if (x.transition !== y.transition || x.trans_len !== y.trans_len) out.push('changed the transition after ' + nm);
    if (J(x.color) !== J(y.color)) out.push('changed the color of ' + nm);
  });
  // words and pictures on top (2.0 pieces); "start" only follows the clip it rides on, so it doesn't count
  const PA = new Map((a.pieces || []).map(p => [p.id, p])), PB = new Map((b.pieces || []).map(p => [p.id, p]));
  const on = p => { const i = b.items.findIndex(x => x.id === p.at); return i >= 0 ? ' on ' + what(b.items[i], i) : ''; };
  const same = (p, q) => J({...p, start: 0}) === J({...q, start: 0});
  (b.pieces || []).forEach(p => {
    const q = PA.get(p.id), w = rowKind(p.row) === 'words', fx = isFx(p) ? fxName(p).toLowerCase() : '';
    if (!q) return out.push((fx ? 'added a ' + fx : w ? 'added words' : 'added a picture on top') + on(p));
    if (fx && !same(p, q)) return out.push((J(p.moves) !== J(q.moves) ? 'changed how the ' + fx + ' moves' : J(p.pos) !== J(q.pos) ? 'moved the ' + fx + ' on the screen' : 'changed the ' + fx) + on(p));
    if (same(p, q)) return;
    if (w && (J(p.set) !== J(q.set) || p.what !== q.what)) out.push('changed the words' + on(p));
    else if (J(p.pos) !== J(q.pos)) out.push('moved words on the screen');
    else if (J(p.motion) !== J(q.motion)) out.push('changed a photo\'s movement' + on(p));
    else out.push((w ? 'moved words' : 'moved a picture on top') + on(p));
  });
  (a.pieces || []).forEach(q => { if (!PB.has(q.id)) out.push(isFx(q) ? 'removed a ' + fxName(q).toLowerCase() : rowKind(q.row) === 'words' ? 'removed words' : 'removed a picture on top'); });
  if (J(a.rows || []) !== J(b.rows || []) && !out.length) out.push('changed the rows');
  if (J(a.music) !== J(b.music)) out.push('changed the music');
  if ((a.notes || '') !== (b.notes || '')) out.push('changed the notes');
  const uniq = [...new Set(out)];
  if (!uniq.length) return 'made a change';
  return uniq.slice(0, 2).join(' and ') + (uniq.length > 2 ? ` (+${uniq.length - 2} more)` : '');
}
// label for undo step k: compare the video before it with the video after it
function labelOf(k, list = undo) {
  const e = list[k]; if (!e) return '';
  if (!e.label) {
    const after = list === undo ? (k + 1 < undo.length ? undo[k + 1].snap : snapshot()) : (k + 1 < redo.length ? redo[k + 1].snap : snapshot());
    const words = list === undo ? describe(e.snap, after) : describe(after, e.snap);
    const L = (e.who === 'claude' ? 'Claude ' : 'You ') + words;
    if (list === undo && k < undo.length - 1) e.label = L;  // older steps don't change any more
    return L;
  }
  return e.label;
}
function renderHistory() {
  const box = $('#histList'); if (!box || box.hidden) return;
  const t = ms => new Date(ms).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
  let h = '';
  for (let k = Math.max(0, redo.length - 10); k < redo.length; k++) h += `<button class="hrow undone" data-redo="${k}"><span>${esc(labelOf(k, redo))}</span><small>undone</small></button>`;
  if (redo.length) h += `<div class="hnow">▲ undone (click to bring back) · ▼ done</div>`;
  for (let k = undo.length - 1; k >= Math.max(0, undo.length - 25); k--) h += `<button class="hrow ${undo[k].who}" data-undo="${k}"><span>${esc(labelOf(k))}</span><small>${t(undo[k].at)}</small></button>`;
  if (!undo.length && !redo.length) h += '<div class="note">Nothing yet. Every change you or Claude make shows up here.</div>';
  box.innerHTML = `<div class="hhead"><b>History</b><span class="note">click a step to go back to just before it</span></div>${h}`;
}
function toggleHistory() { const b = $('#histList'); b.hidden = !b.hidden; renderHistory(); }
$('#histBtn').onclick = e => { e.stopPropagation(); toggleHistory(); };
$('#histList').addEventListener('click', e => {
  const r = e.target.closest('.hrow'); if (!r) return; e.stopPropagation();
  if (r.dataset.undo !== undefined) { const k = +r.dataset.undo; while (undo.length > k) { const n = undo.length; doUndo(); if (undo.length === n) break; } }
  else { const k = +r.dataset.redo; while (redo.length > k) { const n = redo.length; doRedo(); if (redo.length === n) break; } }
  renderHistory();
});
document.addEventListener('click', e => { if (!e.target.closest('#histList,#histBtn')) $('#histList').hidden = true; });

/* ---------- what you have open, written to work/state_<video>.json for Claude ---------- */
let stateTimer = null, lastState = '';
function scheduleState() { clearTimeout(stateTimer); stateTimer = setTimeout(sendState, playing ? 1500 : 400); }
function sendState() {
  if (!P) return;
  const desc = it => it && {id: it.id, number: P.items.indexOf(it) + 1, kind: it.kind, file: it.src, starts_at: r1(it._start), length: r1(it._dur)};
  const cur = itemAt(playhead), it = sel && findItem(sel.id), sp = sel && pieceById(sel.pid);
  const st = {
    video: NAME, about: chatContext(),
    red_line: r1(playhead), red_line_shown_as: fmt(playhead), playing,
    at_red_line: cur ? {...desc(cur), seconds_into_it: r1(playhead - cur._start)} : null,
    selected: it ? {what: sel.type === 'item' ? (it.kind === 'clip' ? 'video clip' : 'photo') : isFx(pieceById(sel.pid)) ? fxName(pieceById(sel.pid)).toLowerCase() + ' (piece ' + sel.pid + ')' : sel.type === 'over' ? 'photo on top of a clip' : sel.type === 'text' ? 'words on screen' : 'music',
      piece: desc(it), ...(sp ? {words_or_picture: {...sp, row_name: rowName(sp.row), starts_at: r1(sp._start)}} : {})} : null,
    words_and_pictures_here: PCS().filter(p => playhead >= p._start && playhead < p._start + p.len).map(p => `${p.id} on ${rowName(p.row)}: ${p.what}${p.set ? ' "' + [p.set.a, p.set.b].filter(Boolean).join(' / ').slice(0, 40) + '"' : ' ' + (p.src || '')}`),
    recent_changes: undo.slice(-10).map((e, j, arr) => labelOf(undo.length - arr.length + j)).reverse(),
    total_length: r1(total), pieces: P.items.length,
    screen: isSimple() ? 'simple (icon strip on the left, short timeline)' : 'full editor',
  };
  const s = JSON.stringify(st, (k, v) => k.startsWith('_') ? undefined : v);
  if (s === lastState) return; lastState = s;
  fetch('/api/state?name=' + NAME, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: s}).catch(() => {});
}
let statusAt = 0;  // when a message worth reading was shown; "Changes kept" waits a few seconds so it doesn't hide it
function status(t, quiet) { $('#status').textContent = t; if (!quiet) statusAt = Date.now(); }
function refresh() {
  layout(); renderTimeline(); renderInspector(); renderFrame(); markUsed(); changed(); renderHistory();
}
function commit(fn) { pushUndo(); fn(); refresh(); }

/* ---------- library ---------- */
// The help for each tab, behind the i button (2.0: no always-on hint lines)
const HINTS = {
  videos: 'Drag a video onto the timeline to add it. Double-click to watch the whole thing.',
  photos: 'Drag a photo onto the timeline. Drop it on the Over row to show it on top of a clip. LIVE means it has a moving Live Photo clip.',
  music: '<b>Music</b>: ▶ to listen. Drag a song onto a Music row where it should start, or click a spot on the Music row and press Use. Drop your own songs here to add them.',
};
const WAYS_IN = `<div><b>Ways to bring in your photos and videos</b></div><ul class="ways">
  <li><b>Ask Claude</b> (easiest). Say where they are, like "use the photos in my Lake Trip folder on the Desktop."</li>
  <li><b>Drag them in</b> from Finder or your desktop, right onto this shelf.</li>
  <li><b>Pick a folder.</b> <button class="link" data-pick-folder>Choose a folder…</button> Claude copies everything in it.</li>
  <li><b>Apple Photos.</b> Open the album in the Photos app, select the pictures (⌘A), and drag them onto this shelf.</li>
  <li><b>Google Photos.</b> Open the album at <a href="https://photos.google.com" target="_blank" rel="noopener">photos.google.com</a>, click ⋮ then Download all, unzip it, and drag the folder in (or ask Claude to use it).</li></ul>`;
// Where to get more (each site's own rules apply; the notes say what to watch for)
const LINKS = {
  videos: ['Find more free videos', 'Download a clip you like, then drag it in here.', [
    ['Pexels Videos', 'https://www.pexels.com/videos/', 'Free, no credit needed. Great family and nature clips.'],
    ['Pixabay Videos', 'https://pixabay.com/videos/', 'Free, no credit needed.'],
    ['Mixkit', 'https://mixkit.co/free-stock-video/', 'Free, polished short clips.'],
    ['Coverr', 'https://coverr.co/', 'Free clips made for backgrounds.']]],
  photos: ['Find more free photos', 'Download a photo you like, then drag it in here.', [
    ['Pexels', 'https://www.pexels.com/', 'Free, no credit needed.'],
    ['Unsplash', 'https://unsplash.com/', 'Free, beautiful photos.'],
    ['Pixabay', 'https://pixabay.com/images/', 'Free photos and drawings.'],
    ['Wikimedia Commons', 'https://commons.wikimedia.org/', 'Places, history and more. Check each license.']]],
  music: ['Find more free music', 'Download a song you like, then drag it into this list.', [
    ['Pixabay Music', 'https://pixabay.com/music/', 'Free, no credit needed. Try Acoustic, Folk and Cinematic.'],
    ['YouTube Audio Library', 'https://studio.youtube.com/channel/UC/music', 'Free with a YouTube sign-in. Some songs ask for credit.'],
    ['Uppbeat', 'https://uppbeat.io/', 'Polished songs. Free account, a few downloads a month.'],
    ['Free Music Archive', 'https://freemusicarchive.org/genre/Instrumental/', 'Real bands and players. Check each song\'s license.'],
    ['Musopen', 'https://musopen.org/music/', 'Real orchestras and pianists playing classical music.']]],
  sounds: ['Find more free sounds', 'Download a sound you like and drag it into Music; it goes on a music row. (The Sounds row holds the sounds that come with the app.)', [
    ['Pixabay sound effects', 'https://pixabay.com/sound-effects/', 'Huge free library. Some favorites:', [
      ['Whoosh', 'https://pixabay.com/sound-effects/film-special-effects-woosh-230554/'], ['Funny swish', 'https://pixabay.com/sound-effects/film-special-effects-funny-swish-101878/'],
      ['Boom', 'https://pixabay.com/sound-effects/film-special-effects-boom-impact-645942/'], ['Laugh track', 'https://pixabay.com/sound-effects/people-90s-sitcom-laugh-track-353985/'],
      ['Record scratch', 'https://pixabay.com/sound-effects/film-special-effects-record-scratch-108233/'], ['Crowd cheer', 'https://pixabay.com/sound-effects/people-crowd-cheer-and-applause-406644/'],
      ['Camera shutter', 'https://pixabay.com/sound-effects/technology-camera-shutter-6305/'], ['Ding', 'https://pixabay.com/sound-effects/film-special-effects-ding-101492/']]],
    ['Freesound', 'https://freesound.org/', 'Real recordings by people everywhere. Check each license.'],
    ['Mixkit', 'https://mixkit.co/free-sound-effects/', 'Free, clean sound effects.'],
    ['ZapSplat', 'https://www.zapsplat.com/', 'Free with an account.']]],
};
// "Find more free" is a small button beside + Add (2.2); its list of sites drops down under it and closes on a click anywhere else
let moreOpen = '';
function moreLinks(kind) {
  const L = LINKS[kind]; if (!L) return '';
  return `<details class="moreLinks"${moreOpen === kind ? ' open' : ''} data-more="${kind}"><summary title="${esc(L[0])}">Find more free ▾</summary><div class="mlBox"><small>${L[1]}</small>${L[2].map(([n, u, t, sub]) => `<div class="ml"><a href="${u}" target="_blank" rel="noopener"><span>${n} ↗</span><small>${t}</small></a>${sub ? `<span class="favs">${sub.map(([a, b]) => `<a href="${b}" target="_blank" rel="noopener">${a}</a>`).join('')}</span>` : ''}</div>`).join('')}</div></details>`;
}
function renderMore() {
  const kind = libTab === 'effects' ? (fxTab === 'sounds' ? 'sounds' : '') : libTab;
  const slot = $('#moreSlot'), html = moreLinks(kind);
  if (slot.dataset.kind !== kind) { slot.innerHTML = html; slot.dataset.kind = kind; }
}
$('#moreSlot').addEventListener('toggle', e => { const d = e.target; if (d.matches && d.matches('details.moreLinks')) moreOpen = d.open ? d.dataset.more : (moreOpen === d.dataset.more ? '' : moreOpen); }, true);
document.addEventListener('pointerdown', e => { const d = $('#moreSlot details[open]'); if (d && !e.target.closest('#moreSlot')) { d.open = false; moreOpen = ''; } }, true);
const libAudio = new Audio(); let libPlaying = null;
libAudio.onended = () => { libPlaying = null; renderLibrary(); };
function usedSongs() { return new Set(MC() ? MC().map(c => c.song) : songSpans().map(s => s.name)); }
function renderMusicLib(q) {
  const used = usedSongs(), grid = $('#libGrid');
  const feel = SONGS.feel || {};  // a few words per song from the song listener
  const list = SONGS.library.filter(n => !q || n.toLowerCase().includes(q) || (feel[n] || '').toLowerCase().includes(q));
  grid.innerHTML = (list.map(n => {
    const folder = n.includes('/') ? n.split('/').slice(0, -1).join(' / ') : 'Music for Videos';
    return `<div class="song${libPlaying === n ? ' playing' : ''}${used.has(n) ? ' inuse' : ''}" draggable="true" data-songname="${esc(n)}" title="${esc(n)}">
      <button class="mini" data-listen>${libPlaying === n ? '❚❚' : '▶'}</button>
      <div class="nm"><b>${esc(songShort(n))}</b>${feel[n] ? `<small class="feel">${esc(feel[n])}</small>` : ''}<small>${esc(folder)}</small></div>
      <button class="mini" data-usesong>Use</button></div>`;
  }).join('') || '<div class="note">No songs match.</div>');
}
// put a song in: where the music row was clicked, at the selected clip, or as the opening song
function useSong(name) {
  if (MC()) {
    const c = sel && sel.type === 'mclip' && MC().find(x => x.id === sel.mid);
    if (c) { commit(() => { c.song = name; }); loadMusic(); renderLibrary(); status('Song changed: ' + songShort(name)); }
    else addPiece(name, playhead, null);
    return;
  }
  commit(() => {
    P.music = P.music || {volume: 0.85, duck: true};
    let target = null;
    if (sel && sel.type === 'song') target = sel.owner ? findItem(sel.owner) : 'first';
    else if (sel) { const it = findItem(sel.id); target = !it || P.items.indexOf(it) === 0 ? 'first' : it; }
    else target = 'first';
    if (target === 'first') { P.music.track = name; delete P.music.song; delete P.music.track_vol; }
    else { target.song = name; delete target.song_vol; sel = {type: 'song', id: target.id, owner: target.id}; }
  });
  loadMusic(); renderLibrary(); status('Song changed: ' + songShort(name));
}
function renderLibrary() {
  const q = $('#search').value.trim().toLowerCase();
  $('#library').classList.toggle('fx', libTab === 'effects');
  $('#addBtn').textContent = '+ Add ' + ({videos: 'videos', photos: 'photos', music: 'music'}[libTab] || 'photos and videos');
  $('#libGrid').classList.toggle('music', libTab === 'music');
  renderInfo(); renderMore();
  if (libTab === 'effects') return renderEffects();
  if (libTab === 'music') return renderMusicLib(q);
  const list = (libTab === 'videos' ? LIB.videos : LIB.photos)
    .filter(x => !q || (x.name + ' ' + (x.when || '') + ' ' + (x.words || '')).toLowerCase().includes(q));
  const grid = $('#libGrid');
  grid.innerHTML = list.map(x => `<div class="lib${x.ok === false ? ' bad' : ''}" draggable="true" data-name="${esc(x.name)}" title="${esc(x.name + '  ' + (x.when || '') + (x.words ? '\n“' + x.words + '…”' : '') + (isPhoto(x.name) ? '\nDouble-click to add after the selected clip' : '\nDouble-click to watch the whole video'))}">
      <img loading="lazy" src="${thumbURL(x.name)}" alt="">${LIVE[x.name] ? '<span class="livetag">LIVE</span>' : ''}<div class="cap"><span>${esc(x.when || x.name)}</span><span>${x.dur ? fmtShort(x.dur) : ''}</span></div></div>`).join('');
  markUsed();
}
// The i button: how this tab works, and what to ask Claude
let infoOpen = false;
function renderInfo() {
  const p = $('#infoPop'); $('#infoBtn').classList.toggle('on', infoOpen);
  if (!infoOpen) { p.hidden = true; return; }
  if (libTab === 'effects') {
    const k = FX_KINDS.find(x => x.id === fxTab);
    p.innerHTML = `<div>${k.hint}</div><button class="askHint" data-ask="${esc(k.ask)}">Or just ask Claude: <b>"${esc(k.ask)}"</b></button>`;
  } else p.innerHTML = libTab === 'music' ? `<div>${HINTS.music}</div><button class="askHint" data-ask="find a happy song for this video">Or just ask Claude: <b>"find a happy song for this video"</b></button>`
    : `<div>${HINTS[libTab]}</div><div style="margin-top:8px">${WAYS_IN}</div>`;
  p.hidden = false;
}
$('#infoBtn').onclick = () => { infoOpen = !infoOpen; renderInfo(); };
$('#infoPop').addEventListener('click', e => {
  const a = e.target.closest('[data-ask]'); if (a) { $('#chatIn').value = a.dataset.ask; syncPh(); $('#chatIn').focus(); return; }
  if (e.target.closest('[data-pick-folder]')) pickFolder();
});
$('#addBtn').onclick = () => $('#fileIn').click();
$('#wideBtn').onclick = () => {
  const on = document.body.classList.toggle('wideShelf'); $('#wideBtn').classList.toggle('on', on);
  $('#wideBtn').title = on ? 'Make the shelf narrower' : 'Make the shelf wider';
  try { localStorage.setItem('wideShelf', on ? '1' : ''); } catch (e) {}
};
try { if (localStorage.getItem('wideShelf')) { document.body.classList.add('wideShelf'); $('#wideBtn').classList.add('on'); } } catch (e) {}

/* ---------- Effects tab (2.0): every kind of effect, in one place ----------
   Built so far: Movements (photo moves), Words (titles and cards), Transitions. Drag one onto a clip to use it.
   The other kinds (soon: true) stay hidden until they work; they arrive in later 2.0 steps. */
const FX_KINDS = [
  {id: 'moves', ic: '↗', name: 'Movements', hint: 'A slow move across a photo. Drag one onto a photo on the timeline.', ask: 'give every photo a gentle zoom'},
  {id: 'words', ic: 'Aa', name: 'Words', hint: 'Titles and cards over your video. Drag one onto a clip on the timeline (on the Main or Words row) where it should show.', ask: 'add a title that says Our Summer'},
  {id: 'captions', ic: '❝', name: 'Captions', hint: 'Words that follow what people say. Drag a style onto a clip with talking: it listens and adds the words, timed to the voice.', ask: 'add captions to the talking parts'},
  {id: 'lower', ic: '▭', name: 'Name bars', hint: 'Name bars (lower thirds) that come in under someone. Drag one onto a clip where they show up.', ask: 'put a name bar on Grandma when she talks'},
  {id: 'marks', ic: '✎', name: 'Marks', hint: 'Hand-drawn arrows, circles, underlines and boxes that draw themselves on. Drag one onto an Over row, then drag it on the picture to point at things.', ask: 'circle the dog'},
  {id: 'shapes', ic: '●', name: 'Shapes', hint: 'Number badges, check marks, callouts, countdowns. Drag one onto an Over row.', ask: 'add a big number 1 badge'},
  {id: 'maps', ic: '⌖', name: 'Maps', hint: 'A route on a real map, a flight, or a pin drop. Drag one onto the Over row, then type the places in the side panel.', ask: 'show a map from Atlanta to Gulf Shores'},
  {id: 'overall', ic: '❄', name: 'Over all', hint: 'Looks over the picture: snow, film grain, light leaks, a vignette, confetti. Drag one onto the Over row, then use Cover the whole video if you want it everywhere.', ask: 'add soft snow over the whole video'},
  {id: 'sounds', ic: '🔊', name: 'Sounds', hint: 'Whooshes, pops, clicks and more on their own Sounds row. Click one to hear it; drag it onto the timeline and its main moment lands right there.', ask: 'add a whoosh when the title comes in'},
  {id: 'trans', ic: '⧓', name: 'Transitions', hint: 'How one piece changes into the next. Drag one onto a clip: it goes on the change after that clip.', ask: 'put a crossfade between every photo'},
  {id: 'tricks', ic: '◎', name: 'Photo tricks', hint: 'A quick punch in, or a freeze frame. Drag one onto a photo or clip right where it should happen. (Polaroid and photo drops come later.)', ask: 'punch in when he laughs'},
];
let fxTab = 'words';
const MOVE_NAMES = [['in', 'Zoom in'], ['out', 'Pull back'], ['right', 'Slide right'], ['left', 'Slide left'], ['up', 'Tilt up'], ['closer', 'Zoom in, stay still'], ['still', 'No movement']];
const WORD_KINDS = () => [['caption', 'Caption', 'New caption'], ['banner', 'Section banner', 'NEW SECTION'], ['title', 'Title card', 'BIG TITLE'], ['next', 'Up next card', 'PART 2'],
  ...Object.entries(window.TITLE_STYLES || {}).map(([v, st]) => ['anim:' + v, st.label.replace(/\s*\(.*\)$/, ''), (st.defaults[1] || st.defaults[0] || '').slice(0, 18)])];
function renderEffects() {
  $('#gtabs').innerHTML = FX_KINDS.filter(k => !k.soon).map(k => `<button data-gtab="${k.id}" class="${k.id === fxTab ? 'on' : ''}${k.soon ? ' soon' : ''}"><i>${k.ic}</i>${k.name}</button>`).join('');
  const k = FX_KINDS.find(x => x.id === fxTab), g = $('#libGrid'), pic = '';  // tiles show Director's own sample scene (style.css), never a picture from the person's project
  const tileHTML = (fx, name, inner, sub = '') => `<div class="fxt" draggable="true" data-fx="${esc(fx)}" title="Drag onto a clip on the timeline"><div class="fpv"${pic ? ` style="background-image:url('${pic}')"` : ''}>${inner}</div><div class="fname">${esc(name)}${sub ? `<small>${esc(sub)}</small>` : ''}</div></div>`;
  let h = '';
  const fxGroup = grp => { let out = '', last = ''; Object.values(window.FX_KINDS || {}).filter(x => x.group === grp).forEach(x => { if (x.sub !== last) { out += `<div class="fxHead">${esc(x.sub)}</div>`; last = x.sub; } out += tileHTML('fx:' + x.id, x.label, `<div class="fxmini" data-k="${x.id}"></div>`); }); return out; };
  if (k.id === 'words') h = '<div class="fxHead">Simple words</div>' + WORD_KINDS().map(([v, n, sample]) => tileHTML('words:' + v, n, `<span>${esc(sample)}</span>`)).join('') + fxGroup('words');
  else if (k.id === 'marks' || k.id === 'shapes' || k.id === 'captions' || k.id === 'lower' || k.id === 'overall' || k.id === 'maps') h = fxGroup(k.id);
  else if (k.id === 'moves') h = '<div class="fxHead">Slow moves across a photo</div>' + MOVE_NAMES.map(([v, n]) => tileHTML('moves:' + v, n, '', 'On a photo')).join('') +
    '<div class="fxHead">Movements for words, marks, shapes, or a whole photo or clip</div>' + (window.FX_MOVES || []).map(m => tileHTML('fxmove:' + m.id, m.label, '<span>Aa</span>', m.when === 'in' ? 'Coming in' : m.when === 'out' ? 'Going out' : 'All along')).join('');
  else if (k.id === 'tricks') h = '<div class="fxHead">On a photo or clip</div>' + tileHTML('trick:punch', 'Punch in', '<span>⊕</span>', 'At a moment') +
    tileHTML('trick:freeze', 'Freeze frame', '<span>❄</span>', 'On a clip') +
    `<div class="fxSoon">Polaroid and photo drops come in a later 2.0 step.</div>`;
  else if (k.id === 'trans') h = TRANS_KINDS.map(k => { const v = Object.values(k.v)[0]; return tileHTML('trans:' + v, k.label, `<span>${esc((TRANS_TAG[v] || '|').replace(/^[←→↑↓◐] /, ''))}</span>`); }).join('');
  else if (k.id === 'sounds') { let last = ''; SOUNDS.forEach(x => { if (x.group !== last) { h += `<div class="fxHead">${esc(x.group)}</div>`; last = x.group; } h += tileHTML('sound:' + x.file, x.label, '<span>🔊</span>', x.dur.toFixed(1) + ' s'); }); }
  else h = `<div class="fxSoon"><b>${esc(k.name)}</b> come in a later 2.0 step. ${esc(k.hint)}</div>`;
  g.innerHTML = h;
  // the new kinds show a real little picture of themselves (drawn by the engine, a moment in)
  if (k.id === 'maps' && !mapsIn && window.mapsReady) mapsReady().then(() => { mapsIn = true; if (fxTab === 'maps') renderEffects(); });
  g.querySelectorAll('.fxmini').forEach(el => {
    const kd = FXK(el.dataset.k), w = el.parentElement.clientWidth || 120;
    // drawn on a small frame, so the little picture shows the piece big enough to see
    el.style.transform = `scale(${w / 1000})`;
    const pose = buildFx(el, {what: kd.id, len: kd.len}, 1000, 625); if (pose) pose(kd.len * 0.6);
  });
}
$('#gtabs').addEventListener('click', e => { const b = e.target.closest('[data-gtab]'); if (!b) return; fxTab = b.dataset.gtab; renderLibrary(); });
$('#libGrid').addEventListener('click', e => { const t = e.target.closest('.fxt'); if (!t) return; if (t.dataset.fx.startsWith('sound:')) return previewSound(t.dataset.fx.slice(6)); playSample(t.dataset.fx, t); });
$('#libGrid').addEventListener('dragstart', e => { const t = e.target.closest && e.target.closest('.fxt'); if (t) { endSample(); e.dataTransfer.setData('text/plain', 'fx:' + t.dataset.fx); e.dataTransfer.effectAllowed = 'copy'; } });
/* Effect samples (2.0): click an effect on the shelf and it plays on the picture, on what's at the red line
   (a movement on the nearest photo, a transition into the next piece). Nothing is saved: the video goes back
   the moment the sample ends, you click anywhere, or Claude changes the video. */
function playSample(fx, tile) {
  endSample();
  const kind = fx.split(':')[0], v = fx.slice(kind.length + 1);
  let it = itemAt(clamp(playhead, 0, Math.max(0, total - 0.01)));
  if (!it) return status('Add a photo or video first, then click an effect to see it');
  const S = {snap: JSON.stringify(P.items), playhead, sel, tile};
  let from, len;
  if (kind === 'words') {
    const w = wordsFor(it, v); from = playhead; len = w.len;
    S.words = {id: 'sample', row: 'words', ...w, _start: from};
  } else if (kind === 'fx') {
    const w = fxFor(v); from = playhead; len = w.len;
    S.words = {id: 'sample', row: FXK(v).row, ...w, _start: from};
  } else if (kind === 'fxmove') {
    // on the words, mark or shape you picked (or some sample words), with just this movement
    const m = (window.FX_MOVES || []).find(x => x.id === v), on = sel && pieceById(sel.pid);
    const onIt = !on && sel && sel.type === 'item' && findItem(sel.id);
    if (onIt && ITEM_MOVES.some(x => x.id === v)) {  // a photo or clip is picked: show it on the whole picture
      onIt.moves = [{...FX_MOVE_DEF, what: v, when: m.when}]; layout();
      from = m.when === 'out' ? Math.max(onIt._start, onIt._start + onIt._dur - 1.6) : onIt._start; len = Math.min(onIt._dur, 3);
      SAMPLE = S; S.end = Math.min(total, from + len); tile.classList.add('playing');
      $('#sampleTag').innerHTML = `<b>Sample: ${esc(m.label)}</b><span>Drag it onto the timeline to use it</span><button title="Stop the sample">✕</button>`;
      $('#sampleTag').hidden = false; seek(from, true); if (!playing) togglePlay(true); return;
    }
    const base = isFx(on) ? on : {what: 'bigword', row: 'words', set: {a: 'Hello!'}, len: 2.5};
    from = playhead; len = Math.max(2, Math.min(base.len, 4));
    S.words = {...JSON.parse(JSON.stringify(base)), id: 'sample', len, moves: [{...FX_MOVE_DEF, what: v, when: m.when}], _start: from};
    if (isFx(on)) S.hide = on.id;
  } else if (kind === 'trick' && v === 'freeze') {
    if (it.kind !== 'clip') it = P.items.find(x => x.kind === 'clip' && x._start >= it._start) || P.items.find(x => x.kind === 'clip');
    if (!it) return status('Freeze frame goes on a video clip. Add a clip to see one.');
    const fz = addFreeze(it, clamp(playhead - it._start, 0, it._dur)); layout();
    from = Math.max(0, fz._start - 1.2); len = fz.dur + 2.2;
  } else if (kind === 'trick') {
    const at = r1(clamp(playhead - it._start, 0, Math.max(0, it._dur - 1.2)));
    it.moves = [...(it.moves || []), {what: 'punch', when: 'at', at, len: 0.8, close: 1.35, quick: 0.12}];
    from = Math.max(it._start, it._start + at - 0.5); len = 2;
  } else if (kind === 'moves') {
    if (it.kind !== 'photo') it = P.items.find(x => x.kind === 'photo' && x._start >= it._start) || [...P.items].reverse().find(x => x.kind === 'photo');
    if (!it) return status('Movements go on photos. Add a photo to see one.');
    it.motion = MOVES[v](); from = it._start; len = Math.min(it._dur, 4);
  } else if (kind === 'trans') {
    let i = P.items.indexOf(it); if (i === P.items.length - 1) i--;
    if (i < 0) return status('A transition goes between two pieces. Add another one to see it.');
    it = P.items[i]; it.transition = v; it.trans_len = it.trans_len || 0.5; layout();
    from = Math.max(it._start, it._start + it._dur - it._x - 1.2); len = 2.4 + it._x;
  } else return;
  SAMPLE = S; layout(); S.end = Math.min(total, from + len);
  tile.classList.add('playing');
  const name = (tile.querySelector('.fname').firstChild || {}).textContent || 'effect';
  $('#sampleTag').innerHTML = `<b>Sample: ${esc(name)}</b><span>Drag it onto the timeline to use it</span><button title="Stop the sample">✕</button>`;
  $('#sampleTag').hidden = false;
  seek(from, true); if (!playing) togglePlay(true);
}
function endSample(putBack = true) {
  if (!SAMPLE) return; const S = SAMPLE; SAMPLE = null;
  S.tile.classList.remove('playing'); $('#sampleTag').hidden = true;
  if (!putBack) return;
  if (playing) togglePlay(false);
  P.items = JSON.parse(S.snap); sel = S.sel; layout();
  renderTimeline(); seek(S.playhead, true);
}
// a click anywhere but the effect tiles stops the sample (and puts the video back) before doing what it does
addEventListener('pointerdown', e => { if (SAMPLE && !e.target.closest('.fxt')) endSample(); }, true);
addEventListener('keydown', () => endSample(), true);
// An effect dropped on the timeline at time t (row: 'main', 'over' or 'text')
function dropEffect(fx, t, row) {
  const [kind, v] = fx.split(':'), rest = fx.slice(kind.length + 1), it = itemAt(clamp(t, 0, Math.max(0, total - 0.01)));
  if (!it) return status('Drop it on a clip');
  if (kind === 'moves') {
    if (it.kind !== 'photo') return status('Movements go on photos for now. Drop it on a photo.');
    commit(() => { it.motion = MOVES[v](); sel = {type: 'item', id: it.id}; });
    seek(it._start + 0.01); return status('Movement: ' + MOVE_NAMES.find(m => m[0] === v)[1]);
  }
  if (kind === 'trans') {
    if (P.items.indexOf(it) === P.items.length - 1 && v !== 'cut') return status('That\'s the last clip. Drop the transition on the clip before the change.');
    commit(() => { it.transition = v; delete it.trans_color; it.trans_len = it.trans_len || 0.5; sel = {type: 'item', id: it.id}; });
    seek(Math.max(0, it._start + it._dur - 1)); return status('Transition: ' + transKind(v).label + (Object.keys(transKind(v).v).length > 1 ? '. Pick its direction in the side panel.' : transKind(v).id === 'dip' ? '. Pick its color in the side panel.' : ''));
  }
  if (kind === 'fx') return addFx(it, rest, t, row);
  if (kind === 'sound') return addSound(rest, t, row);
  if (kind === 'trick' && v === 'freeze') {  // a freeze frame, right where it was dropped
    if (it.kind !== 'clip') return status('Freeze frame goes on a video clip. Drop it on a clip.');
    let fz; commit(() => { fz = addFreeze(it, t - it._start); sel = {type: 'item', id: fz.id}; });
    seek(Math.max(0, fz._start - 1), true); if (!playing) togglePlay(true);
    return status('Freeze frame: it holds this picture for 2 s while the music keeps playing. Change it in the side panel.');
  }
  if (kind === 'trick') {  // Punch in, right where it was dropped
    const at = r1(clamp(t - it._start, 0, Math.max(0, it._dur - 0.5)));
    commit(() => { it.moves = [...(it.moves || []), {what: 'punch', when: 'at', at, len: 1, close: 1.35, quick: 0.12}]; sel = {type: 'item', id: it.id}; SECT.imoves = true; });
    seek(Math.max(it._start, it._start + at - 0.5), true); if (!playing) togglePlay(true);
    return status('Punch in at ' + at.toFixed(1) + ' s into this ' + (it.kind === 'clip' ? 'clip' : 'photo') + '. Aim it in the side panel.');
  }
  if (kind === 'fxmove') {  // a movement onto words, a mark or a shape: the one at that spot (on that row, if it was dropped on one)
    const at = PCS().filter(p => isFx(p) && t >= p._start - 0.05 && t < p._start + p.len + 0.05);
    const p = row === 'main' ? null : at.find(x => x.row === row) || at.find(x => rowKind(x.row) === rowKind(row)) || at[0];
    const m = (window.FX_MOVES || []).find(x => x.id === rest);
    if (!p) {  // on the main row (or where there are no words): it moves the whole photo or clip
      if (!ITEM_MOVES.some(x => x.id === rest)) return status(`${m.label} is for words, marks and shapes. Drop it on one of those.`);
      commit(() => { it.moves = [...(it.moves || []).filter(x => x.when !== m.when || m.when === 'all'), {what: rest, when: m.when, len: 0.6}]; sel = {type: 'item', id: it.id}; });
      seekMove({start: it._start, len: it._dur}, m); if (!playing) togglePlay(true);
      return status(`${m.label} on the whole ${it.kind === 'clip' ? 'clip' : 'photo'}`);
    }
    commit(() => { p.moves = [...fxMoves(p).filter(x => x.when !== m.when || m.when === 'all'), {what: rest, when: m.when, len: 0.6}]; sel = {type: isWords(p) ? 'text' : 'over', pid: p.id, id: p.at}; });
    seek(m.when === 'out' ? Math.max(p._start, p._start + p.len - 1.2) : p._start + 0.01, true); if (!playing) togglePlay(true);
    return status(`${m.label} on ${fxName(p)}`);
  }
  // words: on a Words row they start right there; dropped on a clip (Main or Over) they cover that clip
  if (kind === 'words') addWords(it, rest, t, rowKind(row) === 'words' ? row : 'words', rowKind(row) !== 'words');
}
function markUsed() {
  const used = new Set();
  P.items.forEach(it => used.add(it.src)); PCS().forEach(p => { if (p.src) used.add(p.src); });
  document.querySelectorAll('.lib').forEach(el => el.classList.toggle('used', used.has(el.dataset.name)));
}
function makeItem(name) {
  const common = {id: newId(), fade_in: 0, fade_out: 0, transition: 'cut', trans_len: 0.5, volume: 1, music: 1};
  if (isPhoto(name)) return {...common, kind: 'photo', src: name, motion: MOVES.in(), ...(liveFits(name) ? {live: true, dur: liveLen(name)} : {dur: 3.5})};
  const d = VDUR[name] || 10;
  return {...common, kind: 'clip', src: name, in: 0, out: r1(Math.min(d, 15))};
}

/* ---------- timeline ---------- */
// Sound waves (2026-12-03): see where the talking and the quiet are, on clips and in the whole-video viewer
const WAVES = {}, waveAsked = {};
function wave(src) {
  if (WAVES[src]) return WAVES[src];
  if (!waveAsked[src]) {
    waveAsked[src] = true;
    fetch('/api/wave?src=' + encodeURIComponent(src)).then(r => r.json()).then(d => {
      WAVES[src] = d; drawWaves(); if (!$('#srcModal').hidden && sCtx.name === src) drawSrcWave();
    }).catch(() => { waveAsked[src] = false; });
  }
  return null;
}
function paintWave(cv, w, a, b, gain) {
  const W = cv.width = Math.max(1, Math.round(cv.clientWidth * devicePixelRatio)), H = cv.height = Math.max(1, Math.round(cv.clientHeight * devicePixelRatio));
  const g = cv.getContext('2d'), p = w.peaks, r = w.rate;
  g.clearRect(0, 0, W, H); g.fillStyle = cv.dataset.color || 'rgba(120,215,255,.9)';
  for (let x = 0; x < W; x++) {
    const i0 = Math.floor((a + (b - a) * x / W) * r), i1 = Math.floor((a + (b - a) * (x + 1) / W) * r);
    let m = 0; for (let i = i0; i <= i1 && i < p.length; i++) if (p[i] > m) m = p[i];
    const h = Math.max(m ? 1 : 0, Math.min(H, m / 255 * H * gain)); g.fillRect(x, (H - h) / 2, 1, h);
  }
}
function drawWaves() {
  document.querySelectorAll('#rowSound canvas.wave').forEach(cv => { const w = wave(cv.dataset.src); if (w) paintWave(cv, w, +cv.dataset.a, +cv.dataset.b, +cv.dataset.g); });
}
function drawSrcWave() {
  const w = wave(sCtx.name), cv = $('#sWave'); if (!w || !cv) return;
  paintWave(cv, w, 0, sCtx.d, 1);
}
function renderTimeline() {
  showStartSteps();
  const inner = $('#tlInner');
  inner.style.width = (total * pps + 600) + 'px';
  // ruler
  const step = pps > 40 ? 1 : pps > 15 ? 5 : pps > 6 ? 10 : 30;
  let h = '';
  for (let t = 0; t <= total + 60; t += step) h += `<div class="tick" style="left:${t * pps}px">${fmtShort(t)}</div>`;
  $('#ruler').innerHTML = h;
  // main
  let m = '', o = '', w = '', mu = '', snd = '';
  P.items.forEach((it, i) => {
    const L = it._start * pps, W = Math.max(6, it._dur * pps);
    const s = sel && sel.type === 'item' && sel.id === it.id;
    const fi = effFadeIn(i), fo = effFadeOut(i);
    const trans = TRANS_TAG[it.transition] || '';
    m += `<div class="blk ${it.kind}${s ? ' sel' : ''}${glow.has(it.id) ? ' glow' : ''}" data-id="${it.id}" data-role="item" style="left:${L}px;width:${W}px;background-image:url('${thumbURL(it.src)}')">
      ${fi ? `<div class="fadeTri" style="left:0;width:${fi * pps}px"></div>` : ''}${fo ? `<div class="fadeTri out" style="right:0;width:${fo * pps}px"></div>` : ''}
      <div class="lbl">${it.freeze ? '❄ Freeze' : esc(it.src.replace(/\.[^.]+$/, ''))} · ${it._dur.toFixed(1)}s</div>${trans ? `<div class="tx">${trans}</div>` : ''}
      <div class="h l" data-edge="l"></div><div class="h r" data-edge="r"></div>
      <div class="fh l" data-fade="in" title="Drag right to fade in from black" style="left:${Math.max(0, (it.fade_in || 0) * pps - 6)}px"></div><div class="fh r" data-fade="out" title="Drag left to fade out to black" style="right:${Math.max(0, (it.fade_out || 0) * pps - 6)}px"></div></div>`;
    if (it.kind === 'clip') snd += `<canvas class="wave" style="left:${L}px;width:${W - 1}px;height:30px" data-src="${esc(it.src)}" data-a="${it.in}" data-b="${it.out}" data-g="${Math.min(1.6, it.volume ?? 1)}"></canvas>`;
    const lvl = musicLevel(it);
    if (i === 0) songSpans().forEach(sp => {
      const on = sel && sel.type === 'song' && (sel.owner || null) === (sp.owner ? sp.owner.id : null);
      mu += `<div class="songspan${on ? ' sel' : ''}" style="left:${sp.start * pps}px;width:${Math.max(4, (sp.end - sp.start) * pps - 2)}px"></div>`;
    });
    mu += `<div class="lvl" title="Music ${Math.round(lvl * 100)}% (click to change)" style="left:${L}px;width:${W - 1}px;height:${Math.max(2, lvl * 34)}px"></div>`;
    const first = P.music && (P.music.track || P.music.song);
    if ((i === 0 && first) || (it.song && i > 0)) mu += `<div class="songlbl" style="left:${L}px">♪ ${esc(songShort(i === 0 ? (it.song || first) : it.song))}</div>`;
  });
  let mu2 = '';
  if (MC()) { mu = ''; MC().forEach(c => { if (c.row) mu2 += pieceHTML(c); else mu += pieceHTML(c); }); }
  // words and pictures on top, each on its own row (Words, Words 2..., Over, Over 2...)
  renderRows();
  const byRow = {};
  PCS().forEach(p => {
    const ss = sel && sel.pid === p.id, g = glow.has(p.id) ? ' glow' : '', st = `left:${p._start * pps}px;width:${Math.max(6, p.len * pps)}px`;
    const ends = '<div class="h l" data-edge="l"></div><div class="h r" data-edge="r"></div>';
    if (isSound(p)) {
      const S = soundInfo(p.sound), hx = (S.hit - (p.in || 0)) * pps;
      byRow[p.row] = (byRow[p.row] || '') + `<div class="blk sfx${ss ? ' sel' : ''}${g}" data-pid="${p.id}" data-id="${p.at}" data-role="sound" style="${st}">${hx >= 0 && hx < p.len * pps ? `<i class="hit" style="left:${hx}px"></i>` : ''}<div class="lbl">🔊 ${esc(S.label)}</div>${ends}</div>`;
      return;
    }
    byRow[p.row] = (byRow[p.row] || '') + (isFx(p)
      ? `<div class="blk ${isWords(p) ? 'word' : 'over'} fxb${ss ? ' sel' : ''}${g}" data-pid="${p.id}" data-id="${p.at}" data-role="${isWords(p) ? 'text' : 'over'}" style="${st}"><div class="lbl"><i>${FX_ICON[FXK(p.what).group]}</i> ${esc((p.set || {}).a || fxName(p))}</div>${ends}</div>`
      : isWords(p)
      ? `<div class="blk word${ss ? ' sel' : ''}${g}" data-pid="${p.id}" data-id="${p.at}" data-role="text" style="${st}"><div class="lbl">${esc((p.set || {}).a)}${(p.set || {}).b ? ' · ' + esc(p.set.b) : ''}</div>${ends}</div>`
      : `<div class="blk over${ss ? ' sel' : ''}${g}" data-pid="${p.id}" data-id="${p.at}" data-role="over" style="${st};background-image:url('${thumbURL(p.src)}')"><div class="lbl">${esc(p.src)}</div>${ends}</div>`);
  });
  document.querySelectorAll('#tlInner .row[data-row]').forEach(r => { if (r.dataset.row !== 'main') r.innerHTML = byRow[r.dataset.row] || ''; });
  document.querySelectorAll('#rowLabels .rowDel').forEach(b => { b.hidden = !!byRow[b.dataset.delrow]; });
  $('#rowMain').innerHTML = m; $('#rowMusic').innerHTML = mu; $('#rowMusic2').innerHTML = mu2; $('#rowSound').innerHTML = snd;
  drawWaves(); drawMusicWaves(); drawBeats(); placePlayhead();
}
// How loud the music is during one piece. The finished video uses this same rule.
function spanAt(t) { let c = null; songSpans().forEach(s => { if (s.start <= t + 1e-6) c = s; }); return c; }
const talks = it => it.kind === 'clip' && (it.volume ?? 1) > 0;
function musicLevel(it) {
  if (!P.music || !(MC() || P.music.track || P.music.song)) return 0;
  const sp = MC() ? null : spanAt(it._start);
  const under = P.music.duck ? (P.music.under ?? 0.3) : 1;
  return clamp((P.music.volume ?? 0.85) * (sp ? sp.vol : 1) * (it.music ?? 1) * (talks(it) ? under : 1), 0, 2);
}
function placePlayhead() {
  scheduleState();
  $('#playhead').style.left = (playhead * pps) + 'px'; placePins();
  $('#timecode').textContent = `${fmt(playhead)} / ${fmtShort(total)}`;
}
function keepPlayheadVisible() {
  const tl = $('#timeline'), x = playhead * pps;
  if (x < tl.scrollLeft + 40 || x > tl.scrollLeft + tl.clientWidth - 80) tl.scrollLeft = Math.max(0, x - tl.clientWidth / 3);
}
const tlX = e => e.clientX - $('#tlInner').getBoundingClientRect().left;

// scrub on ruler / empty space
function scrubStart(e) {
  if (e.target.closest('.blk')) return;
  if (!MC() && e.target.closest('#rowMusic') && P.music && (P.music.track || P.music.song)) {
    const t = clamp(tlX(e) / pps, 0, total), it = itemAt(t), sp = spanAt(t);
    if (it) { sel = {type: 'song', id: it.id, owner: sp && sp.owner ? sp.owner.id : null}; renderTimeline(); renderInspector(); }
  }
  const move = ev => { seek(clamp(tlX(ev) / pps, 0, total)); };
  move(e);
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}
/* Extra rows (2.0): Words 2, Over 2... sit above their first row, the higher numbers higher up.
   The + on the Words and Over labels adds one; an empty extra row shows an ✕ to take it away. */
function renderRows() {
  const want = xrows().slice().sort().join();
  if (renderRows.last === want) return; renderRows.last = want;
  document.querySelectorAll('.xrow').forEach(e => e.remove());
  for (const kind of ['words', 'over', 'sfx']) {
    const down = kind === 'sfx';  // Sounds 2 goes under Sounds; Words 2 and Over 2 go above theirs
    let top = $(kind === 'words' ? '#rowText' : kind === 'over' ? '#rowOver' : '#rowSfx'), lab = document.querySelector(`#rowLabels [data-rl="${kind}"]`);
    rowsOf(kind).slice(1).forEach(r => {
      const d = document.createElement('div'); d.className = 'row xrow'; d.dataset.row = r; top[down ? 'after' : 'before'](d); top = d; wireRow(d);
      const l = document.createElement('div'); l.className = 'rl xrow'; l.dataset.rl = r;
      l.innerHTML = `<i class="dotc" style="background:var(--${kind})"></i>${rowName(r)}<button class="rowDel" data-delrow="${r}" title="Take away this empty row">✕</button>`;
      lab[down ? 'after' : 'before'](l); lab = l;
    });
  }
}
$('#rowLabels').addEventListener('click', e => {
  const a = e.target.closest('[data-addrow]'), d = e.target.closest('[data-delrow]');
  if (a) { const kind = a.dataset.addrow; commit(() => { xrows().push(kind + (Math.max(...rowsOf(kind).map(rowNum)) + 1)); }); status(`Added ${rowName(rowsOf(kind).slice(-1)[0])}. Drag words or pictures up onto it.`); }
  if (d) {
    const r = d.dataset.delrow; if (PCS().some(p => p.row === r)) return status('Move what\'s on this row first');
    commit(() => {  // the rows above it move down one, so there's never a gap
      const kind = rowKind(r), n = rowNum(r);
      P.rows = xrows().filter(x => x !== r).map(x => rowKind(x) === kind && rowNum(x) > n ? kind + (rowNum(x) - 1) : x);
      PCS().forEach(p => { if (rowKind(p.row) === kind && rowNum(p.row) > n) p.row = rowNum(p.row) - 1 > 1 ? kind + (rowNum(p.row) - 1) : kind; });
    });
  }
});
// The row of this kind under the pointer (words pieces stay on Words rows, pictures on Over rows)
function rowUnder(ev, kind) {
  for (const r of document.querySelectorAll('#tlInner .row[data-row]')) {
    if (rowKind(r.dataset.row) !== kind) continue;
    const b = r.getBoundingClientRect(); if (ev.clientY >= b.top && ev.clientY < b.bottom) return r.dataset.row;
  }
  return null;
}
// Drag a words or Over piece: move it (any row of its kind), or trim it by its ends. It snaps to clip ends, other
// pieces, the red line and (with Snap to beat) the beats. Words can run across as many clips as you like.
function dragTop(e, b) {
  const p = pieceById(b.dataset.pid); if (!p) return;
  const role = isSound(p) ? 'sound' : isWords(p) ? 'text' : 'over', edge = e.target.dataset.edge, kind = rowKind(p.row);
  sel = {type: role, pid: p.id, id: p.at}; renderInspectorSoon();
  const x0 = e.clientX, y0 = e.clientY, orig = JSON.parse(JSON.stringify(p)); orig._start = p._start;
  let started = false; dragging = true;
  const mk = $('#dropMark');
  const move = ev => {
    const dx = ev.clientX - x0;
    if (!started && Math.abs(dx) < 4 && Math.abs(ev.clientY - y0) < 6) return;
    if (!started) { started = true; pushUndo(); if (!edge) b.classList.add('dragging'); }
    const dt = dx / pps, pts = snapPoints(p);
    if (role === 'over' && !isFx(p) && !edge && rowZone(ev) === 'main') {  // an Over piece dragged down onto Main
      const idx = dropIndex(tlX(ev)), r = $('#rowMain');
      mk.style.display = 'block'; mk.style.top = r.offsetTop + 'px'; mk.style.height = r.offsetHeight + 'px';
      mk.style.left = (idx < P.items.length ? P.items[idx]._start : total) * pps - 1 + 'px'; return;
    }
    mk.style.display = 'none';
    if (edge === 'r') p.len = r2(clamp(snapTo(orig._start + orig.len + dt, pts) - orig._start, isSound(p) ? 0.1 : 0.3, isSound(p) ? soundInfo(p.sound).dur - (p.in || 0) : 600));
    else if (edge === 'l') {
      const end = orig._start + orig.len, s2 = Math.max(0, snapTo(orig._start + dt, pts)), nl = clamp(end - s2, isSound(p) ? 0.1 : 0.3, isSound(p) ? orig.len + (orig.in || 0) : 600);
      p._start = end - nl; p.len = r2(nl);
      if (orig.set && Array.isArray(orig.set.w)) { const d = p._start - orig._start; p.set = {...orig.set, w: orig.set.w.map(([w, x, y]) => [w, r2(x - d), r2(y - d)])}; }  // captions stay on the voice
      if (p.what === 'video' || isSound(p)) p.in = r2(Math.max(0, (orig.in || 0) + p._start - orig._start));  // trimming a video's start skips into it
    } else {
      const s1 = orig._start + dt, e1 = s1 + orig.len, ss = snapTo(s1, pts), ee = snapTo(e1, pts);
      p._start = Math.max(0, ss !== s1 && (ee === e1 || Math.abs(ss - s1) <= Math.abs(ee - e1)) ? ss : ee !== e1 ? ee - orig.len : s1);
      const r = rowUnder(ev, kind); if (r) p.row = r;
    }
    anchorP(p); layout(); renderTimeline();
    seek(edge === 'r' ? p._start + p.len - 0.05 : p._start + 0.05, true);
  };
  const up = ev => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    dragging = false; mk.style.display = 'none'; showSnap(null);
    if (!started) { seek(p._start + 0.05, true); renderTimeline(); return; }
    if (role === 'over' && !isFx(p) && !edge && rowZone(ev) === 'main') { overToMain(p, dropIndex(tlX(ev))); refresh(); return; }
    // landed on top of another piece on that row: it goes up to the next free row (a new one if needed)
    if (!fits(p.row, p._start, p._start + p.len, p)) { const was = p.row; p.row = freeRow(kind, p._start, p._start + p.len, p, p.row); if (p.row !== was) status(`That spot was taken, so it went on ${rowName(p.row)}`); }
    sel = {type: role, pid: p.id, id: p.at};
    refresh();
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}
let lastClick = {id: null, t: 0};
$('#timeline').addEventListener('pointerdown', e => {
  const mb = e.target.closest('.mblk'); if (mb && MC()) return dragPiece(e, mb);
  const b = e.target.closest('.blk');
  if (!b) return scrubStart(e);
  if (b.dataset.pid) return dragTop(e, b);
  const role = b.dataset.role, it = findItem(b.dataset.id), edge = e.target.dataset.edge;
  if (e.target.dataset.fade) return dragFade(e, it, e.target.dataset.fade);
  sel = {type: role, id: it.id};
  renderInspectorSoon();
  const x0 = e.clientX; let started = false, undoPushed = false; dragging = true;
  const orig = JSON.parse(JSON.stringify(it));
  const mk = $('#dropMark');
  const move = ev => {
    const dx = ev.clientX - x0;
    if (!started && Math.abs(dx) < 4) return;
    if (!started) { started = true; if (!undoPushed) { pushUndo(); undoPushed = true; } if (!edge) b.classList.add('dragging'); }
    const dt = dx / pps;
    // Main <-> Over (2026-12-03): drag a piece up onto the Over row, or an Over piece down into Main
    const zone = edge ? null : rowZone(ev);
    if (role === 'item' && !edge) b.style.transform = zone === 'over' ? `translateY(${$('#rowOver').offsetTop - $('#rowMain').offsetTop}px)` : '';
    if (role === 'item' && zone === 'over') {
      const r = $('#rowOver'); mk.style.display = 'block'; mk.style.top = r.offsetTop + 'px'; mk.style.height = r.offsetHeight + 'px';
      mk.style.left = Math.max(0, it._start + dt) * pps + 'px'; return;
    }
    {
      if (edge === 'l') {
        if (it.kind === 'clip') it.in = r1(clamp(orig.in + dt, 0, orig.out - 0.3));
        else it.dur = r1(clamp(orig.dur - dt, 0.5, 60));
        layout(); renderTimeline(); seek(it._start, true);
      } else if (edge === 'r') {
        if (it.kind === 'clip') it.out = r1(clamp(orig.out + dt, orig.in + 0.3, VDUR[it.src] || orig.out + 600));
        else it.dur = r1(clamp(orig.dur + dt, 0.5, 60));
        if (snapOn()) {  // Snap to beat: the end sticks to the nearest beat
          const end = it._start + dur(it), b = snapTo(end, beatTimes());
          if (b !== end) { if (it.kind === 'clip') it.out = r2(clamp(it.in + b - it._start, orig.in + 0.3, VDUR[it.src] || orig.out + 600)); else it.dur = r2(clamp(b - it._start, 0.5, 60)); }
        } else showSnap(null);
        layout(); renderTimeline(); seek(it._start + it._dur - 1 / FPS, true);
      } else {
        const x = tlX(ev); const idx = dropIndex(x);
        mk.style.display = 'block'; mk.style.left = (idx < P.items.length ? P.items[idx]._start : total) * pps - 1 + 'px';
        mk.style.height = '74px'; mk.style.top = ($('#rowMain').offsetTop) + 'px';
      }
    }
  };
  const up = ev => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    dragging = false;
    mk.style.display = 'none'; showSnap(null);
    if (!started && role === 'item' && it.kind === 'clip' && !edge && lastClick.id === it.id && performance.now() - lastClick.t < 450) {
      lastClick = {id: null, t: 0}; renderTimeline(); return openSource(it.src, it);
    }
    if (!started && role === 'item') lastClick = {id: it.id, t: performance.now()};
    if (!started) { seek(it._start + 0.01, true); renderTimeline(); return; }
    const zone = edge ? null : rowZone(ev);
    if (role === 'item' && zone === 'over') { mainToOver(it, it._start + (ev.clientX - x0) / pps); refresh(); return; }
    if (role === 'item' && !edge) {
      const idx = dropIndex(tlX(ev)); const from = P.items.indexOf(it);
      P.items.splice(from, 1); P.items.splice(idx > from ? idx - 1 : idx, 0, it);
    }
    refresh();
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
});
// Snapping: edges of other photos/words, clip edges and the red line pull things into place.
// Within about 12 pixels the edge holds still; keep dragging and it lets go.
let snapLine = null;
function snapPoints(self) {
  const pts = [playhead, 0, total, ...(snapOn() ? beatTimes() : [])];
  P.items.forEach(o => pts.push(o._start, o._start + o._dur));
  PCS().forEach(q => { if (q !== self) pts.push(q._start, q._start + q.len); });
  return pts;
}
/* ---------- Beat (2.0): the ♪ button. The song listener (edits/listen.py) already found every beat; this shows them.
   Saved in the video file as "beat": {"snap": true, "every": "pick" | "1" | "2"}. Claude reads "every" for "put the cuts on the beat". */
const BEATS = {};  // song name -> {tempo, beats}
let beatOpen = false;
const snapOn = () => !!(P && P.beat && P.beat.snap);
const beatEvery = () => (P && P.beat && P.beat.every) || 'pick';
function songBeats(name) {
  if (!name || BEATS[name]) return BEATS[name] || null;
  BEATS[name] = {loading: true, beats: []};
  fetch('/api/beats?song=' + encodeURIComponent(name)).then(r => r.json()).then(d => { BEATS[name] = {tempo: d.tempo, beats: d.beats || []}; drawBeats(); if (beatOpen) renderBeat(); }).catch(() => {});
  return null;
}
// Every beat time in the video, from the songs on the Music rows. Each one: [time, strong?]
function beatList() {
  const out = [];
  const add = (name, start, from, len) => { const b = songBeats(name); if (!b) return; b.beats.forEach((x, i) => { if (x >= from - 1e-6 && x <= from + len) out.push([start + x - from, i % 2 === 0]); }); };
  if (MC()) MC().forEach(c => add(c.song, c.start, c.in || 0, c.len));
  else songSpans().forEach(sp => add(sp.name, sp.start, 0, sp.end - sp.start));
  return out.filter(b => b[0] >= 0 && b[0] <= total + 0.01);
}
const beatTimes = () => beatList().filter(b => beatEvery() !== '2' || b[1]).map(b => b[0]);
function drawBeats() {
  const el = $('#beatTicks'); if (!el || !P) return;
  const show = beatOpen || snapOn();
  if (!show) { el.innerHTML = ''; return; }
  const r1m = $('#rowMusic'), r2m = $('#rowMusic2');
  el.style.top = r1m.offsetTop + 'px'; el.style.height = (r2m.offsetTop + r2m.offsetHeight - r1m.offsetTop) + 'px';
  el.innerHTML = beatList().map(([t, big]) => `<i class="${big ? 'big' : ''}" style="left:${t * pps}px"></i>`).join('');
}
function renderBeat() {
  const pop = $('#beatPop'), b = $('#beatBtn');
  b.classList.toggle('open', beatOpen); b.classList.toggle('snapon', snapOn());
  drawBeats();
  if (!beatOpen) { pop.hidden = true; return; }
  const songs = [...new Set(MC() ? MC().map(c => c.song) : songSpans().map(sp => sp.name))];
  const first = songs[0] && songBeats(songs[0]);
  const about = !songs.length ? 'No music yet' : first && first.tempo ? `${songShort(songs[0])}, about ${first.tempo} beats a minute` : first ? `${songShort(songs[0])}: the song listener hasn't heard it yet` : 'Finding the beat…';
  const ev = beatEvery();
  pop.innerHTML = `<div class="phead"><b>♪ Beat</b><span class="note">${esc(about)}</span><span class="grow"></span><button class="iconBtn" id="beatClose" title="Close">✕</button></div>
    <div class="field"><label>Snap to beat</label><button class="switch${snapOn() ? ' on' : ''}" id="snapSw" title="Ends you drag stick to the beat"></button></div>
    <div class="field"><label>How often</label><select id="everySel">${[['pick', 'You pick'], ['1', 'Every beat'], ['2', 'Every 2nd beat']].map(([v, l]) => `<option value="${v}"${ev === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="note bnote">${ev === 'pick' ? 'Claude picks the beats that fit the moment.' : ev === '1' ? 'Every tick on the Music rows is a spot things can land.' : 'Only the strong beats count.'}</div>
    <div class="ibtns"><button id="beatCuts"${songs.length ? '' : ' disabled'}>✨ Put the cuts on the beat</button></div>`;
  pop.hidden = false;
  const r = b.getBoundingClientRect(), left = clamp(r.left - 30, 8, innerWidth - 388);
  pop.style.left = left + 'px'; pop.style.top = (r.top - pop.offsetHeight - 12) + 'px';
}
$('#beatBtn').onclick = e => { e.stopPropagation(); beatOpen = !beatOpen; shapeOpen = false; renderShapeBtn(); renderBeat(); };
$('#beatPop').addEventListener('click', e => {
  if (e.target.closest('#beatClose')) { beatOpen = false; return renderBeat(); }
  if (e.target.closest('#snapSw')) { commit(() => { P.beat = {...(P.beat || {}), snap: !snapOn()}; }); return renderBeat(); }
  if (e.target.closest('#beatCuts')) {
    beatOpen = false; renderBeat();
    const how = {pick: 'on the beats that fit best', '1': 'on the beat', '2': 'on every 2nd beat (the strong ones)'}[beatEvery()];
    sendChat(`Put the cuts ${how}. Keep each clip's best moment, and keep the talking parts whole.`);
  }
});
$('#beatPop').addEventListener('change', e => { if (e.target.id === 'everySel') { commit(() => { P.beat = {...(P.beat || {}), every: e.target.value}; }); renderBeat(); } });
function snapTo(t, pts) {
  const lim = 12 / pps; let best = t, bd = lim;
  for (const p of pts) { const d = Math.abs(p - t); if (d < bd) { bd = d; best = p; } }
  showSnap(best !== t ? best : null);
  return best;
}
function showSnap(t) {
  if (!snapLine) { snapLine = document.createElement('div'); snapLine.id = 'snapLine'; $('#tlInner').appendChild(snapLine); }
  snapLine.style.display = t === null ? 'none' : 'block';
  if (t !== null) snapLine.style.left = (t * pps) + 'px';
}
function dropIndex(x) {
  const t = x / pps;
  for (let i = 0; i < P.items.length; i++) if (t < P.items[i]._start + P.items[i]._dur / 2) return i;
  return P.items.length;
}
// Which row the pointer is on while dragging: 'main', 'over' or null
function rowZone(ev) {
  const m = $('#rowMain').getBoundingClientRect(), o = document.querySelector(`#tlInner .row[data-row="${rowsOf('over').slice(-1)[0]}"]`).getBoundingClientRect();
  if (ev.clientY >= m.top - 2 && ev.clientY <= m.bottom + 8) return 'main';
  if (ev.clientY >= o.top - 8 && ev.clientY < m.top - 2) return 'over';
  return null;
}
// A Main piece dragged up becomes an Over piece on the clip it lands on. The clips after it
// slide over to close the gap. A video on Over plays with no sound (the clip underneath keeps talking).
function mainToOver(it, t) {
  const i = P.items.indexOf(it);
  if (P.items.length < 2) { status('The video needs at least one other piece on Main'); return; }
  t = Math.max(0, t);
  let to = P.items.find(o => o !== it && t >= o._start - 1e-6 && t < o._start + o._dur), rel;
  const len = r1(it._dur);
  if (to) rel = t - to._start;
  else { to = P.items[i - 1] || P.items[i + 1]; rel = to === P.items[i - 1] ? Math.max(0, to._dur - len) : 0; }
  const ov = it.kind === 'clip'
    ? {what: 'video', src: it.src, in: it.in, len, motion: it.motion || {start: {x: 0, y: 0, w: 1}, end: {x: 0, y: 0, w: 1}}}
    : {what: 'photo', src: it.src, len, motion: it.motion || MOVES.in(), ...(it.live ? {live: true} : {})};
  ['color', 'fit', 'focus'].forEach(f => { if (it[f]) ov[f] = it[f]; });
  // words and Over pieces riding on it come along to the new home
  PCS().forEach(p => { if (p.at === it.id) { p.at = to.id; p.off = r2(rel + (+p.off || 0)); } });
  P.items.splice(i, 1);
  layout();
  const p = newPieceOn(to, rel, ov, 'over');
  sel = {type: 'over', pid: p.id, id: to.id};
  status(`Moved up to ${rowName(p.row)}. The clips after it slid over to close the gap.`);
}
// An Over piece dragged down becomes its own piece on Main, dropped between clips.
function overToMain(p, idx) {
  const n = makeItem(p.src);
  if (n.kind === 'clip') { n.in = r1(p.in || 0); n.out = r1(n.in + p.len); }
  else { n.dur = r1(p.len); if (p.live) n.live = true; else delete n.live; }
  if (p.motion) n.motion = p.motion;
  ['color', 'fit', 'focus'].forEach(f => { if (p[f]) n[f] = p[f]; });
  delPiece(p);
  P.items.splice(idx, 0, n);
  sel = {type: 'item', id: n.id};
  status('Moved down to Main. The clips after it slid over to make room.');
}

// drag from the library
document.addEventListener('dragstart', e => {
  const l = e.target.closest('.lib'); if (l) e.dataTransfer.setData('text/plain', l.dataset.name);
  const sg = e.target.closest('.song'); if (sg) e.dataTransfer.setData('text/plain', 'song:' + sg.dataset.songname);
});
$('#libGrid').addEventListener('click', e => {
  const row = e.target.closest('.song'); if (!row) return;
  const n = row.dataset.songname;
  if (e.target.dataset.listen !== undefined) {
    if (libPlaying === n) { libAudio.pause(); libPlaying = null; }
    else { if (playing) togglePlay(false); libAudio.src = songURL(n); libAudio.currentTime = 0; libAudio.volume = 0.8; libAudio.play().catch(() => {}); libPlaying = n; }
    renderLibrary();
  } else if (e.target.dataset.usesong !== undefined) useSong(n);
});
// the music row takes songs dragged from the Music tab
['#rowMusic', '#rowMusic2'].forEach((q, row) => {
  const el = $(q);
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('dropok'); });
  el.addEventListener('dragleave', () => el.classList.remove('dropok'));
  el.addEventListener('drop', e => {
    e.preventDefault(); el.classList.remove('dropok');
    const d = e.dataTransfer.getData('text/plain'); if (!d.startsWith('song:')) { status('Drag songs from the Music tab here'); return; }
    if (!MC()) { pushUndo(); P.music = P.music || {volume: 0.85, duck: true}; if (!ensurePieces()) P.music.clips = []; }
    addPiece(d.slice(5), clamp(tlX(e) / pps, 0, total), row);
  });
});
// Your own videos, photos and songs: drop them on the library (or use the button).
// Songs go in your music folder (settings.json), so every project can use them.
const isSong = n => /\.(mp3|m4a|wav|aiff?)$/i.test(n);
async function addOwnFiles(files) {
  const ok = [...files].filter(f => /\.(mov|mp4|m4v|heic|jpe?g|png|mp3|m4a|wav|aiff?)$/i.test(f.name));
  if (!ok.length) { status('Only videos, photos and songs can be added'); return; }
  let last = '';
  for (const [i, f] of ok.entries()) {
    status(`Adding ${f.name} (${i + 1} of ${ok.length})… big videos take a minute`);
    const r = await fetch('/api/upload?name=' + encodeURIComponent(f.name), {method: 'POST', body: f}).then(r => r.json()).catch(() => ({ok: false}));
    if (!r.ok) { status('Could not add ' + f.name + (r.error ? ': ' + r.error : '')); return; }
    last = r.name;
  }
  LIB = await fetch('/api/library').then(r => r.json()); LIB.videos.forEach(v => VDUR[v.name] = v.dur);
  try { SONGS = await fetch('/api/songs').then(r => r.json()); } catch (e) {}
  libTab = isSong(ok[0].name) ? 'music' : /\.(mov|mp4|m4v)$/i.test(ok[0].name) ? 'videos' : 'photos';
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === libTab));
  $('#search').value = ok[0].name.replace(/\.[^.]+$/, ''); renderLibrary();
  status(`Added ${ok.length} file${ok.length > 1 ? 's' : ''}. They're in the library now.`);
}
let dragFx = false;  // an effect from the Effects tab is being dragged (it drops on a spot, not between clips)
addEventListener('dragstart', e => { dragFx = !!(e.target.closest && e.target.closest('.fxt')); });
addEventListener('dragend', () => { dragFx = false; });
const libPanel = $('#libGrid').parentElement;
libPanel.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); libPanel.classList.add('dropfiles'); } });
libPanel.addEventListener('dragleave', e => { if (!libPanel.contains(e.relatedTarget)) libPanel.classList.remove('dropfiles'); });
libPanel.addEventListener('drop', e => { if (e.dataTransfer.files.length) { e.preventDefault(); libPanel.classList.remove('dropfiles'); addOwnFiles(e.dataTransfer.files); } });
$('#fileIn').onchange = e => { addOwnFiles(e.target.files); e.target.value = ''; };
// Things dragged from the shelf onto a row: Main, Over (2, 3...) or Words (2, 3...). Extra rows get this too (renderRows).
function wireRow(row) {
  const rn = row.dataset.row, main = rn === 'main';
  row.addEventListener('dragover', e => {
    e.preventDefault(); row.classList.add('dropok');
    const mk = $('#dropMark');
    mk.style.display = 'block'; mk.style.top = row.offsetTop + 'px'; mk.style.height = row.offsetHeight + 'px';
    mk.style.left = (main && !dragFx ? ((i => i < P.items.length ? P.items[i]._start : total)(dropIndex(tlX(e)))) * pps : tlX(e)) + 'px';
  });
  row.addEventListener('dragleave', () => { row.classList.remove('dropok'); $('#dropMark').style.display = 'none'; });
  row.addEventListener('drop', e => {
    e.preventDefault(); row.classList.remove('dropok'); $('#dropMark').style.display = 'none';
    const name = e.dataTransfer.getData('text/plain'); if (!name) return;
    if (name.startsWith('fx:')) return dropEffect(name.slice(3), tlX(e) / pps, rn);
    if (rowKind(rn) === 'sfx') { status('Drop sounds from Effects › Sounds here'); return; }
    if (name.startsWith('song:')) { status('Drop songs on the Music row'); return; }
    if (rowKind(rn) === 'words') { status('Drop photos and videos on the Main or Over row'); return; }
    if (main) {
      const idx = dropIndex(tlX(e));
      commit(() => { const it = makeItem(name); P.items.splice(idx, 0, it); sel = {type: 'item', id: it.id}; });
    } else {
      const t = clamp(tlX(e) / pps, 0, total); const it = itemAt(t); if (!it) return;
      // a video on the Over row plays with no sound while the clip's talking keeps going (2026-12-03)
      const add = isPhoto(name) ? {what: 'photo', motion: MOVES.in(), ...(liveFits(name) ? {live: true, len: liveLen(name)} : {len: 4})} : {what: 'video', in: 0, len: 3, motion: {start: {x: 0, y: 0, w: 1}, end: {x: 0, y: 0, w: 1}}};
      commit(() => { const p = newPieceOn(it, t - it._start, {src: name, ...add}, rn); sel = {type: 'over', pid: p.id, id: it.id}; });
    }
  });
}
['#rowMain', '#rowOver', '#rowText', '#rowSfx'].forEach(q => wireRow($(q)));
$('#libGrid').addEventListener('dblclick', e => {
  const l = e.target.closest('.lib'); if (!l) return;
  if (!isPhoto(l.dataset.name)) return openSource(l.dataset.name, null);
  const cur = sel && findItem(sel.id); const idx = cur ? P.items.indexOf(cur) + 1 : P.items.length;
  commit(() => { const it = makeItem(l.dataset.name); P.items.splice(idx, 0, it); sel = {type: 'item', id: it.id}; });
  seek(findItem(sel.id)._start + 0.01); keepPlayheadVisible();
});

/* ---------- Words can be dragged around on the picture (2.0) ----------
   Where they go is saved as the piece's "pos": where its middle goes, as parts of the frame (0.5, 0.5 is its usual spot).
   The finished video moves the words the same way (edits/render.py shift). Dragging back near the usual spot snaps to it. */
function wordsAt(x, y) {
  const els = [...$('#layerText').querySelectorAll('[data-pid]')].sort((a, b) => (+b.style.zIndex || 0) - (+a.style.zIndex || 0));
  const near = (r, pad = 6) => r.width && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
  for (const el of els) {
    if (!pieceById(el.dataset.pid) || +getComputedStyle(el).opacity < 0.05) continue;
    const fe = el.classList.contains('fxw') && el.querySelector('.fx-el');
    if (fe) {
      if (+getComputedStyle(fe).opacity < 0.05) continue;
      if (fe.classList.contains('fx-spotlight')) return el.dataset.pid;  // the spotlight: drag anywhere to aim it
      if (!fe.classList.contains('full') ? near(fe.getBoundingClientRect()) : [...fe.children].some(c => near(c.getBoundingClientRect()))) return el.dataset.pid;
      continue;
    }
    for (const n of el.querySelectorAll('*')) {
      if (n.matches('.shade,.tshade') || !(n.matches('.bar') || [...n.childNodes].some(c => c.nodeType === 3 && c.textContent.trim()))) continue;
      const r = n.getBoundingClientRect();
      if (r.width && x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 6 && y <= r.bottom + 6) return el.dataset.pid;
    }
  }
  return null;
}
$('#stage').addEventListener('pointermove', e => { if (!dragging) $('#stage').classList.toggle('wordsDrag', !!wordsAt(e.clientX, e.clientY)); });
$('#stage').addEventListener('pointerdown', e => {
  if (SAMPLE || e.button || locked() || (P && pointing()) || e.target.closest('#stageEdit')) return;
  const p = pieceById(wordsAt(e.clientX, e.clientY)); if (!p) return;
  e.preventDefault(); e.stopPropagation();
  if (playing) togglePlay(false);
  sel = {type: isWords(p) ? 'text' : 'over', pid: p.id, id: p.at}; renderTimeline(); renderInspector();
  // engine pieces: "pos" is where their middle is (their usual spot when there's none), with their size
  const fx = isFx(p), home = fx ? FXK(p.what).pos : {x: 0.5, y: 0.5};
  const r = $('#stage').getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, o = fx ? fxPos(p) : {...(p.pos || {x: 0.5, y: 0.5})};
  let started = false; dragging = true;
  const move = ev => {
    if (!started && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 4) return;
    if (!started) { started = true; pushUndo(); }
    let x = clamp(o.x + (ev.clientX - x0) / r.width, 0, 1), y = clamp(o.y + (ev.clientY - y0) / r.height, 0, 1);
    if (Math.abs(x - home.x) < 0.015) x = home.x; if (Math.abs(y - home.y) < 0.015) y = home.y;
    const big = fx && o.size && o.size !== 1 ? {size: o.size} : {};
    if (x === home.x && y === home.y && !big.size) delete p.pos; else p.pos = {x: r4(x), y: r4(y), ...big};
    status(x !== home.x || y !== home.y ? 'Moving ' + (fx ? fxName(p).toLowerCase() : 'the words') : 'Back in the usual spot');
    renderFrame();
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); dragging = false;
    if (started) { refresh(); status(p.pos && (p.pos.x !== home.x || p.pos.y !== home.y) ? 'Moved it. Undo puts it back.' : 'Back in the usual spot'); }
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}, true);

/* ---------- 2.2: double-click words on the preview to type right there ----------
   A box opens on the words with them picked. Enter keeps (lists: Cmd+Enter, since Enter adds a line), Esc cancels,
   clicking away keeps. Not for captions that follow the voice: their words and timings come from the transcript. */
function textFields(p) {
  if (isFx(p)) {
    const k = FXK(p.what); if (k.group === 'captions') return [];
    return (k.fields || []).filter(f => f.t === 'text' || f.t === 'lines')
      .map(f => ({k: f.k, lines: f.t === 'lines', val: String((p.set || {})[f.k] ?? (k.set || {})[f.k] ?? '')}));
  }
  if (!isWords(p)) return [];
  const tx = txOf(p), n = isAnim(tx) ? TITLE_STYLES[tx.type].fields.length : tx.type === 'title' ? 3 : 2;
  return ['a', 'b', 'c'].slice(0, n).map(k => ({k, lines: false, val: String(tx[k] || '')}));
}
function editOnStage(pid, x, y) {
  const p = pieceById(pid); if (!p || $('#stageEdit') || locked()) return;
  const fields = textFields(p); if (!fields.length) return;
  const root = [...layerText.querySelectorAll('[data-pid]')].find(el => el.dataset.pid === pid); if (!root) return;
  if (playing) togglePlay(false);
  const norm = v => String(v).toLowerCase().replace(/\s+/g, ' ').trim();
  const hasText = n => [...n.childNodes].some(c => c.nodeType === 3 && c.textContent.trim());
  // the words nearest the pointer, then grown to the biggest part that still belongs to one line of words
  let node = null, best = 1e9;
  root.querySelectorAll('*').forEach(n => {
    if (!hasText(n)) return; const r = n.getBoundingClientRect(); if (!r.width) return;
    const d = Math.max(r.left - x, 0, x - r.right) + Math.max(r.top - y, 0, y - r.bottom); if (d < best) { best = d; node = n; }
  });
  if (!node) return;
  const fits = t => fields.some(f => f.val && norm(f.val).includes(t));
  while (node.parentElement && node.parentElement !== root && norm(node.parentElement.textContent) && fits(norm(node.parentElement.textContent))) node = node.parentElement;
  const nt = norm(node.textContent);
  const f = fields.find(f => f.val && norm(f.val) === nt) || fields.find(f => f.val && norm(f.val).includes(nt)) || fields.find(f => f.val && nt.includes(norm(f.val))) || fields.find(f => f.val) || fields[0];
  // where the box goes: on those words (a list: on all of its lines)
  // measure the letters themselves (a piece's box can be the whole frame)
  const box = n => { const rg = document.createRange(); rg.selectNodeContents(n); const q = rg.getBoundingClientRect(); return q.width ? q : n.getBoundingClientRect(); };
  const lineCount = n => { const rg = document.createRange(); rg.selectNodeContents(n); return Math.max(1, new Set([...rg.getClientRects()].filter(q => q.width > 1).map(q => Math.round(q.top / 4))).size); };
  let r = box(node);
  if (f.lines) { let L = 1e9, T = 1e9, R = -1e9, B = -1e9; root.querySelectorAll('*').forEach(n => { if (!hasText(n)) return; const q = box(n); if (!q.width) return; L = Math.min(L, q.left); T = Math.min(T, q.top); R = Math.max(R, q.right); B = Math.max(B, q.bottom); }); if (R > L) r = {left: L, top: T, width: R - L, height: B - T}; }
  const st = $('#stage'), sr = st.getBoundingClientRect(), cs = getComputedStyle(node);
  const fs = Math.max(12, Math.min(box(node).height / lineCount(node) * 0.8, sr.height * 0.22));
  const ta = document.createElement('textarea');
  ta.id = 'stageEdit'; ta.value = f.val; ta.spellcheck = false;
  const w = Math.min(sr.width - 8, Math.max(r.width + 40, sr.width * 0.3)), h = Math.min(sr.height - 8, Math.max(r.height + 12, fs * 1.5 * (f.lines ? f.val.split('\n').length : 1) + 12));
  Object.assign(ta.style, {left: clamp(r.left - sr.left + r.width / 2 - w / 2, 4, sr.width - w - 4) + 'px', top: clamp(r.top - sr.top + r.height / 2 - h / 2, 4, sr.height - h - 4) + 'px', width: w + 'px', height: h + 'px',
    fontSize: fs + 'px', fontFamily: cs.fontFamily, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle, color: cs.color, textAlign: f.lines ? 'left' : 'center'});
  const hide = document.createElement('style'); hide.id = 'stageEditHide';
  hide.textContent = `#layerText [data-pid="${CSS.escape(pid)}"]{visibility:hidden}`;
  document.head.appendChild(hide); st.appendChild(ta);
  ta.focus(); ta.select();
  sel = {type: isWords(p) ? 'text' : 'over', pid: p.id, id: p.at}; renderTimeline(); renderInspector();
  let closed = false;
  const done = keep => {
    if (closed) return; closed = true;   // removing the box fires blur, so only finish once
    const v = f.lines ? ta.value.replace(/\s+$/, '') : ta.value.replace(/\s*\n+\s*/g, ' ').trim();
    ta.remove(); hide.remove();
    if (keep && v.trim() && v !== f.val) { commit(() => { p.set = p.set || {}; p.set[f.k] = v; }); status('Words changed. Undo puts them back.'); }
    else renderFrame();
  };
  ta.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); done(false); }
    else if (e.key === 'Enter' && (!f.lines || e.metaKey || e.ctrlKey)) { e.preventDefault(); done(true); }
  });
  ta.addEventListener('blur', () => done(true));
}
$('#stage').addEventListener('dblclick', e => {
  if (SAMPLE || (P && pointing()) || e.target.closest('#stageEdit')) return;
  const pid = wordsAt(e.clientX, e.clientY); if (!pid) return;
  e.preventDefault(); e.stopPropagation(); editOnStage(pid, e.clientX, e.clientY);
});

/* ---------- preview player ---------- */
const stage = $('#stage'), layerMain = $('#layerMain'), layerOver = $('#layerOver'), layerText = $('#layerText');
// Animated titles from Final Cut (editor/titles.js): their look, fonts, and the ones on screen now.
const isAnim = tx => !!(window.TITLE_STYLES && TITLE_STYLES[tx.type]);
const animEls = new Map(), textPlain = document.createElement('div'); layerText.appendChild(textPlain);
if (window.titleCSS) { const st = document.createElement('style'); st.textContent = titleCSS('/fonts/'); document.head.appendChild(st); }
if (window.fxCSS) { const st = document.createElement('style'); st.textContent = fxCSS(); document.head.appendChild(st); }
const liveURL = n => '/media/preview/' + encodeURIComponent(LIVE[n].clip.replace(/\.[^.]+$/, '')) + '.live.mp4';
const hasLive = o => !!(o.live && LIVE[o.src]);
// Rule (2026-12-02): a Live clip plays at its own length, up to 3 s; shorter than 2 s, use the still
const liveFits = n => !!(LIVE[n] && LIVE[n].dur >= 2);
const liveLen = n => r1(Math.min(LIVE[n].dur, 3));
// a video inside the same zoom canvas photos use (tall videos sit on a blurred copy)
function videoCanvas(bgURL) {
  const wrap = document.createElement('div'); wrap.className = 'pwrap';
  const c = document.createElement('div'); c.className = 'pcanvas';
  const bg = document.createElement('div'); bg.className = 'bg'; if (bgURL) bg.style.backgroundImage = `url('${bgURL}')`;
  const v = document.createElement('video'); v.preload = 'auto'; v.playsInline = true;
  v.addEventListener('loadedmetadata', () => { const cover = v.videoWidth / v.videoHeight >= 1.2; v.className = cover ? 'cover' : 'fit'; bg.style.display = 'none'; if (P) renderFrame(); });
  v.addEventListener('loadeddata', () => { if (P) renderFrame(); });
  c.append(bg, v); wrap.appendChild(c); wrap._c = c; wrap._v = v; wrap._bg = bg; v._wrap = wrap;
  return wrap;
}
const vids = [0, 1, 2].map(() => {  // three: the clip going out, the one coming in, and the next one getting ready
   const w = videoCanvas(); w.style.opacity = 0; layerMain.appendChild(w); return w._v; });
// the preview can play a clip louder than 100% through a volume booster
let actx = null;
function setVol(v, vol) {
  try {
    if (!actx) actx = new AudioContext();
    if (!v._gain) { const src = actx.createMediaElementSource(v); v._gain = actx.createGain(); src.connect(v._gain).connect(actx.destination); }
    if (actx.state === 'suspended') actx.resume();
    v.volume = 1; v._gain.gain.value = vol;
  } catch (e) { v.volume = clamp(vol, 0, 1); }
}
// a Live Photo clip plays at real speed (like on the phone), then holds its last frame while the move goes on
function syncLive(v, lt, d, cd) {
  const want = Math.min(lt, cd - 0.05);
  v.muted = true; v.playbackRate = 1;
  if (playing && want < cd - 0.06) { if (v.paused) v.play().catch(() => {}); if (Math.abs(v.currentTime - want) > 0.3) v.currentTime = want; }
  else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - want) > 0.04) v.currentTime = want; }
}
function overVidEl(src) {  // a video on the Over row: no sound, same move box as photos
  const wrap = document.createElement('div'); wrap.className = 'pwrap';
  const c = document.createElement('div'); c.className = 'pcanvas';
  const v = document.createElement('video'); v.className = 'livev'; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = prevURL(src);
  c.appendChild(v); wrap.appendChild(c); wrap._c = c; wrap._v = v; return wrap;
}
function mediaEl(src, live) {
  if (!isPhoto(src)) return overVidEl(src);
  const w = photoCanvas(src);
  if (!live) return w;
  const v = document.createElement('video'); v.className = 'livev'; v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = liveURL(src);
  w._c.appendChild(v); w._v = v; return w;
}
const photoEls = new Map(), overEls = new Map();
function photoElFor(item) {
  let el = photoEls.get(item.id); const key = item.src + (hasLive(item) ? ':live' : '');
  if (!el || el._src !== key) { el?.remove(); el = mediaEl(item.src, hasLive(item)); el._src = key; el.style.opacity = 0; photoEls.set(item.id, el); layerMain.appendChild(el); }
  return el;
}

function photoCanvas(src) {
  const wrap = document.createElement('div'); wrap.className = 'pwrap';
  const c = document.createElement('div'); c.className = 'pcanvas';
  const bg = document.createElement('div'); bg.className = 'bg'; bg.style.backgroundImage = `url('${photoURL(src)}')`;
  const img = new Image(); img.src = photoURL(src);
  img.onload = () => { ASPECT[src] = img.naturalWidth / img.naturalHeight; fitCanvas(c, src); if (P) renderFrame(); };
  c.append(bg, img); wrap.appendChild(c); wrap._c = c;
  if (ASPECT[src]) fitCanvas(c, src);
  return wrap;
}
// Shapes (2026-12-04): Wide 16:9, Tall 9:16 (phones), Square 1:1. Words are laid out on a frame 1920 wide for Wide
// and 1280 wide for the others, then scaled, so they stay big enough on a phone. edits/render.py uses the same rules.
const SHAPES = {wide: {ar: 16 / 9, name: 'Wide'}, tall: {ar: 9 / 16, name: 'Tall'}, square: {ar: 1, name: 'Square'}};
const shapeOf = () => (P && SHAPES[P.shape]) ? P.shape : 'wide';
const frameAR = () => SHAPES[shapeOf()].ar;
const designW = () => frameAR() >= 1.5 ? 1920 : 1280;
// Fill the frame (crop, centered on the piece's focus) unless the picture is much narrower than the frame;
// then show all of it on a blurred copy. A piece's "fit" ("fill" or "whole") overrides the rule.
function fills(ar, obj) { return obj && obj.fit ? obj.fit === 'fill' : ar >= frameAR() * 0.675; }
function frameFit(c, obj, ar) {
  const m = c.querySelector('img') || c.querySelector('video'); if (!m) return;
  ar = ar || (m.videoWidth ? m.videoWidth / m.videoHeight : m.naturalWidth ? m.naturalWidth / m.naturalHeight : 16 / 9);
  const cover = fills(ar, obj), f = (obj && obj.focus) || {}, pos = `${(f.x ?? 0.5) * 100}% ${(f.y ?? 0.5) * 100}%`;
  if (m.className !== 'livev') m.className = cover ? 'cover' : 'fit';
  c.querySelectorAll('img, video').forEach(e => e.style.objectPosition = pos);
  const bg = c.querySelector('.bg'), isVid = m.tagName === 'VIDEO' && m.className !== 'livev';
  if (bg) bg.style.display = cover || isVid ? 'none' : 'block';
  if (isVid) { paintVideoBg(c, m, !cover); const cv = c.querySelector('canvas.bgv'); if (cv) cv.style.setProperty('--bb', hasMove(obj && obj.motion) ? '37px' : '50px'); }
}
// same rule as render.py has_motion(): a move that isn't just the whole picture standing still
const hasMove = m => !!m && ['start', 'end'].some(k => ['x', 'y', 'w'].some(j => Math.abs((m[k][j] ?? (j === 'w' ? 1 : 0)) - (j === 'w' ? 1 : 0)) > 1e-4));
// A tall video in a wide frame sits on a blurred copy of the moving video itself (not a still), with the same
// blur and darkness as the finished video (edits/render.py canvas(): boxblur 40, brightness -0.12). Found by the match test.
function paintVideoBg(c, v, on) {
  let cv = c.querySelector('canvas.bgv');
  if (!on) { if (cv) cv.style.display = 'none'; return; }
  if (!cv) { cv = document.createElement('canvas'); cv.className = 'bgv'; c.prepend(cv); v.addEventListener('seeked', () => { if (cv.style.display === 'block') paintVideoBg(c, v, true); }); }
  const ar = frameAR(), W = 192, H = Math.round(W / ar);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  cv.style.display = 'block';
  if (!v.videoWidth || v.readyState < 2) return;
  const va = v.videoWidth / v.videoHeight, g = cv.getContext('2d');
  let sw = v.videoWidth, sh = v.videoHeight;  // crop the middle to the frame's shape, like ffmpeg's scale + crop
  if (va > ar) sw = sh * ar; else sh = sw / ar;
  try { g.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, W, H); } catch (e) {}
}
// The preview keeps the video's exact shape at any window size, so pictures crop the same way as in the
// finished video. (CSS alone let it stretch when the window was narrow: found by the match test, tests/match.py.)
function sizeStage() {
  const v = $('#viewer'), ar = frameAR(), bw = v.clientWidth, bh = v.clientHeight; if (!bw || !bh) return;
  const w = Math.min(bw, bh * ar);
  stage.style.width = Math.floor(w) + 'px'; stage.style.height = Math.floor(w / ar) + 'px';
  stage.style.setProperty('--k', (Math.floor(w) / (shapeOf() === 'wide' ? 1920 : 1080)).toFixed(4));
}
new ResizeObserver(() => { sizeStage(); if (P) renderFrame(); }).observe($('#viewer'));
function applyShape() {
  const sh = shapeOf(), dw = designW(), dh = Math.round(dw / frameAR());
  if (stage.dataset.shape !== sh) {
    stage.dataset.shape = sh; stage.style.aspectRatio = String(frameAR()); sizeStage();
    $('#mCanvasWrap').style.aspectRatio = String(frameAR());
    layerText.style.setProperty('--dw', dw + 'px'); layerText.style.setProperty('--dh', dh + 'px');
    renderShapeBtn();
  }
  return dw;
}
function fitCanvas(c, src) {  // same rule as the finished video: wide photos fill, tall ones sit on a blur
  const cover = (ASPECT[src] || 1.5) >= 1.2;
  c.querySelector('img').className = cover ? 'cover' : 'fit';
  c.querySelector('.bg').style.display = cover ? 'none' : 'block';
}
function applyMotion(c, m, p) {
  const a = m.start, b = m.end, q0 = clamp(p, 0, 1), q = m.ease === 'smooth' ? q0 * q0 * q0 * (q0 * (6 * q0 - 15) + 10) : q0;  // same soft S curve as render.py ease_q()
  const x = a.x + (b.x - a.x) * q, y = a.y + (b.y - a.y) * q, w = a.w + (b.w - a.w) * q, s = 1 / w;
  c.style.transform = `translate(${-x * s * 100}%, ${-y * s * 100}%) scale(${s})`;
}
// avoid: a player (or a set of players) in use this frame, which must not be taken for another clip
function getVideo(it, avoid) {
  const busy = v => avoid instanceof Set ? avoid.has(v) : v === avoid;
  let v = vids.find(v => v._id === it.id);
  if (!v) {
    v = vids.find(v => !busy(v) && !v._id) || vids.find(v => !busy(v)) || vids[0];
    v._id = it.id;
    const url = prevURL(it.src);
    if (!v.src.endsWith(url)) { v.src = url; v._wrap._bg.style.backgroundImage = `url('${thumbURL(it.src)}')`; }
  }
  return v;
}
let activeV = null, activeIt = null;
// Keep a playing video in step with the red line. The Mac app (Safari's engine) takes about a third
// of a second to get a video going. Jumping a late video to the right spot cancels its start, so it stuttered in steps.
// Now: never jump while it's starting, and start the next clip that much early (startLag learns how long it takes here).
let startLag = 0.25;
function runVideo(v, want) {
  if (v.paused && !v._starting) {
    v._starting = true; const t0 = performance.now();
    v.play().then(() => { v._starting = false; startLag = clamp(startLag * 0.7 + (performance.now() - t0) / 1000 * 0.3, 0.05, 0.6); },
                  e => { v._starting = false;
                         // Safari refused to start a clip with sound (no fresh click). Play it silent rather than freeze.
                         if (e && e.name === 'NotAllowedError' && !v.muted) { v.muted = true; v._forcedMute = true; } });
  }
  // Only a big gap gets a jump. Small ones are left alone: the red line follows the clip on screen anyway, and changing
  // the speed to catch up made Safari stall for a moment (tested 2026-12-04).
  if (!v._starting && !v.seeking && Math.abs(want - v.currentTime) > 1) v.currentTime = want;
}
// While the clip on screen is still starting or finding its spot, the red line (and music) wait for it, up to 1.5 s
// (videoWait and waitedFor are declared at the top)
function renderFrame() {
  if (!P) return;
  if (SAMPLE && (playhead >= SAMPLE.end - 0.02 || !playing) && SAMPLE.started) return endSample();
  if (SAMPLE && playing) SAMPLE.started = true;
  activeIt = null;
  const W = stage.clientWidth; layerText.style.transform = `scale(${W / applyShape()})`;
  const t = playhead, i0 = P.items.indexOf(itemAt(t)), it = P.items[i0];
  const shown = new Set();
  // overlapping transitions: the earlier item stays under (or beside) the later one while they overlap
  const prev = i0 > 0 && OVERLAP.has(P.items[i0 - 1].transition) && t < it._start + P.items[i0 - 1]._x ? P.items[i0 - 1] : null;
  let black = 0, prevV = null, dipCol = "#000";
  const show = (item, opacity, isActive) => {
    const lt = t - item._start; let wrap = null;
    if (item.kind === 'clip') {
      // the incoming clip must not grab the player the outgoing clip is using this frame
      const v = getVideo(item, isActive ? prevV : activeV); shown.add(v); if (!isActive) prevV = v;
      v._wrap.style.zIndex = isActive ? 2 : 1; resetMove(v._wrap); v._wrap.style.opacity = itemMove(v._wrap, item, lt, opacity); applyColor(v._wrap, item.color);
      applyMotion(v._wrap._c, item.motion || MOVES.still(), lt / item._dur); frameFit(v._wrap._c, item);
      // Near the end of the source video (a clip that runs to its last frame, or one still showing while it slides or
      // fades into the next piece), hold the last frame. Telling an ended video to play starts it over from the top:
      // that was the jump back at the end of a clip.
      const end = (v.duration || Infinity) - 0.05, st = Math.min(item.in + lt, end);
      wrap = v._wrap;
      if (isActive) { activeV = v; activeIt = item; v.muted = !!v._forcedMute; setVol(v, item.volume ?? 1); } else v.muted = true;
      if (playing && st < end) runVideo(v, st);
      else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - st) > 0.02) v.currentTime = st; }
    } else {
      const el = photoElFor(item);
      shown.add(el); el.style.zIndex = isActive ? 2 : 1; resetMove(el); el.style.opacity = itemMove(el, item, lt, opacity); applyColor(el, item.color);
      applyMotion(el._c, item.motion || MOVES.still(), lt / item._dur); frameFit(el._c, item, ASPECT[item.src]);
      if (el._v) syncLive(el._v, lt, item._dur, LIVE[item.src].dur);
      wrap = el;
    }
    return wrap;
  };
  let white = 0;
  if (it) {
    if (prev) {
      const p = clamp((t - it._start) / prev._x, 0, 1), kind = prev.transition;
      const a = show(prev, 1, false), b = show(it, kind === 'crossfade' || kind === 'zoom' || kind === 'whip' ? p : 1, true);
      const tf = (w, t2) => { w.style.transform = (t2 + ' ' + (w._mv || '')).trim(); };  // the change, then the piece's own movement
      if (kind === 'white') { b.style.opacity = p < 0.5 ? 0 : b.style.opacity; white = p < 0.5 ? p * 2 : 2 - p * 2; }
      else if (kind === 'slideleft') { tf(a, `translateX(${-p * 100}%)`); tf(b, `translateX(${(1 - p) * 100}%)`); }
      else if (kind === 'slideright') { tf(a, `translateX(${p * 100}%)`); tf(b, `translateX(${-(1 - p) * 100}%)`); }
      else if (kind === 'slideup') { tf(a, `translateY(${-p * 100}%)`); tf(b, `translateY(${(1 - p) * 100}%)`); }
      else if (kind === 'slidedown') { tf(a, `translateY(${p * 100}%)`); tf(b, `translateY(${-(1 - p) * 100}%)`); }
      else if (kind === 'wipe') b.style.clipPath = `inset(0 0 0 ${(1 - p) * 100}%)`;
      else if (kind === 'wiperight') b.style.clipPath = `inset(0 ${(1 - p) * 100}% 0 0)`;
      else if (kind === 'wipeup') b.style.clipPath = `inset(${(1 - p) * 100}% 0 0 0)`;
      else if (kind === 'wipedown') b.style.clipPath = `inset(0 0 ${(1 - p) * 100}% 0)`;
      else if (SOFT.has(kind)) { const m = softMask(p, kind); b.style.webkitMaskImage = m; b.style.maskImage = m; }
      else if (kind === 'whip') {  // a mix with a sideways smear, strongest in the middle (ffmpeg hblur: a box blur up to half the frame wide)
        const pr = p <= 0.5 ? p * 2 : (1 - p) * 2, sd = (1 + stage.clientWidth / 2 * pr) / Math.sqrt(12);
        let f = $('#whipBlur');
        if (!f) { stage.insertAdjacentHTML('beforeend', '<svg width="0" height="0" style="position:absolute"><filter id="whipF" x="0" y="0" width="1" height="1"><feGaussianBlur id="whipBlur" edgeMode="duplicate" stdDeviation="0 0"/></filter></svg>'); f = $('#whipBlur'); }
        f.setAttribute('stdDeviation', `${sd.toFixed(1)} 0`);
        [a, b].forEach(w => { w.style.filter = ((w.style.filter || '') + ' url(#whipF)').trim(); });
      }
      else if (kind === 'circle') b.style.clipPath = `circle(${p * 75}% at 50% 50%)`;
      else if (kind === 'zoom') tf(a, `scale(${1 + p * 0.6})`);
    }
    else show(it, 1, true);
    const lt = t - it._start, fi = effFadeIn(i0), fo = effFadeOut(i0);
    if (fi && lt < fi) { black = 1 - lt / fi; if (prev && prev.transition === 'black' && prev.trans_color) dipCol = prev.trans_color; }
    if (fo && lt > it._dur - fo) { black = Math.max(black, (lt - (it._dur - fo)) / fo); if (it.transition === 'black' && it.trans_color) dipCol = it.trans_color; }
    // preload the next clip
    const nx = P.items[i0 + 1];
    // load the next photo ahead of time (hidden), so it doesn't have to load the moment it comes on
    if (nx && nx.kind === 'photo' && nx._start - t < 2.5) photoElFor(nx);
    // (never with a player that's on screen: during a blend, taking one rewound it and flashed the wrong clip)
    if (nx && nx.kind === 'clip' && nx._start - t < 2.5 && (vids.some(v => v._id === nx.id) || vids.some(v => !shown.has(v)))) {
      const v = getVideo(nx, shown), rem = nx._start - t;
      if (!shown.has(v)) {
        v.muted = true;
        // start it a moment early (still hidden), so it's already moving when its turn comes
        if (playing && rem < startLag) { if (v.paused) { const at = Math.max(0, nx.in - rem); if (Math.abs(v.currentTime - at) > 0.05) v.currentTime = at; runVideo(v, at); } }
        else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - nx.in) > 0.05) v.currentTime = nx.in; }
      }
    }
  }
  vids.forEach(v => { if (!shown.has(v)) { v._wrap.style.opacity = 0; if (!v.paused) v.pause(); } });
  photoEls.forEach(el => { if (!shown.has(el)) { el.style.opacity = 0; if (el._v && !el._v.paused) el._v.pause(); } });
  $('#black').style.opacity = clamp(black, 0, 1); $('#black').style.background = dipCol;
  $('#white').style.opacity = clamp(white, 0, 1);
  // In a slide, zoom, wipe or circle, the words and pictures on top go with the clip they started on, the way the
  // finished video makes them (each clip is made with its own words and pictures, then the two are blended).
  const TR = prev ? transLook(prev.transition, clamp((t - it._start) / prev._x, 0, 1)) : null;
  const trOf = (q, W, H) => (TR && TR(q._start < it._start ? 'a' : 'b', W, H)) || {};
  // photos over clips
  const liveOver = new Set();
  PCS().forEach(ov => {
    if (isWords(ov) || !ov.src) return;
    const a = ov._start;
    if (t < a - 2 || t >= a + ov.len) return;
    const key = ov.id + ':' + ov.src + (hasLive(ov) ? ':live' : ''); liveOver.add(key);
    let el = overEls.get(key);
    if (!el) { el = mediaEl(ov.src, hasLive(ov)); overEls.set(key, el); layerOver.appendChild(el); }
    el.style.zIndex = rowNum(ov.row);  // Over 2 sits on top of Over
    // load it 2 s early, hidden and cued, so back-to-back pieces join with no flash of the clip underneath
    if (t < a) { el.style.display = 'none'; if (el._v) { if (!el._v.paused) el._v.pause(); const cue = isPhoto(ov.src) ? 0 : (ov.in || 0); if (Math.abs(el._v.currentTime - cue) > 0.05) el._v.currentTime = cue; } return; }
    { const tr = trOf(ov, stage.clientWidth, stage.clientHeight); el.style.transform = tr.tf || ''; el.style.clipPath = tr.clip || ''; el.style.transformOrigin = tr.origin || ''; setMask(el, tr.mask); }
    el.style.display = 'block'; applyMotion(el._c, ov.motion || MOVES.in(), (t - a) / ov.len); frameFit(el._c, ov, isPhoto(ov.src) ? ASPECT[ov.src] : 0); applyColor(el, ov.color);
    if (el._v) { if (isPhoto(ov.src)) syncLive(el._v, t - a, ov.len, LIVE[ov.src].dur); else syncLive(el._v, (ov.in || 0) + t - a, ov.len, 1e9); }
  });
  overEls.forEach((el, key) => { if (!liveOver.has(key)) { el.style.display = 'none'; if (el._v && !el._v.paused) el._v.pause(); } });
  // words (animated Final Cut titles are kept between frames and posed; the rest are redrawn)
  // Words 2 draws over Words. Words dragged on the preview keep their spot ("pos": where the middle goes, as parts of the frame).
  let html = ''; const liveAnim = new Set(), FW = applyShape(), FH = FW / frameAR();
  // marks and shapes (Over rows) draw under all words; within each, higher rows on top
  const zOf = p => rowNum(p.row) + (isWords(p) ? 50 : 0);
  const words = PCS().filter(p => (isWords(p) || isFx(p)) && t >= p._start && t < p._start + p.len && !(SAMPLE && SAMPLE.hide === p.id)).sort((x, y) => zOf(x) - zOf(y));
  const sw = SAMPLE && SAMPLE.words;
  [...(sw && t >= sw._start && t < sw._start + sw.len ? [sw] : []), ...words].forEach(p => {
    const tx = txOf(p), a = p._start, pos = p.pos || {x: 0.5, y: 0.5};
    if (isFx(p)) {
      const key = p.id + '|' + JSON.stringify([p.what, p.set, p.pos, p.moves, p.len, FW, FH, a]); liveAnim.add(key);
      let A = animEls.get(key);
      if (!A) { const el = document.createElement('div'); el.className = 'tw fxw'; layerText.appendChild(el); A = {el, pose: buildFx(el, p, FW, FH)}; animEls.set(key, A); }
      A.el.dataset.pid = p.id; A.el.style.zIndex = zOf(p);
      const tr = trOf(p, FW, FH); A.el.style.transform = tr.tf || ''; A.el.style.clipPath = tr.clip || ''; A.el.style.transformOrigin = tr.origin || ''; setMask(A.el, tr.mask);
      A.pose(t - a); return;
    }
    const mv = pos.x !== 0.5 || pos.y !== 0.5 ? `translate(${r1((pos.x - 0.5) * FW)}px,${r1((pos.y - 0.5) * FH)}px)` : '';
    if (isAnim(tx)) {
      const key = [p.id, tx.type, tx.a, tx.b, tx.c, tx.len, a].join('|'); liveAnim.add(key);
      let A = animEls.get(key);
      if (!A) { const el = document.createElement('div'); el.className = 'tw'; layerText.appendChild(el); A = {el, pose: buildTitle(el, tx)}; animEls.set(key, A); }
      const tr = trOf(p, FW, FH);
      A.el.dataset.pid = p.id; A.el.style.zIndex = rowNum(p.row); A.el.style.transform = ((tr.tf || '') + ' ' + mv).trim(); A.el.style.clipPath = tr.clip || ''; A.el.style.transformOrigin = tr.origin || ''; setMask(A.el, tr.mask);
      A.pose(t - a); return;
    }
    const op = clamp(Math.min((t - a) / 0.4, (a + tx.len - t) / 0.4), 0, 1);
    const tr = trOf(p, FW, FH), tf = ((tr.tf || '') + ' ' + mv).trim();
    html += `<div class="t" data-pid="${p.id}" style="opacity:${op};z-index:${rowNum(p.row)}${tf ? ';transform:' + tf : ''}${tr.clip ? ';clip-path:' + tr.clip : ''}${tr.mask ? ';-webkit-mask-image:' + tr.mask + ';mask-image:' + tr.mask : ''}${tr.origin ? ';transform-origin:' + tr.origin : ''}">${textHTML(tx)}</div>`;
  });
  animEls.forEach((A, key) => { if (!liveAnim.has(key)) { A.el.remove(); animEls.delete(key); } });
  if (textPlain.innerHTML !== html) textPlain.innerHTML = html;
  // music: the song for this part of the timeline
  if (MC()) { songAudio.forEach(a => { if (!a.paused) a.pause(); }); playPieces(t, it); placePlayhead(); return; }
  const sp = songSpans(); let cur = null;
  sp.forEach(s => { if (s.start <= t) cur = s; });
  songAudio.forEach((a, name) => { if (!cur || name !== cur.name) { if (!a.paused) a.pause(); } });
  if (cur) {
    const a = songAudio.get(cur.name);
    if (a && a.src) {
      const edge = Math.min(1, t / 1.5, (total - t) / (cur.endOn ? 0.3 : 4));  // fades in at the start, out over the last 4 s (a song that ends by itself: a tiny fade)
      a.volume = it ? clamp(musicLevel(it) * clamp(edge, 0, 1), 0, 1) : 0;
      const d = a.duration || 1e9, want = cur.endOn ? Math.max(0, d - (cur.end - cur.start)) + (t - cur.start) : (t - cur.start) % d;
      musicSync(a, want);
    } else audioFor(cur.name);
  }
  placePlayhead();
}
// How a transition moves each side (a: the clip going out, b: the one coming in), for things laid on top of them.
// W and H are the frame in the units of the layer it's used on. Same moves as the main picture in renderFrame.
const setMask = (el, m) => { m = m || ''; if ((el.style.webkitMaskImage || '') !== m) { el.style.webkitMaskImage = m; el.style.maskImage = m; } };
function transLook(kind, p) {
  if (kind === 'slideleft') return (s, W) => ({tf: `translateX(${r1(s === 'a' ? -p * W : (1 - p) * W)}px)`});
  if (kind === 'slideright') return (s, W) => ({tf: `translateX(${r1(s === 'a' ? p * W : -(1 - p) * W)}px)`});
  if (kind === 'slideup') return (s, W, H) => ({tf: `translateY(${r1(s === 'a' ? -p * H : (1 - p) * H)}px)`});
  if (kind === 'slidedown') return (s, W, H) => ({tf: `translateY(${r1(s === 'a' ? p * H : -(1 - p) * H)}px)`});
  if (kind === 'zoom') return (s, W, H) => s === 'a' ? {tf: `scale(${1 + p * 0.6})`, origin: `${W / 2}px ${H / 2}px`} : {};
  if (kind === 'wipe') return (s, W, H) => s === 'b' ? {clip: `polygon(${r1((1 - p) * W)}px 0px,${W}px 0px,${W}px ${H}px,${r1((1 - p) * W)}px ${H}px)`} : {};
  if (kind === 'wiperight') return (s, W, H) => s === 'b' ? {clip: `polygon(0px 0px,${r1(p * W)}px 0px,${r1(p * W)}px ${H}px,0px ${H}px)`} : {};
  if (kind === 'wipeup') return (s, W, H) => s === 'b' ? {clip: `polygon(0px ${r1((1 - p) * H)}px,${W}px ${r1((1 - p) * H)}px,${W}px ${H}px,0px ${H}px)`} : {};
  if (kind === 'wipedown') return (s, W, H) => s === 'b' ? {clip: `polygon(0px 0px,${W}px 0px,${W}px ${r1(p * H)}px,0px ${r1(p * H)}px)`} : {};
  if (SOFT.has(kind)) return s => s === 'b' ? {mask: softMask(p, kind)} : {};
  if (kind === 'circle') return (s, W, H) => s === 'b' ? {clip: `circle(${r1(p * 0.75 * Math.sqrt((W * W + H * H) / 2))}px at ${W / 2}px ${H / 2}px)`} : {};
  return null;
}
function textHTML(tx) {
  const a = esc(tx.a), b = esc(tx.b), c = esc(tx.c);
  if (tx.type === 'title') return `<div class="shade"></div><div class="open"><div class="kick">${a}</div><h1>${b}</h1><div class="sub">${c}</div></div>`;
  if (tx.type === 'banner') return `<div class="sec"><span class="tag">${a}</span>${b ? `<span class="s2">${b}</span>` : ''}</div>`;
  if (tx.type === 'next') return `<div class="next"><div class="card2"><small>UP NEXT</small><b>${a}</b><i>${b}</i></div></div>`;
  return `<div class="cap"><div class="bar"></div><div class="tt">${a}${b ? `<b>${b}</b>` : ''}</div></div>`;
}
function seek(t, noScroll) { playhead = clamp(t, 0, Math.max(0, total - 0.001)); renderFrame(); if (!noScroll) keepPlayheadVisible(); }
let last = 0;
function tick(now) {
  if (!playing) return;
  const dt = (now - last) / 1000; last = now;
  // While a clip plays, the playhead follows the video itself, so the two never drift apart
  // (drifting made the editor jump the video back every second or so: a little hitch, worst in the Mac app).
  const v = activeV, it = activeIt;
  videoWait = !!(it && v && itemAt(playhead) === it && (v._starting || v.seeking || v.readyState < 3) && waitedFor < 1.5);
  waitedFor = videoWait ? waitedFor + dt : 0;
  if (videoWait) { /* hold the red line */ }
  else if (it && v && !v.paused && !v.seeking && v.readyState >= 3 && itemAt(playhead) === it) {
    const vt = it._start + (v.currentTime - it.in);
    playhead = Math.abs(vt - (playhead + dt)) < 0.5 ? Math.max(vt, playhead) : playhead + dt;
  } else { playhead += Math.max(0, dt - musicBehind); }
  musicBehind = 0;
  if (musicLead) { playhead += musicLead; musicLead = 0; }  // the music was ahead: catch up to it
  if (playhead >= total) { playhead = total - 0.001; togglePlay(false); }
  const w0 = performance.now(); renderFrame(); playSounds(playhead); keepPlayheadVisible(); logFrame(dt, performance.now() - w0);
  requestAnimationFrame(tick);
}
// Playback recorder: while a video plays, note what each player is doing, so hitches in the Mac app can be found
// (it uses Safari's engine, which acts differently from Chrome). Sent to the editor's log when playback stops.
// Off unless turned on for testing: localStorage.playlog = '1' in the editor's page, or Ctrl+Shift+L (switches it on or off).
let PLAYLOG_ON = (() => { try { return localStorage.getItem('playlog') === '1'; } catch (e) { return false; } })();
addEventListener('keydown', e => {
  if (!(e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l')) return;
  e.preventDefault(); PLAYLOG_ON = !PLAYLOG_ON;
  try { PLAYLOG_ON ? localStorage.setItem('playlog', '1') : localStorage.removeItem('playlog'); } catch (err) {}
  status(PLAYLOG_ON ? 'Playback recorder ON: press play, then stop' : 'Playback recorder off');
}, true);
let playLog = null;
function logEvt(kind, el) { if (playLog && playLog.ev.length < 4000) playLog.ev.push([+(performance.now() - playLog.t0).toFixed(0), +playhead.toFixed(2), kind, el._id || el._song || '?', +el.currentTime.toFixed(2)]); }
for (const v of vids) for (const k of ['seeking', 'waiting', 'stalled', 'pause', 'play', 'playing']) v.addEventListener(k, () => logEvt(k, v));
// each frame: time, red line, clip on screen, waiting, players, then: time since last frame (ms), time spent drawing (ms),
// the piece at the red line, and each music player [piece, where it is in the song, paused, ready, volume]
function logFrame(dt, work) {
  if (!playLog || playLog.fr.length > 20000) return;
  const at = itemAt(playhead);
  playLog.fr.push([+(performance.now() - playLog.t0).toFixed(0), +playhead.toFixed(3), activeIt && activeIt.id, videoWait ? 1 : 0,
    vids.map(v => [v._id || '', +v.currentTime.toFixed(3), v.paused ? 1 : 0, v.seeking ? 1 : 0, v.readyState, +(+v._wrap.style.opacity || 0).toFixed(2), v.muted ? 1 : 0]),
    +(dt * 1000).toFixed(1), +work.toFixed(1), at && at.id,
    [...clipAudio].map(([id, a]) => [id, +a.currentTime.toFixed(3), a.paused ? 1 : 0, a.readyState, +a.volume.toFixed(3)])]);
}
function togglePlay(on = !playing) {
  if (on) warmSounds(); else sfxAudio.forEach(a => { if (!a.paused) a.pause(); });
  if (on && !playing && PLAYLOG_ON) { playLog = { when: new Date().toISOString(), ua: navigator.userAgent, from: playhead, t0: performance.now(), ev: [], fr: [] }; status('Recording playback for Claude…'); }
  if (!on && playing && playLog) {
    fetch('/api/playlog', { method: 'POST', body: JSON.stringify(playLog) })
      .then(r => status(r.ok ? 'Playback recording saved for Claude' : 'Playback recording NOT saved (' + r.status + ')'))
      .catch(e => status('Playback recording NOT saved (' + e + ')'));
    playLog = null;
  }
  playing = on; $('#playBtn').textContent = playing ? '❚❚' : '▶';
  if (playing && libPlaying) { libAudio.pause(); libPlaying = null; if (libTab === 'music') renderLibrary(); }
  if (playing) { if (playhead >= total - 0.05) playhead = 0; last = performance.now(); requestAnimationFrame(tick); }
  if (playing) unlockVideos();
  renderFrame();
}

// Safari (and the Mac app) only lets a video with sound start if a person just pressed something, and only for the
// video started in that moment. So when they press play, start and stop every waiting video once, which unlocks them all.
function unlockVideos() {
  for (const v of vids) {
    if (!v.paused || v._unlocked) continue;
    const t = v.currentTime, m = v.muted;
    v.muted = false; v._unlocked = true;
    v.play().then(() => { if (!playing || v !== activeV) { v.pause(); v.currentTime = t; } v.muted = m; },
                  () => { v._unlocked = false; v.muted = m; });
  }
}

/* ---------- inspector ---------- */
let inspTimer = null;
function renderInspectorSoon() { clearTimeout(inspTimer); inspTimer = setTimeout(renderInspector, 0); }
function renderInspector() {
  const el = $('#inspector');
  if (sel && sel.pid) { const p = pieceById(sel.pid); if (p) sel.id = p.at; else sel = {type: 'item', id: sel.id}; }
  const it = sel && findItem(sel.id);
  document.body.classList.toggle('insProj', !it);  // simple mode shows the settings card only when something is picked
  if (!it) { sel = null; return renderProjectPanel(el); }
  if (sel.type === 'mclip') return renderPiecePanel(el);
  if (sel.type === 'song') return renderSongPanel(el, it);
  if (isSound(pieceById(sel.pid))) return renderSoundPanel(el, it, pieceById(sel.pid));
  if (isFx(pieceById(sel.pid))) return renderFxPanel(el, it, pieceById(sel.pid));
  if (sel.type === 'over') return renderOverPanel(el, it);
  const isClip = it.kind === 'clip';
  if (it.freeze) {
    const [clip, at] = it.src.split('@');
    let h = head('Freeze frame', 'The clip stops on this picture, then goes on. Change how long it holds here, or drag its end on the timeline.', '❄', 'item') +
      `<div class="sub">From ${esc(clip.replace(/\.[^.]+$/, ''))} at ${(+at).toFixed(1)} s · ${it._dur.toFixed(1)} s</div>` +
      field('How long', `<input type="number" step="0.1" min="0.3" data-f="dur" value="${it.dur}"> s`) +
      field('Stop the music while frozen', `<button class="switch${it.music === 0 ? ' on' : ''}" data-fzmusic title="Stop the music while frozen"></button>`);
    let fd = field('Into the next', `<select data-tkind>${TRANS_KINDS.map(k => `<option value="${k.id}"${transKind(it.transition || 'cut') === k ? ' selected' : ''}>${k.label}</option>`).join('')}</select>`);
    h += sect('fades', 'Fades and transitions', fd + (it.transition && it.transition !== 'cut' ? field('Length', `<input type="number" step="0.1" min="0.2" max="3" data-f="trans_len" value="${it.trans_len}"> s`) : ''));
    const ims = it.moves || [];
    h += sect('imoves', 'Movements' + (ims.length ? '<span class="dot"></span>' : ''), movesHTML(ims, ITEM_MOVES), {extra: ims.length || ''});
    h += colorGroup(it.color, 'item');
    el.innerHTML = h; return;
  }
  let h = head(it.src.replace(/\.[^.]+$/, ''), isClip
    ? 'Double-click the clip on the timeline to pick the part you want, or to zoom and move the picture. Drag its ends on the timeline to trim.'
    : 'Double-click the photo on the timeline to zoom and slowly move the picture.', isClip ? '🎞' : '🖼', 'item') +
    `<div class="sub">${isClip ? 'Video clip' : 'Photo'} · ${it._dur.toFixed(1)} s</div>`;
  if (!isClip) {
    h += field('How long', `<input type="number" step="0.1" min="0.5" data-f="dur" value="${it.dur}"> s`);
    if (LIVE[it.src]) h += field('Live Photo clip', `<input type="checkbox" data-live${it.live ? ' checked' : ''}>${tip(`Plays the photo's ${LIVE[it.src].dur.toFixed(1)} s moving clip instead of the still${LIVE[it.src].dur < 2 ? ' (it\'s short, so the still may look better)' : ''}. Turning it on sets the time to fit the clip.`)}`);
  }
  let snd = '';
  if (isClip) snd += field('Clip sound', `<input type="range" min="0" max="3" step="0.05" data-f="volume" value="${it.volume ?? 1}"><span>${Math.round((it.volume ?? 1) * 100)}%</span>`);
  snd += field('Music here', `<input type="range" min="0" max="1.5" step="0.05" data-f="music" value="${it.music ?? 1}"><span>${Math.round((it.music ?? 1) * 100)}%</span>`);
  if (!MC()) snd += field('New song here', `<select data-song>${songOptions(it.song || '', 'Keep the same song')}</select>`);
  h += sect('sound', '🔊 Sound', snd, {open: SECT.sound ?? true, tipText: '"Music here" makes the music louder or quieter during just this piece. 0% makes it silent here.'});
  if (isClip) h += sect('voice', '🎙 Voice', `<div class="voiceBox" data-src="${esc(it.src)}" data-clip="${it.id}">Checking…</div>`, {tipText: 'Take the room echo out of the talking, or keep only the voice when music was playing. It works on the whole recording, so every clip cut from it changes together.'});
  let fd = field('Fade in', `<input type="number" step="0.1" min="0" max="5" data-f="fade_in" value="${it.fade_in || 0}"> s`) +
    field('Fade out', `<input type="number" step="0.1" min="0" max="5" data-f="fade_out" value="${it.fade_out || 0}"> s`) +
    field('Into the next', `<select data-tkind>${TRANS_KINDS.map(k => `<option value="${k.id}"${transKind(it.transition || 'cut') === k ? ' selected' : ''}>${k.label}</option>`).join('')}</select>`);
  const tk = transKind(it.transition || 'cut');
  if (Object.keys(tk.v).length > 1) fd += field('Direction', `<select data-tdir>${DIRS.filter(d => tk.v[d[0]]).map(([d, l]) => `<option value="${d}"${transDir(it.transition) === d ? ' selected' : ''}>${l}</option>`).join('')}</select>`);
  if (tk.id === 'dip') {
    const dc = dipColor(it), pick = dc !== '#000000' && dc !== '#ffffff';
    fd += field('Color', `<select data-tcol><option value="#000000"${dc === '#000000' ? ' selected' : ''}>Black</option><option value="#ffffff"${dc === '#ffffff' ? ' selected' : ''}>White</option><option value="pick"${pick ? ' selected' : ''}>Another color…</option></select>${pick ? `<input type="color" data-tcolpick value="${dc}" title="Pick the color">` : ''}`);
  }
  if (it.transition !== 'cut') fd += field('Length', `<input type="number" step="0.1" min="0.2" max="3" data-f="trans_len" value="${it.trans_len}"> s`);
  const fadeOn = it.fade_in || it.fade_out || (it.transition && it.transition !== 'cut');
  h += sect('fades', 'Fades and transitions' + (fadeOn ? '<span class="dot"></span>' : ''), fd, {tipText: 'Fades go to and from black. You can also drag the small white tabs at the top corners of a clip on the timeline.'});
  const ims = it.moves || [];
  h += sect('imoves', 'Movements' + (ims.length ? '<span class="dot"></span>' : ''), movesHTML(ims, ITEM_MOVES), {extra: ims.length || '', tipText: 'Moves the whole picture: how it comes in, goes out, or keeps moving. You can also drag a movement from Effects › Movements onto it on the timeline.'});
  h += colorGroup(it.color, 'item');
  let w = '';
  const mine = PCS().filter(p => isWords(p) && p.at === it.id).sort((x, y) => x.off - y.off);
  mine.forEach(p => {
    const s = sel.pid === p.id, k = p.id, tx = {...txOf(p), start: p.off};
    w += `<div class="card${s ? ' sel' : ''}" data-tk="${k}">
      <div class="row2"><select data-t="type">${[['caption', 'Caption'], ['banner', 'Section banner'], ['title', 'Title card'], ['next', 'Up next card'], ...Object.entries(window.TITLE_STYLES || {}).map(([v, st]) => [v, '✨ ' + st.label])].map(([v, l]) => `<option value="${v}"${tx.type === v ? ' selected' : ''}>${l}</option>`).join('')}</select><button class="trash" data-del-text="${k}" title="Delete these words">${TRASH}</button></div>
      ${isAnim(tx) ? TITLE_STYLES[tx.type].fields.map((f, n) => `<div class="row2"><input type="text" data-t="${'abc'[n]}" value="${esc(tx['abc'[n]])}" placeholder="${esc(f)}"></div>`).join('') : `
      <div class="row2"><input type="text" data-t="a" value="${esc(tx.a)}" placeholder="${tx.type === 'title' ? 'Small yellow line' : 'Main words'}"></div>
      <div class="row2"><input type="text" data-t="b" value="${esc(tx.b)}" placeholder="${tx.type === 'caption' ? 'Second line (yellow, optional)' : tx.type === 'title' ? 'BIG WORD' : 'Small line (optional)'}"></div>
      ${tx.type === 'title' ? `<div class="row2"><input type="text" data-t="c" value="${esc(tx.c)}" placeholder="Bottom line"></div>` : ''}`}
      <div class="row2">Starts at <input type="number" step="0.1" data-t="start" value="${tx.start}" title="Seconds after this clip starts"> s, lasts <input type="number" step="0.1" min="0.5" data-t="len" value="${tx.len}"> s</div>
      ${posHTML(p.pos || {x: 0.5, y: 0.5}, {x: 0.5, y: 0.5}, 'data-tpos', `data-unpos="${k}"`)}<div class="row2 note">${rowName(p.row)}</div>${byClaude(p)}</div>`;
  });
  w += `<div class="row2"><select class="mini" data-add-any><option value="">+ Add words…</option><option value="caption">Caption</option><option value="banner">Section banner</option><option value="title">Title card</option><option value="next">Up next card</option>${Object.entries(window.TITLE_STYLES || {}).map(([v, st]) => `<option value="anim:${v}">✨ ${esc(st.label)}</option>`).join('')}</select></div>`;
  const nT = mine.length;
  h += sect('words', 'Words on screen', w, {open: sel.type === 'text' || (SECT.words ?? false), extra: nT || '', tipText: 'Captions, banners and titles that show over this piece. New words start at the red line.'});
  el.innerHTML = h + byClaude(it);
  if (sel.type !== 'item') el.querySelector(`.card.sel`)?.scrollIntoView({block: 'nearest'});
}
/* ---------- side panel for words, marks and shapes (2.0 drawing engine) ----------
   Its controls come from the kind (editor/engine.js "fields"). Each color sits right under what it colors and opens only
   when clicked: quick colors, your saved colors, any color, a hex box and Save. */
const savedColors = () => { try { return JSON.parse(localStorage.getItem('dm.colors') || '[]'); } catch (e) { return []; } };
const toHex = c => { c = String(c || '').trim().toLowerCase(); if (/^#[0-9a-f]{3}$/.test(c)) c = '#' + c.slice(1).split('').map(x => x + x).join(''); return /^#[0-9a-f]{6}$/.test(c) ? c : ''; };
const fxFmt = (f, v) => f === 'sec' ? (+v).toFixed(2).replace(/0$/, '') + ' s' : f === 'pct' ? Math.round(v * 100) + '%' : f === '%' ? Math.round(v) + '%' : f === 'shape' ? (v < 0.95 ? 'wide' : v > 1.05 ? 'tall' : 'even') : String(v);
function fxControl(f, k, attr) {  // one control. attr says what it changes (data-fxk="color", data-mk="len" ...)
  const v = k[f.k];
  if (f.t === 'text') return field(f.l, `<input type="text" ${attr} value="${esc(v ?? '')}">`);
  if (f.t === 'lines') return `<div class="field col"><label>${f.l}</label><textarea rows="4" ${attr}>${esc(v ?? '')}</textarea></div>`;
  if (f.t === 'select') return field(f.l, `<select ${attr}>${f.opts.map(([o, l]) => `<option value="${esc(o)}"${String(v) === String(o) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`);
  if (f.t === 'toggle') return field(f.l, `<button class="switch${v !== false && v ? ' on' : ''}" ${attr} data-switch title="${esc(f.l)}"></button>`);
  if (f.t === 'range' || f.t === 'size') {
    const [mn, mx, st, fm] = f.t === 'size' ? [0.4, 2.5, 0.05, 'pct'] : [f.min, f.max, f.step, f.fmt];
    const val = v ?? (f.t === 'size' ? 1 : mn);
    return field(f.l, `<input type="range" min="${mn}" max="${mx}" step="${st}" ${attr} data-fmt="${fm || ''}" value="${val}"${f.ends ? ` title="${esc(f.ends[0])} ↔ ${esc(f.ends[1])}"` : ''}><span>${fxFmt(fm, val)}</span>`);
  }
  if (f.t === 'font') return field(f.l, `<select ${attr}>${FX_FONTS.map(([o, l]) => `<option value="${esc(o)}" style="font-family:${esc(o || 'Inter')}"${(v || '') === o ? ' selected' : ''}>${esc(l)}</option>`).join('')}${v && !FX_FONTS.some(x => x[0] === v) ? `<option value="${esc(v)}" selected>${esc(v.split(',')[0].replace(/"/g, ''))}</option>` : ''}</select>`);
  if (f.t === 'dial') {
    const d = ((+v || 0) % 360 + 360) % 360;
    return field(f.l, `<div class="dial" ${attr} data-dial title="Drag around to turn"><i style="transform:rotate(${d}deg)"></i></div><input type="number" min="0" max="359" step="1" ${attr} value="${Math.round(d)}">°`);
  }
  if (f.t === 'color') {
    const c = toHex(v) || '#ffffff', sw = col => `<button class="csw" ${attr} data-setc="${col}" style="background:${col}" title="${col}"></button>`;
    const saved = savedColors();
    return `<details class="cdrop"><summary><i style="background:${c}"></i>${esc(f.l)}<span>${c}</span></summary><div class="cpop">
      <div class="cl">Quick colors</div><div class="crow">${FX_COLORS.map(sw).join('')}</div>
      ${saved.length ? `<div class="cl">Saved</div><div class="crow">${saved.map(sw).join('')}</div>` : ''}
      <div class="crow"><input type="color" ${attr} value="${c}" title="Any color"><input type="text" class="hex" ${attr} value="${c}" maxlength="7" title="Hex code, like #FFD23F"><button class="mini" data-savec="${c}">Save</button></div></div></details>`;
  }
  return '';
}
function renderSoundPanel(el, it, p) {
  const S = soundInfo(p.sound);
  let h = head(S.label, 'A sound effect. Drag it on the timeline to move it; the thin line is its main moment. Drag its ends to trim it.', '🔊', 'over') +
    `<div class="sub">${rowName(p.row)} · ${p.len.toFixed(1)} s</div>`;
  let main = field('Sound', `<select data-snd="sound">${SOUNDS.map(x => `<option value="${esc(x.file)}"${x.file === p.sound ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select> <button class="mini" data-sndplay>▶ Hear it</button>`) +
    field('Volume', `<input type="range" min="0" max="1.5" step="0.05" data-snd="vol" value="${p.vol ?? 1}"><span class="val">${Math.round((p.vol ?? 1) * 100)}%</span>`) +
    field('Starts at', `<input type="number" step="0.05" data-snd="off" value="${p.off}" title="Seconds after the clip under it starts"> s`);
  el.innerHTML = h + `<div class="card plain">${main}</div>` + byClaude(p);
}
function soundPanelChange(t) {
  const p = sel && pieceById(sel.pid); if (!isSound(p) || !t.dataset.snd) return false;
  const key = t.dataset.snd;
  if (key === 'sound') { const S = soundInfo(t.value), hit0 = soundInfo(p.sound).hit - (p.in || 0); p.sound = t.value; p.in = 0; p.len = r2(S.dur); p.off = r2(p.off + hit0 - S.hit); previewSound(p.sound, 0, p.vol ?? 1); renderInspectorSoon(); }
  else if (key === 'vol') { p.vol = r2(+t.value); t.nextElementSibling.textContent = Math.round(p.vol * 100) + '%'; }
  else if (key === 'off') p.off = r2(+t.value);
  layout(); renderTimeline(); changed(); return true;
}
$('#inspector').addEventListener('input', e => { if (soundPanelChange(e.target)) e.stopImmediatePropagation(); }, true);
$('#inspector').addEventListener('click', e => {
  const b = e.target.closest('[data-sndplay]'); if (!b) return;
  const p = sel && pieceById(sel.pid); if (isSound(p)) previewSound(p.sound, p.in || 0, p.vol ?? 1);
  e.stopImmediatePropagation();
}, true);
function renderFxPanel(el, it, p) {
  const kd = FXK(p.what), k = fxSettings(p), pos = fxPos(p), moves = fxMoves(p);
  const tipText = kd.group === 'marks' ? 'It draws itself on. Drag it on the picture to point at things, and drag its ends on the timeline to change how long it shows.'
    : kd.group === 'overall' ? 'It covers the whole picture. Drag its ends on the timeline to change how long it shows, or cover the whole video.'
    : 'Drag it on the picture to move it. Drag its ends on the timeline to change how long it shows.';
  let h = head(fxName(p), tipText, FX_ICON[kd.group], 'over') +
    `<div class="sub">${rowName(p.row)} · over ${esc(it.src.replace(/\.[^.]+$/, ''))}</div>`;
  let main = '';
  kd.fields.forEach(f => {
    if (f.show && !f.show(k)) return;
    main += f.t === 'size' ? fxControl(f, {size: pos.size}, 'data-fxp="size"') : fxControl(f, k, `data-fxk="${f.k}"`);
  });
  main += field('Starts at', `<input type="number" step="0.1" data-fxt="off" value="${p.off}" title="Seconds after the clip under it starts"> s`) + field('Lasts', `<input type="number" step="0.1" min="0.3" data-fxt="len" value="${p.len}"> s`);
  if (!(kd.full || (kd.fullIf && kd.fullIf(k)))) main += posHTML(pos, kd.pos, 'data-fxpos', 'data-fxhome');
  if (kd.group === 'maps') main += `<div class="note">Map: Natural Earth and US Census. Place data from GeoNames and © OpenStreetMap contributors.</div>`;
  if (kd.group === 'overall') main += `<div class="row2"><button class="mini" data-fxcover>Cover the whole video</button></div>`;
  h += `<div class="card plain">${main}</div>`;
  const mv = movesHTML(moves, FX_MOVES);
  h += sect('fxmoves', 'Movements', mv, {open: SECT.fxmoves ?? true, extra: moves.length || '', tipText: 'How it comes in, goes out, or keeps moving. You can also drag a movement from Effects › Movements onto it on the timeline.'});
  el.innerHTML = h + byClaude(p);
}
// Where words, a mark or a shape sits: 0, 0 is its usual spot; the numbers are parts of the frame in %, right and up are plus.
function posHTML(pos, home, attr, reset) {
  const x = Math.round((pos.x - home.x) * 100), y = Math.round((home.y - pos.y) * 100);
  return field('Spot', `<span class="spot">↔ <input type="number" step="1" ${attr}="x" value="${x}" title="Left and right, in % of the frame (right is plus)"> ↕ <input type="number" step="1" ${attr}="y" value="${y}" title="Up and down, in % of the frame (up is plus)"></span>${x || y ? `<button class="link" ${reset}>Reset</button>` : ''}`) +
    `<div class="note">0, 0 is its usual spot. Drag it on the picture to move it.</div>`;
}
// the movement cards (words, marks and shapes, and whole photos and clips): list = the moves that fit.
// Three folded groups, Coming in, All along and Going out (and At a moment for photo tricks), each with its own + Add.
const MV_WHEN = [['in', 'Coming in'], ['all', 'All along'], ['out', 'Going out'], ['at', 'At a moment']];
function movesHTML(moves, list) {
  return MV_WHEN.filter(([w]) => list.some(x => x.when === w)).map(([w, name]) => {
    const opts = list.filter(x => x.when === w);
    let mv = '';
    moves.forEach((m, i) => {
      if ((m.when || 'in') !== w) return;
      const mm = {...FX_MOVE_DEF, ...m};
      const own = opts.some(x => x.id === m.what) ? opts : [list.find(x => x.id === m.what) || {id: m.what, label: m.what}, ...opts];
      mv += `<div class="card plain mv"><div class="row2"><select data-mv="${i}" data-mk="what">${own.map(x => `<option value="${x.id}"${x.id === m.what ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select><button class="trash" data-mvdel="${i}" title="Take this movement off">${TRASH}</button></div>` +
        moveFields(mm).filter(f => f.k !== 'when' && (list === FX_MOVES || f.k !== 'from')).map(f => fxControl(f, mm, `data-mv="${i}" data-mk="${f.k}"`)).join('') + '</div>';
    });
    const n = moves.filter(m => (m.when || 'in') === w).length;
    mv += `<div class="row2"><select class="mini" data-mvadd><option value="">+ Add ${name.toLowerCase()}…</option>${opts.map(x => `<option value="${x.id}">${esc(x.label)}</option>`).join('')}</select></div>`;
    return sect('mv_' + w, name, mv, {extra: n || ''});
  }).join('');
}
// what the movement cards are working on: the selected words, mark or shape, or else the selected photo or clip
function mvTarget() {
  if (!sel) return null;
  const p = sel.pid && pieceById(sel.pid);
  if (isFx(p)) return {o: p, ms: fxMoves(p), start: p._start, len: p.len, list: FX_MOVES};
  const it = sel.type === 'item' && findItem(sel.id);
  return it ? {o: it, ms: it.moves || [], start: it._start, len: it._dur, list: ITEM_MOVES, item: true} : null;
}
const seekMove = (T, m) => seek(m.when === 'out' ? Math.max(T.start, T.start + T.len - (m.len || 0.6) - 0.3) : m.when === 'at' ? Math.max(T.start, T.start + (m.at || 0) - 0.4) : T.start + 0.01, true);
// a change to a movement card on a photo or clip
function itemMoveChange(t, value) {
  const T = mvTarget(); if (!T || !T.item) return false;
  const num = t.type === 'range' || t.type === 'number';
  const v = value !== undefined ? value : num ? +t.value : t.value;
  const i = +t.dataset.mv, ms = JSON.parse(JSON.stringify(T.ms)), key = t.dataset.mk; if (!ms[i]) return true;
  ms[i][key] = v;
  if (key === 'what') { const m = ITEM_MOVES.find(x => x.id === v); if (m) ms[i].when = m.when; }
  T.o.moves = ms;
  if (key === 'what' || key === 'when') renderInspectorSoon();
  if (key === 'when' || key === 'what' || key === 'len' || key === 'at') seekMove(T, ms[i]);
  if (t.type === 'range') t.nextElementSibling.textContent = fxFmt(t.dataset.fmt, v);
  renderFrame(); changed(); return true;
}
// changes from the panel: settings (data-fxk), size (data-fxp), time (data-fxt) and movements (data-mv + data-mk)
function fxPanelChange(t, value) {
  if (t.dataset.mv !== undefined && sel && sel.type === 'item' && !sel.pid) return itemMoveChange(t, value);
  const p = sel && pieceById(sel.pid); if (!isFx(p)) return false;
  const num = t.type === 'range' || t.type === 'number' || t.dataset.dial !== undefined;
  const v = value !== undefined ? value : num ? +t.value : t.value;
  if (t.dataset.fxk) {
    const key = t.dataset.fxk, f = FXK(p.what).fields.find(x => x.k === key);
    if (f && f.t === 'color') { const hx = toHex(v); if (!hx) return true; p.set = {...fxSettings(p), [key]: hx}; }
    else if (f && f.t === 'dial') p.set = {...fxSettings(p), [key]: ((Math.round(v) % 360) + 360) % 360};
    else p.set = {...fxSettings(p), [key]: v};
    if (isMap(p.what) && (key === 'from' || key === 'to')) { delete p.set[key + 'LL']; delete p.set.road; clearTimeout(fxPanelChange.mapT); fxPanelChange.mapT = setTimeout(() => { mapSpots(p); }, 700); }
    if (isMap(p.what) && (key === 'roads' || key === 'plane')) { delete p.set.road; if (key === 'roads' && v) status('Looking up the roads…'); mapSpots(p); }
    if (f && f.t === 'color') { const d = t.closest('details'); if (d) { d.querySelector('summary i').style.background = p.set[key]; d.querySelector('summary span').textContent = p.set[key]; } }
    if (f && (f.t === 'select' || f.t === 'toggle')) renderInspectorSoon();
  } else if (t.dataset.fxp) p.pos = {...fxPos(p), size: v};
  else if (t.dataset.fxpos) { const h = FXK(p.what).pos; p.pos = {...fxPos(p), [t.dataset.fxpos]: r4(t.dataset.fxpos === 'x' ? h.x + v / 100 : h.y - v / 100)}; }
  else if (t.dataset.fxt) { if (t.dataset.fxt === 'off') p.off = v; else p.len = Math.max(0.3, v); layout(); renderTimeline(); }
  else if (t.dataset.mv !== undefined) {
    const i = +t.dataset.mv, ms = JSON.parse(JSON.stringify(fxMoves(p))), key = t.dataset.mk; if (!ms[i]) return true;
    ms[i][key] = v;
    if (key === 'what') { const m = FX_MOVES.find(x => x.id === v); if (m) ms[i].when = m.when; }
    p.moves = ms;
    if (key === 'what' || key === 'when') renderInspectorSoon();
    if (key === 'when' || key === 'what' || key === 'len') { const m = ms[i]; seek(m.when === 'out' ? Math.max(p._start, p._start + p.len - (m.len || 0.6) - 0.3) : p._start + 0.01, true); }
  } else return false;
  if (t.type === 'range') t.nextElementSibling.textContent = fxFmt(t.dataset.fmt, v);
  if (t.dataset.dial === undefined && t.type === 'number' && t.previousElementSibling && t.previousElementSibling.dataset.dial !== undefined) t.previousElementSibling.firstChild.style.transform = `rotate(${v}deg)`;
  renderFrame(); changed(); return true;
}
$('#inspector').addEventListener('input', e => { if (fxPanelChange(e.target)) e.stopImmediatePropagation(); }, true);
$('#inspector').addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.mvadd !== undefined && t.value) {
    const T = mvTarget(), m = T && T.list.find(x => x.id === t.value); t.value = '';
    if (!m) return;
    const at = T.item ? r1(clamp(playhead - T.start, 0, Math.max(0, T.len - 0.5))) : 0;
    commit(() => { T.o.moves = [...T.ms, m.when === 'at' ? {what: m.id, when: 'at', at, len: 1, close: 1.35, quick: 0.12} : {what: m.id, when: m.when, len: 0.6}]; });
    seekMove(T, m); if (!playing) togglePlay(true);
  }
});
$('#inspector').addEventListener('click', e => {
  const t = e.target.closest('button,[data-dial]'); if (!t) return;
  if (t.dataset.mvdel !== undefined) { const T = mvTarget(); if (T && T.item) { const i = +t.dataset.mvdel; commit(() => { T.o.moves = T.ms.filter((_, n) => n !== i); if (!T.o.moves.length) delete T.o.moves; }); e.stopImmediatePropagation(); return; } }
  const p = sel && pieceById(sel.pid); if (!isFx(p)) return;
  if (t.dataset.setc) { pushUndo(); fxPanelChange(t, t.dataset.setc); e.stopImmediatePropagation(); return; }
  if (t.dataset.switch !== undefined) { pushUndo(); fxPanelChange(t, !t.classList.contains('on')); e.stopImmediatePropagation(); return; }
  if (t.dataset.savec) {
    const c = toHex(fxSettings(p)[t.closest('.cpop').querySelector('.hex').dataset.fxk]) || t.dataset.savec;
    localStorage.setItem('dm.colors', JSON.stringify([c, ...savedColors().filter(x => x !== c)].slice(0, 16)));
    status('Saved that color. It shows under Saved on every color.'); renderInspector(); e.stopImmediatePropagation(); return;
  }
  if (t.dataset.mvdel !== undefined) { const i = +t.dataset.mvdel; commit(() => { p.moves = fxMoves(p).filter((_, n) => n !== i); }); e.stopImmediatePropagation(); return; }
  if (t.dataset.fxcover !== undefined) { commit(() => { const it0 = P.items[0]; if (it0) { p.at = it0.id; p.off = 0; p.len = r2(Math.max(0.3, total)); p._start = 0; if (!fits(p.row, 0, p.len, p)) p.row = freeRow(rowKind(p.row), 0, p.len, p, p.row); } }); e.stopImmediatePropagation(); return; }
  if (t.dataset.fxhome !== undefined) { commit(() => { const s2 = fxPos(p).size; if (s2 && s2 !== 1) p.pos = {...FXK(p.what).pos, size: s2}; else delete p.pos; }); e.stopImmediatePropagation(); }
}, true);
// the tilt dial: drag around it to turn the words
$('#inspector').addEventListener('pointerdown', e => {
  const d = e.target.closest('[data-dial]'); if (!d) return;
  e.preventDefault(); pushUndo();
  const r = d.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const turn = ev => {
    let a = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90; a = Math.round((a + 360) % 360);
    if (ev.shiftKey) a = Math.round(a / 15) * 15 % 360;
    d.firstChild.style.transform = `rotate(${a}deg)`; const n = d.nextElementSibling; if (n) n.value = a;
    fxPanelChange(d, a);
  };
  turn(e);
  const up = () => { removeEventListener('pointermove', turn); removeEventListener('pointerup', up); };
  addEventListener('pointermove', turn); addEventListener('pointerup', up);
});
function renderOverPanel(el, it) {
  const ov = pieceById(sel.pid), k = ov && ov.id;
  if (!ov) { sel = {type: 'item', id: it.id}; return renderInspector(); }
  let h = head(ov.src.replace(/\.[^.]+$/, ''), 'This covers part of the clip under it while that clip\'s sound keeps going. Double-click it on the timeline to zoom and move the picture.', '⧉', 'over') +
    `<div class="sub">${rowName(ov.row)} · on top of ${esc(it.src.replace(/\.[^.]+$/, ''))}</div><div class="card plain" data-ok="${k}">` +
    field('Starts at', `<input type="number" step="0.1" data-o="start" value="${ov.off}" title="Seconds after the clip under it starts"> s`) +
    field('Lasts', `<input type="number" step="0.1" min="0.5" data-o="len" value="${ov.len}"> s`) +
    (isPhoto(ov.src) ? '' : field('Starts in video', `<input type="number" step="0.1" min="0" data-o="in" value="${ov.in || 0}"> s`)) +
    (LIVE[ov.src] ? field('Live Photo clip', `<input type="checkbox" data-olive${ov.live ? ' checked' : ''}>`) : '') +
    `<div class="pair"><button data-motion-over="${k}">${MICON} Move the picture</button></div></div>`;
  h += colorGroup(ov.color, 'over');
  el.innerHTML = h + byClaude(ov);
}
const pct = v => Math.round(v * 100) + '%';
function slider(attr, val, max) { return `<input type="range" min="0" max="${max}" step="0.05" ${attr} value="${val}"><span>${pct(val)}</span>`; }
function renderSongPanel(el, it) {
  const sp = spanAt(it._start), owner = sp.owner;
  el.innerHTML = head(songShort(sp.name), '', '♪') + `<div class="sub">${fmt(sp.start)} to ${fmt(sp.end)}</div>
    ${field('Song', `<select data-sname>${songOptions(sp.name, owner ? 'Keep the song before' : 'No music')}</select>`)}
    ${field('Volume', slider('data-sv', owner ? (owner.song_vol ?? 1) : (P.music.track_vol ?? 1), 2))}
    ${owner && sp.end >= total - 1e-6 ? field('End on its ending', `<input type="checkbox" data-send${owner.song_end ? ' checked' : ''}>${tip('The song starts partway in, so its real ending lands right as the video ends.')}`) : ''}
    ${field('Music here', slider('data-f="music"', it.music ?? 1, 1.5))}` + musicSect();
}
const resetMove = w => { if (w.style.transform) w.style.transform = ''; if (w.style.clipPath) w.style.clipPath = ''; if (w.style.filter) w.style.filter = ''; if (w.style.webkitMaskImage) { w.style.webkitMaskImage = ''; w.style.maskImage = ''; } w._mv = ''; };
// 2.0 movements on a whole photo or clip (engine.js itemPose: the same numbers the finished video uses)
function itemMove(w, item, lt, opacity) {
  if (!item.moves || !item.moves.length || !window.itemPose) { w._mv = ''; return opacity; }
  const P = itemPose(item.moves, lt, item._dur);
  w._mv = `translate(${P.x * 100}%,${P.y * 100}%) rotate(${P.r}deg) scale(${P.s})`;
  w.style.transform = w._mv;
  w.style.filter = P.blur > 0.01 ? `blur(${P.blur * stage.clientWidth / 1920}px)` : '';
  return opacity * P.op;
}
function colorGroup(c, target) {
  c = c || {};
  const sl = (k, label, lo, hi) => field(label, `<input type="range" min="-1" max="1" step="0.05" data-col="${k}" value="${c[k] || 0}" title="${lo} ↔ ${hi}"><span>${Math.round((c[k] || 0) * 100)}</span>`);
  return sect('color', 'Color' + (hasColor(c) ? '<span class="dot"></span>' : ''),
    sl('b', 'Brightness', 'darker', 'brighter') + sl('c', 'Contrast', 'softer', 'punchier') + sl('w', 'Warmth', 'cooler', 'warmer') + sl('s', 'Color', 'gray', 'bold') +
    `<div class="pair"><button class="primary" data-cauto>✨ Auto fix</button><button data-cclear>Back to normal</button></div>` +
    (target === 'item' ? `<div class="links"><button class="link" data-ccopy="near">Copy this look to the pieces next to it</button><button class="link" data-ccopy="day">Copy this look to this whole day</button></div>` : ''),
    {tipText: 'Auto fix evens out a dark or washed-out picture. Slide anything back to 0 to undo just that part.'});
}
const dayOf = src => { const x = LIB.videos.find(v => v.name === src) || LIB.photos.find(v => v.name === src); return x && x.when ? x.when.slice(0, 5) : null; };
function dragFade(e, it, which) {
  e.preventDefault(); e.stopPropagation(); pushUndo(); dragging = true;
  const x0 = e.clientX, key = which === 'in' ? 'fade_in' : 'fade_out', orig = it[key] || 0;
  const move = ev => {
    const dt = (ev.clientX - x0) / pps * (which === 'in' ? 1 : -1);
    it[key] = r1(clamp(orig + dt, 0, Math.min(5, it._dur / 2)));
    if (it[key] < 0.1) it[key] = 0;
    renderTimeline(); seek(which === 'in' ? it._start + 0.01 : it._start + it._dur - Math.max(0.05, it[key] / 2), true);
    status(`Fade ${which === 'in' ? 'in from' : 'out to'} black: ${it[key].toFixed(1)} s`);
  };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); dragging = false; sel = {type: 'item', id: it.id}; refresh(); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}
// New words at time t: v is caption, banner, title, next, or anim:<style from titles.js>.
// row: the Words row it was dropped on. cover: dropped right on a clip, so the words last as long as that clip.
const WORD_DEFS = {caption: ['New caption', ''], banner: ['NEW SECTION', ''], title: ['SMALL TAG', 'BIG TITLE', 'A LINE UNDER IT'], next: ['NEXT PLACE', 'PART 2']};
function wordsFor(it, v) {
  if (v.startsWith('anim:')) { const type = v.slice(5), d = TITLE_STYLES[type].defaults; return {what: type, set: {a: d[0] || '', b: d[1] || '', c: d[2] || ''}, len: Math.min(5, Math.max(2, r1(it._dur)))}; }
  const d = WORD_DEFS[v]; return {what: v, set: {a: d[0], b: d[1], ...(v === 'title' ? {c: d[2]} : {})}, len: v === 'banner' ? 4 : 3.5};
}
// A new words, mark or shape piece (2.0 drawing engine) with everything spelled out, so the video file says what it is
function fxFor(v) { const kd = FXK(v); return {what: v, len: kd.len, set: JSON.parse(JSON.stringify(kd.set)), moves: JSON.parse(JSON.stringify(kd.moves))}; }
// Captions: listen to the clip (edits/words.py) and time every word to the voice. A photo, or a clip with no talking,
// gets sample words you can change.
async function addCaptions(it, v, t, row) {
  if (it.kind !== 'clip') { status('Captions follow what people say, so drop them on a video clip with talking.'); return; }
  status('Listening to the clip for the words…');
  let ws = [];
  try { ws = (await fetch('/api/words?src=' + encodeURIComponent(it.src)).then(r => r.json())).words || []; } catch (e) { ws = []; }
  ws = ws.filter(w => w[1] >= it.in - 0.05 && w[1] < it.out);
  if (!ws.length) { addFx(it, v, t, row, true); status('I didn\'t hear talking in this clip, so these are sample words. Type your own in the side panel.'); return; }
  const st = Math.max(0, ws[0][1] - it.in - 0.1), z = it.in + st;
  const w = fxFor(v); w.set.w = ws.map(x => [x[0], r2(x[1] - z), r2(Math.min(x[2], it.out) - z)]); w.set.a = ws.map(x => x[0]).join(' ');
  w.len = r1(Math.min(it._dur - st, w.set.w[w.set.w.length - 1][2] + 0.6));
  let p; const want = rowKind(row) === 'words' ? row : 'words';
  commit(() => { p = newPieceOn(it, r2(st), w, want); sel = {type: 'text', pid: p.id, id: it.id}; });
  seek(it._start + st + 0.05, true); if (!playing) togglePlay(true);
  status(`Captions: ${w.set.w.length} words, timed to the voice. Change the words or the look in the side panel.`);
}
function addFx(it, v, t, row, plain) {
  if (!plain && FXK(v).group === 'captions') return addCaptions(it, v, t, row);
  const w = fxFor(v), home = FXK(v).row, want = rowKind(row) === home ? row : home;
  const st = r1(clamp(t - it._start, 0, Math.max(0, it._dur - 0.3)));
  let p;
  commit(() => { p = newPieceOn(it, st, w, want); sel = {type: home === 'words' ? 'text' : 'over', pid: p.id, id: it.id}; });
  if (rowKind(row) === home && p.row !== row) status(`That spot was taken, so it went on ${rowName(p.row)}`);
  else if (rowKind(row) !== home) status(`${fxName(p)} goes on ${rowName(p.row)}`);
  seek(it._start + st + Math.min(1.2, w.len * 0.5), true);
}
function addWords(it, v, t, row = 'words', cover = false) {
  const w = wordsFor(it, v), anim = v.startsWith('anim:');
  let st = r1(clamp(t - it._start, 0, Math.max(0, it._dur - (anim ? w.len : 1))));
  if (cover) { st = 0; w.len = r1(it._dur); }
  let p;
  commit(() => { p = newPieceOn(it, st, w, rowKind(row) === 'words' ? row : 'words'); sel = {type: 'text', pid: p.id, id: it.id}; });
  if (p.row !== row && rowKind(row) === 'words') status(`That spot was taken, so the words went on ${rowName(p.row)}`);
  seek(it._start + st + (anim ? Math.min(2, w.len / 2) : 0.05), true);
}
/* Voice (2026-12-20): take the echo out, keep only the voice, or fix one doubled line, from buttons.
   The clean-up works on a whole recording, so every clip cut from it changes together ("Only this clip" for the
   rare exception). The video's own settings list every recording in it, so it can all be done before cutting. */
const VTAG = / \((clean voice( strong| \d+)?|voice only)\)(?=\.[^.]+$)/;
const baseOf = n => n.replace(VTAG, '');
const isFixed = n => / \(clean voice \d+\)(?=\.[^.]+$)/.test(n);
const VLABEL = {base: 'the sound as recorded', light: 'echo removed', strong: 'echo removed', split: 'music stripped'};
const ADDED = new Set();  // voice tools added from the panel this visit (say "ready" once)
// A voice tool that isn't on this Mac yet: its switch is grayed out, with an offer to add it (and a ✕ while it's added)
function addOffer(k, a) {
  const name = k === 'clean' ? 'Remove echo' : 'Strip music', j = a.job;
  if (j && j.state === 'running') return `<div class="vjob jobBox"><button class="jobX" data-addstop="${k}" title="Stop adding it. Nothing is kept.">✕</button>Adding ${name}… this takes about ${a.mins} minutes. You can keep editing.</div>`;
  const why = j && j.state === 'failed' ? `<div class="vnote err">That didn't finish. ${esc(j.note || '')} You can try again.</div>` : '';
  return why + `<div class="vadd">${name} is a free add-on I can set up on this Mac. It uses about ${a.gb} GB of space and takes about ${a.mins} minutes to download. <button class="vsm" data-add="${k}">Add it</button></div>`;
}
const VSTOP = new Set();  // recordings whose clean-up was just stopped with the ✕ (say so once)
const VWANT = {};  // recording -> what to do when its clean-up finishes {kind, clip, only}
let voiceTimer = null;
function voiceSect() {
  const recs = [...new Set(P.items.filter(x => x.kind === 'clip').map(x => baseOf(x.src)))];
  if (!recs.length) return '';
  return sect('voice', '🎙 Voice clean-up', '<p class="vhint">Clean up the sound of each recording. Every clip cut from a recording changes together.</p>' +
    recs.map(r => `<div class="voiceBox" data-src="${esc(r)}">Checking…</div>`).join(''), {extra: recs.length});
}
function vGroup(base) { return P.items.filter(x => x.kind === 'clip' && baseOf(x.src) === base); }
function vKindOf(name, vi) { return name === vi.base ? 'base' : name === vi.light ? 'light' : name === vi.strong ? 'strong' : name === vi.split ? 'split' : isFixed(name) ? 'fixed' : 'base'; }
async function fillVoice() {
  const boxes = [...document.querySelectorAll('.voiceBox')]; let running = false;
  for (const box of boxes) {
    const vi = await fetch('/api/voice?src=' + encodeURIComponent(box.dataset.src)).then(r => r.json()).catch(() => null);
    if (!vi || !box.isConnected) continue;
    const clip = box.dataset.clip && findItem(box.dataset.clip), grp = vGroup(vi.base), plain = grp.filter(x => !isFixed(x.src));
    const job = vi.job, want = VWANT[vi.base];
    if (job && job.state === 'running') running = true;
    if (Object.values(vi.add || {}).some(a => a.job && a.job.state === 'running')) running = true;
    if (Object.entries(vi.add || {}).some(([k, a]) => a.job && a.job.state === 'done' && !ADDED.has(k))) {  // just finished adding one
      Object.entries(vi.add).forEach(([k, a]) => { if (a.job && a.job.state === 'done' && !ADDED.has(k)) { ADDED.add(k); status((k === 'clean' ? 'Remove echo' : 'Strip music') + ' is ready to use.'); } });
    }
    if (job && job.state === 'done' && want && job.made) {  // what they asked for is ready: use it now
      delete VWANT[vi.base]; LIB = await fetch('/api/library').then(r => r.json()); LIB.videos.forEach(v => VDUR[v.name] = v.dur);
      const tgt = want.kind === 'line' ? [findItem(want.clip)].filter(Boolean) : want.only ? [findItem(want.clip)].filter(Boolean) : plain;
      pushUndo(); tgt.forEach(x => { x.src = job.made; }); refresh();
      status(want.kind === 'line' ? 'Fixed that line. Have a listen.' : `Done. ${tgt.length} clip${tgt.length > 1 ? 's' : ''} now use the cleaned sound. Have a listen.`);
      return fillVoice();
    }
    const cur = clip ? clip.src : (plain[0] || grp[0] || {src: vi.base}).src, ck = vKindOf(cur, vi);
    const have = new Set(vi.have), mins = s => Math.max(1, Math.round(s / 60));
    const btn = (k, label, title) => `<button class="vb${ck === k ? ' on' : ''}" data-vuse="${k}" title="${esc(title)}">${label}</button>`;
    let h = `<div class="vrec"><b>${esc(vi.base.replace(/\.[^.]+$/, ''))}</b> · ${grp.length} clip${grp.length > 1 ? 's' : ''}</div>`;
    if (job && job.state === 'running') {
      const left = Math.max(0, job.est - job.elapsed), pct = Math.min(97, 100 * job.elapsed / job.est);
      h += `<div class="vjob jobBox"><button class="jobX" data-vstop title="Stop this. Your clips stay as they are.">✕</button><div class="vbar"><i style="width:${pct}%"></i></div>${{light: 'Removing echo', strong: 'Removing echo', line: 'Cleaning this clip again', split: 'Stripping the music'}[job.kind]}… about ${mins(left)} min left. You can keep editing.</div>`;
    } else if (job && job.state === 'stopped' && VSTOP.has(vi.base)) { h += '<div class="vnote">Stopped. Your clips are just as they were.</div>'; VSTOP.delete(vi.base); }
    else if (job && job.state === 'failed') h += `<div class="vnote err">That stopped before it finished. ${esc(job.note.split('\n').pop())}</div>`;
    else {  // plain switches, like the rest of the panel (the owner's wording, 2026-12-21)
      const sw = (k, on) => `<input type="checkbox" data-vsw="${k}"${on ? ' checked' : ''}>`;
      h += field('Remove echo', (vi.can_clean ? sw('light', ['light', 'strong', 'fixed'].includes(ck)) : '<input type="checkbox" disabled>') + tip('Takes the room echo and hiss out of the talking. Turn it off to go back to the sound as it was recorded.'));
      if (!vi.can_clean) h += addOffer('clean', vi.add.clean);
      h += field('Strip music from clip', (vi.can_split ? sw('split', ck === 'split') : '<input type="checkbox" disabled>') + tip('If music was already playing when this was filmed, this takes that music out and keeps the voice, so it won\'t clash with the music you add.'));
      if (!vi.can_split) h += addOffer('split', vi.add.split);
      if (clip && grp.length > 1) h += field('Only this clip', '<input type="checkbox" data-vonly>' + tip(`Off: all ${grp.length} clips from this recording change together${grp.length - plain.length ? ' (except ones cleaned on their own)' : ''}. On: only this clip changes.`));
      const alt = ck !== 'base' ? cur : null;
      h += '<div class="vrow">' + (alt ? `<button class="vsm" data-vhear="${esc(alt)}" data-vbase="${esc(vi.base)}">▶ Hear the difference</button>${tip('Plays 4 seconds as it was recorded, then the same 4 seconds cleaned up, so you can tell if it helped.')}` : '') +
        (clip && ['light', 'strong'].includes(ck) && vi.can_clean ? `<button class="vsm" data-vline>Clean this clip again</button>${tip('Does this clip sound doubled or warbly after removing echo? This cleans just this clip by itself, which usually fixes it.')}` : '') + '</div>';
      if (!vi.have.length) h += `<div class="vnote">The first clean-up takes about ${mins(vi.base && (VDUR[vi.base] || 60) * 1.1 + 30)} min. You can keep editing while it works.</div>`;
      if (grp.length - plain.length) h += `<div class="vnote">${grp.length - plain.length} clip${grp.length - plain.length > 1 ? 's were' : ' was'} cleaned on its own and stay${grp.length - plain.length > 1 ? '' : 's'} as ${grp.length - plain.length > 1 ? 'they are' : 'it is'}.</div>`;
    }
    box.innerHTML = h; box.dataset.base = vi.base;
  }
  clearTimeout(voiceTimer); if (running) voiceTimer = setTimeout(fillVoice, 2000);
}
new MutationObserver(() => { if (document.querySelector('.voiceBox:not([data-base])')) { clearTimeout(voiceTimer); voiceTimer = setTimeout(fillVoice, 50); } }).observe($('#inspector'), {childList: true, subtree: true});
$('#inspector').addEventListener('click', async e => {
  const box = e.target.closest('.voiceBox'); if (!box || !box.dataset.base) return;
  const base = box.dataset.base, clip = box.dataset.clip && findItem(box.dataset.clip), only = !!box.querySelector('[data-vonly]:checked');
  const vi = await fetch('/api/voice?src=' + encodeURIComponent(base)).then(r => r.json());
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.add) { await fetch('/api/voice-add?what=' + b.dataset.add, {method: 'POST'}); return fillVoice(); }
  if (b.dataset.addstop) { await fetch('/api/voice-add-stop?what=' + b.dataset.addstop, {method: 'POST'}); status('Stopped. Nothing was added.'); return fillVoice(); }
  if (b.dataset.vstop !== undefined) {
    delete VWANT[base]; VSTOP.add(base);
    await fetch('/api/voice-stop?src=' + encodeURIComponent(base), {method: 'POST'});
    status('Stopped. Your clips are just as they were.'); return fillVoice();
  }
  if (b.dataset.vhear !== undefined) return hearVoice(base, b.dataset.vhear, clip || vGroup(base)[0]);
  if (b.dataset.vline !== undefined && clip) {
    VWANT[base] = {kind: 'line', clip: clip.id};
    const r = await fetch(`/api/voice-start?kind=line&src=${encodeURIComponent(clip.src)}&a=${clip.in}&b=${clip.out}`, {method: 'POST'}).then(r => r.json());
    if (!r.ok) { delete VWANT[base]; status(r.note === 'not set up' ? 'The clean-up isn\'t set up on this Mac.' : r.note); }
    return fillVoice();
  }
  if (b.dataset.vuse) vUse(box, b.dataset.vuse);
});
$('#inspector').addEventListener('change', e => {
  const sw = e.target.closest('[data-vsw]'), box = sw && sw.closest('.voiceBox'); if (!box || !box.dataset.base) return;
  vUse(box, sw.checked ? sw.dataset.vsw : 'base');
});
async function vUse(box, k) {
  const base = box.dataset.base, clip = box.dataset.clip && findItem(box.dataset.clip), only = !!box.querySelector('[data-vonly]:checked');
  const vi = await fetch('/api/voice?src=' + encodeURIComponent(base)).then(r => r.json());
  const name = k === 'base' ? vi.base : vi[k], grp = vGroup(base).filter(x => !isFixed(x.src) || k === 'base');
  if (k === 'base' || vi.have.includes(k)) {
    const tgt = only && clip ? [clip] : grp; pushUndo(); tgt.forEach(x => { x.src = name; }); refresh();
    return status(k === 'base' ? 'Back to the sound as it was recorded.' : `${VLABEL[k][0].toUpperCase() + VLABEL[k].slice(1)} on ${tgt.length} clip${tgt.length > 1 ? 's' : ''}.`);
  }
  VWANT[base] = {kind: k, clip: clip && clip.id, only};
  const r = await fetch(`/api/voice-start?kind=${k}&src=${encodeURIComponent(base)}`, {method: 'POST'}).then(r => r.json());
  if (!r.ok) { delete VWANT[base]; status(r.note === 'not set up' ? 'That isn\'t set up on this Mac.' : r.note); }
  fillVoice();
}
let vAudio = null;
async function hearVoice(base, alt, clip) {
  if (vAudio) { vAudio.pause(); vAudio = null; }
  if (playing) togglePlay(false);
  const inClip = clip && playhead >= clip._start && playhead < clip._start + clip._dur;
  const t = clip ? clip.in + (inClip ? playhead - clip._start : 0) : 0;
  for (const [n, word] of [[base, 'Before (original)'], [alt, 'After (cleaned)']]) {
    status('▶ ' + word + '…');
    const a = vAudio = new Audio(prevURL(n)); a.currentTime = t;
    await new Promise(res => { a.addEventListener('canplay', res, {once: true}); a.addEventListener('error', res, {once: true}); setTimeout(res, 3000); });
    if (vAudio !== a) return;
    a.play().catch(() => {}); await new Promise(res => setTimeout(res, 4000)); a.pause();
    if (vAudio !== a) return;
  }
  vAudio = null; status('That was before, then after.');
}
function field(label, inner) { return `<div class="field"><label>${label}</label>${inner}</div>`; }
function renderProjectPanel(el) {
  el.innerHTML = head(P.title || NAME, '', '🎬') + `<div class="sub">${P.items.length} pieces · ${fmtShort(total)} long</div>` +
    briefSect() +
    sect('start', 'How the editor works', `<ul class="howto">
      <li>Drag from the library onto the timeline to add.</li>
      <li>Drag clips to reorder. Drag their ends to trim.</li>
      <li>Click a clip to change its sound, fades, color and words.</li>
      <li>Double-click a clip to pick the part or move the picture.</li>
      <li>Space plays. B splits. Delete removes. ⌘Z undoes.</li>
      <li>Ask Claude to make changes for you.</li></ul>
      <button class="wide" data-tour>Show me around</button>`) +
    musicSect() + voiceSect();
}
// The brief: what this video is for. Claude fills it in when you start and reads it before every change (2026-12-04).
const BRIEF = [['for', 'What it\'s for', 'Like: a recap of our lake week for the family'], ['who', 'Who will watch', 'Like: grandparents, our kids'],
  ['length', 'How long', 'Like: about 3 minutes'], ['feel', 'The feel', 'Like: warm and fun, not too fast'],
  ['examples', 'Videos like it (links)', 'Paste YouTube links, one per line'], ['more', 'Anything else', 'Must-have moments, music you love or hate']];
function briefSect() {
  const b = P.brief || {}, filled = BRIEF.filter(([k]) => (Array.isArray(b[k]) ? b[k].length : b[k])).length;
  if (!filled) return '';  // hidden until Claude fills it in from your talk (talk, don't fill in boxes)
  return sect('brief', '📝 Brief', BRIEF.map(([k, label, ph]) =>
    `<label class="bf"><span>${label}</span><textarea class="brief" data-brief="${k}" rows="${k === 'examples' || k === 'more' ? 2 : 1}" placeholder="${esc(ph)}">${esc(Array.isArray(b[k]) ? b[k].join('\n') : b[k] || '')}</textarea></label>`).join(''),
    {open: SECT.brief ?? !P.items.length, extra: filled ? `${filled}/6` : '', tipText: 'What this video is for. Claude asks about it when you start, fills it in, and reads it before every change. Change anything here.'});
}
// An empty video shows how to get to a first draft. Voice first: you share your vision out loud
// and Claude asks the questions, one at a time. The questions are shown here so you can see them while you talk.
const folderKey = () => 'folder:' + OPEN_PROJECT + ':' + NAME;
function showStartSteps() {
  let el = $('#startSteps');
  if (!P || P.items.length) { if (el) el.hidden = true; return; }
  if (!el) { el = document.createElement('div'); el.id = 'startSteps'; $('#viewer').appendChild(el); }
  const folder = localStorage.getItem(folderKey()) || '';
  const examples = (P.brief && P.brief.examples) || [];
  const opener = `Let's make a video in Director. Project: "${$('#projName').textContent}", ${NAME}.${folder ? ' My photos and videos are in: ' + folder : ''}`;
  el.hidden = false;
  const html = `<div class="ss"><h2>Let's make your first draft</h2>
    <ol>
      <li><b>Share your vision with Claude.</b><span>Click Talk and just talk, like you're telling a friend. Claude will ask things like:</span>
        <ul class="qs"><li>What's this video about, and who's it for?</li><li>About how long, and what feel: fun, calm, emotional?</li>
          <li>Any moments or people that have to be in it?</li></ul>
        <span><button class="big primary" data-start-chat>🎤 Talk to Claude</button></span></li>
      <li><b>Show Claude a video you love.</b><span>This helps more than anything else. Paste a YouTube link with the feel you want, and Claude will match its pace, music and style.</span>
        <span class="linkrow"><input id="exampleLink" type="url" placeholder="Paste a YouTube link here"><button class="mini" data-add-example>Add</button></span>
        ${examples.length ? `<span class="examples">${examples.map(u => `<span class="picked">✓ ${esc(linkTitles[u] || u)}</span>`).join('')}</span>` : ''}</li>
      <li><b>Put your photos and videos in one folder, then choose it.</b><span>Claude copies them in. Your folder stays as it is.</span>
        <span class="folderrow"><button class="mini" data-pick-folder>📁 Choose folder</button>${folder ? `<span class="picked">✓ ${esc(folder.replace(/^\/Users\/[^/]+/, '~'))}</span>` : ''}</span></li>
      <li><b>Claude builds the first draft.</b><span>When you've shared your vision and chosen your folder, click Start. It takes a few minutes, and the draft shows up right here.</span>
        <span>${START_BTN}</span></li>
      <li><b>Watch and coach.</b><span>Talk, click the timeline to point, and tweak anything by hand.</span></li>
    </ol>
    <p class="alt">Rather use the Claude app? Click <b>Code</b>, choose the editor's folder, and paste this: <button class="mini" data-copy-opener>Copy</button></p></div>`;
  if (el.dataset.html === html) return placeSteps();  // nothing new: keep what's typed in the link box
  el.dataset.html = html; el.innerHTML = html;
  el.querySelector('[data-copy-opener]').onclick = e => { navigator.clipboard.writeText(opener); e.target.textContent = 'Copied'; };
  el.querySelector('[data-start-chat]').onclick = async () => { await openChat(); if (!listening()) startListening(); };
  el.querySelector('[data-pick-folder]').onclick = pickFolder;
  el.querySelector('[data-add-example]').onclick = addExample;
  el.querySelector('#exampleLink').onkeydown = e => { if (e.key === 'Enter') addExample(); };
  placeSteps();
}
// Example videos: their own step and box, since you can't say a link out loud.
const linkTitles = JSON.parse(localStorage.getItem('linkTitles') || '{}');
async function addExample() {
  const box = $('#exampleLink'); let url = box.value.trim(); if (!url) return box.focus();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  box.value = ''; box.placeholder = 'Looking it up…';
  const info = await fetch('/api/link-info?url=' + encodeURIComponent(url), {method: 'POST'}).then(r => r.json()).catch(() => ({}));
  if (info.title) { linkTitles[url] = info.title; localStorage.setItem('linkTitles', JSON.stringify(linkTitles)); }
  P.brief = P.brief || {}; P.brief.examples = [...new Set([...(P.brief.examples || []), url])];
  changed(); refresh(); showStartSteps();
  const about = info.title ? ` ("${info.title}"${info.author ? ' by ' + info.author : ''})` : '';
  const msg = `Here's a video with the feel I want: ${url}${about}`;
  await openChat();
  if (claudeBusy) { $('#chatIn').value = msg; return; }
  sendChat(msg);
}
// Keep the steps beside Ask Claude, not under it
function placeSteps() {
  const el = $('#startSteps'), on = !!el && !el.hidden;
  document.body.classList.toggle('steps', on); if (!on) return;
  const box = $('#chatBox'), v = $('#viewer').getBoundingClientRect();
  const over = box.hidden ? 0 : Math.max(0, v.right - box.getBoundingClientRect().left + 16);
  el.style.paddingRight = Math.max(24, over) + 'px';
}
window.addEventListener('resize', placeSteps);
// Choose folder: the Mac app shows its own folder picker; in a web browser the editor's helper shows the Mac one.
async function pickFolder() {
  if (window.webkit?.messageHandlers?.pickFolder) return window.webkit.messageHandlers.pickFolder.postMessage('');
  const r = await fetch('/api/pick-folder', {method: 'POST'}).then(r => r.json()).catch(() => ({}));
  if (r.path) folderPicked(r.path);
}
window.folderPicked = async path => {
  if (!path) return;
  localStorage.setItem(folderKey(), path); showStartSteps();
  await openChat();
  if (claudeBusy) { $('#chatIn').value = `My photos and videos are in this folder: ${path}`; return; }
  sendChat(`My photos and videos are in this folder: ${path}`);
};
// Small building blocks for the side panel
const MICON = '<svg class="micon" viewBox="0 0 18 13"><rect x="1" y="1" width="10" height="7" rx="1"/><rect x="7" y="5" width="10" height="7" rx="1"/></svg>';
const tip = t => `<span class="info" data-tip="${esc(t)}">ⓘ</span>`;
// 2.0 panel top: an icon, the name, and a red trash can (what to delete: item, over or mclip)
const TRASH = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
const head = (title, tipText, icon = '', trash = '') => `<div class="ihead">${icon ? `<span class="ic">${icon}</span>` : ''}<h3 title="${esc(title)}">${esc(title)}</h3>${tipText ? tip(tipText) : ''}${trash ? `<button class="trash" data-trash="${trash}" title="Delete">${TRASH}</button>` : ''}</div>`;
const byClaude = o => o && o.by === 'claude' ? '<div class="byClaude">Claude added this</div>' : '';
let SECT = {};  // which sections you left open (remembered on this Mac)
try { SECT = JSON.parse(localStorage.getItem('sections') || '{}'); } catch (e) {}
function sect(key, title, body, {open, tipText, extra} = {}) {
  const isOpen = open ?? SECT[key] ?? false;
  return `<details class="sect" data-key="${key}"${isOpen ? ' open' : ''}><summary>${title}${extra ? `<span class="cnt">${extra}</span>` : ''}${tipText ? tip(tipText) : ''}</summary><div class="sbody">${body}</div></details>`;
}
function musicSect() {
  const m = P.music || {};
  return sect('music', '🔊 Music for the whole video',
    (MC() ? '' : field('First song', `<select data-m="track">${songOptions(m.track || m.song || '', 'No music')}</select>`)) +
    field('Volume', slider('data-m="volume"', m.volume ?? 0.85, 1.5)) +
    field('Quieter when people talk', `<input type="checkbox" data-m="duck"${m.duck ? ' checked' : ''}>`) +
    (m.duck ? field('Music under talking', slider('data-m="under"', m.under ?? 0.3, 1)) : ''),
    {tipText: MC() ? 'Music sits in pieces on the two Music rows. Click a piece to change it, or drop songs from the Music tab onto a row. To change the music during one clip, click the clip and use "Music here".' : 'Click a clip and use "New song here" to change songs partway through.'});
}
$('#inspector').addEventListener('toggle', e => {
  const d = e.target; if (!d.matches || !d.matches('details.sect')) return;
  SECT[d.dataset.key] = d.open;
  try { localStorage.setItem('sections', JSON.stringify(SECT)); } catch (err) {}
}, true);
$('#inspector').addEventListener('click', e => { if (e.target.closest('summary .info')) e.preventDefault(); }, true);


// inspector inputs
let editing = false;
$('#inspector').addEventListener('focusin', () => { if (!editing) { pushUndo(); editing = true; } });
$('#inspector').addEventListener('pointerdown', e => { if (e.target.matches('input,select') && !editing) { pushUndo(); editing = true; } });
$('#inspector').addEventListener('focusout', () => { editing = false; });
$('#inspector').addEventListener('input', e => {
  const t = e.target, it = sel && findItem(sel.id);
  if (t.dataset.mc && sel && sel.type === 'mclip' && MC()) {
    const c = MC().find(x => x.id === sel.mid); if (!c) return;
    const f = t.dataset.mc;
    if (f === 'song') { if (!t.value) return; c.song = t.value; loadMusic(); renderLibrary(); renderInspectorSoon(); }
    else { c[f] = Math.max(f === 'len' ? 0.5 : 0, +t.value || 0); if (f === 'start') anchorPiece(c); if (t.type === 'range') t.nextElementSibling.textContent = Math.round(c[f] * 100) + '%'; }
    renderTimeline(); renderFrame(); changed(); return;
  }
  if (t.dataset.notes !== undefined) { P.notes = t.value; changed(); return; }
  if (t.dataset.brief !== undefined) {
    const k = t.dataset.brief; P.brief = P.brief || {};
    P.brief[k] = k === 'examples' ? t.value.split('\n').map(x => x.trim()).filter(Boolean) : t.value; changed(); return;
  }
  if (t.dataset.song !== undefined && it) { if (t.value) it.song = t.value; else delete it.song; loadMusic(); renderTimeline(); renderFrame(); changed(); return; }
  if (t.dataset.m) {
    P.music = P.music || {song: '', volume: 0.85, duck: true};
    if (t.dataset.m === 'duck') { P.music.duck = t.checked; renderInspectorSoon(); }
    else if (t.type === 'range') { P.music[t.dataset.m] = +t.value; t.nextElementSibling.textContent = pct(+t.value); }
    else { P.music.track = t.value; delete P.music.song; loadMusic(); }
    renderTimeline(); renderFrame(); changed(); return;
  }
  if (sel && sel.type === 'song' && t.dataset.send !== undefined) {
    const owner = sel.owner ? findItem(sel.owner) : null;
    if (owner) { if (t.checked) owner.song_end = true; else delete owner.song_end; }
    renderTimeline(); renderFrame(); changed(); return;
  }
  if (sel && sel.type === 'song' && (t.dataset.sv !== undefined || t.dataset.sname !== undefined)) {
    const owner = sel.owner ? findItem(sel.owner) : null;
    if (t.dataset.sv !== undefined) { if (owner) owner.song_vol = +t.value; else P.music.track_vol = +t.value; t.nextElementSibling.textContent = pct(+t.value); }
    else if (owner) { if (t.value) owner.song = t.value; else { delete owner.song; delete owner.song_vol; sel.owner = null; } loadMusic(); renderInspectorSoon(); }
    else { P.music.track = t.value; delete P.music.song; loadMusic(); renderInspectorSoon(); }
    renderTimeline(); renderFrame(); changed(); return;
  }
  if (!it) return;
  if (t.dataset.col) {
    const obj = sel.type === 'over' ? pieceById(sel.pid) : it;
    obj.color = {...(obj.color || {}), [t.dataset.col]: +t.value};
    if (!hasColor(obj.color)) delete obj.color;
    t.nextElementSibling.textContent = Math.round(+t.value * 100);
    renderFrame(); changed(); return;
  }
  if (t.dataset.live !== undefined) { if (t.checked) { it.live = true; it.dur = liveLen(it.src); } else delete it.live; refresh(); return; }
  if (t.dataset.olive !== undefined) { const ov = pieceById(t.closest('.card').dataset.ok); if (t.checked) { ov.live = true; ov.len = liveLen(ov.src); } else delete ov.live; refresh(); return; }
  if (t.dataset.tkind !== undefined || t.dataset.tdir !== undefined || t.dataset.tcol !== undefined || t.dataset.tcolpick !== undefined) {  // transition kind, direction, dip color
    if (t.dataset.tkind !== undefined) { const k = TRANS_KINDS.find(x => x.id === t.value) || TRANS_KINDS[0]; it.transition = k.v[transDir(it.transition)] || Object.values(k.v)[0]; delete it.trans_color; it.trans_len = it.trans_len || 0.5; }
    else if (t.dataset.tdir !== undefined) it.transition = transKind(it.transition).v[t.value] || it.transition;
    else {
      const c = t.dataset.tcolpick !== undefined ? t.value : t.value === 'pick' ? (it.trans_color || '#d23a3a') : t.value;
      if (c === '#ffffff') { it.transition = 'white'; delete it.trans_color; } else { it.transition = 'black'; if (c === '#000000') delete it.trans_color; else it.trans_color = c; }
    }
    layout(); renderTimeline(); renderFrame(); changed();
    if (t.dataset.tcolpick === undefined) renderInspector();
    return;
  }
  if (t.dataset.f) {
    const f = t.dataset.f; let v = t.type === 'number' || t.type === 'range' ? +t.value : t.value;
    if (f === 'in') v = clamp(v, 0, it.out - 0.3);
    if (f === 'out') v = clamp(v, it.in + 0.3, VDUR[it.src] || 9999);
    it[f] = v;
    if (t.type === 'range') t.nextElementSibling.textContent = Math.round(v * 100) + '%';
    layout(); renderTimeline(); renderFrame(); changed();
    if (f === 'transition') renderInspector();
    return;
  }
  if (t.dataset.addAny !== undefined && it && t.value) {  // "+ Add words…" picker
    const v = t.value; t.value = '';
    addWords(it, v, playhead); return;
  }
  if (t.dataset.addAnim !== undefined && it && t.value) { const v = t.value; t.value = ''; addWords(it, 'anim:' + v, playhead); return; }
  const card = t.closest('.card');
  if (t.dataset.tpos) {  // the Spot numbers on a words card
    const p = pieceById(card.dataset.tk); if (!p) return;
    const v = +t.value || 0, q = {x: 0.5, y: 0.5, ...(p.pos || {})};
    q[t.dataset.tpos] = r4(t.dataset.tpos === 'x' ? 0.5 + v / 100 : 0.5 - v / 100);
    if (Math.abs(q.x - 0.5) < 1e-4 && Math.abs(q.y - 0.5) < 1e-4) delete p.pos; else p.pos = q;
    renderFrame(); changed(); return;
  }
  if (t.dataset.t) {
    const p = pieceById(card.dataset.tk); if (!p) return;
    const f = t.dataset.t, v = t.type === 'number' ? +t.value : t.value;
    if (f === 'type') p.what = v; else if (f === 'start') p.off = v; else if (f === 'len') p.len = Math.max(0.3, v); else p.set = {...(p.set || {}), [f]: v};
    sel = {type: 'text', pid: p.id, id: it.id};
    if (f === 'type') {
      if (p.what === 'title' && p.set.c === undefined) p.set.c = '';
      if (isAnim(txOf(p))) { const d = TITLE_STYLES[p.what].defaults; ['a', 'b', 'c'].forEach((k, n) => { if (n < d.length && !p.set[k]) p.set[k] = d[n]; }); if (p.len < 4) p.len = 5; }
      renderInspector();
    }
    layout(); renderTimeline(); seek(p._start + Math.min(1, p.len / 2), true); changed(); return;
  }
  if (t.dataset.o) {
    const ov = pieceById(card.dataset.ok); if (!ov) return;
    const f = t.dataset.o; if (f === 'start') ov.off = +t.value; else ov[f] = +t.value;
    layout(); renderTimeline(); seek(ov._start + 0.05, true); changed();
  }
});
$('#inspector').addEventListener('click', e => {
  const t = e.target.closest('button') || e.target, it = sel && findItem(sel.id);
  if (t.dataset.tour !== undefined) return startTour();
  if (t.dataset.fzmusic !== undefined && it) { commit(() => { if (it.music === 0) delete it.music; else it.music = 0; }); return; }
  if (t.dataset.trash) {  // the red trash can at the top of the panel
    if (t.dataset.trash === 'item' && sel) sel = {type: 'item', id: sel.id};
    return del();
  }
  if ((t.id === 'pEnd' || t.id === 'pDel') && sel && sel.type === 'mclip' && MC()) {
    const c = MC().find(x => x.id === sel.mid); if (!c) return;
    if (t.id === 'pDel') commit(() => { MC().splice(MC().indexOf(c), 1); sel = null; });
    else songDur(c.song).then(d => { commit(() => { c.in = r2(Math.max(0, d - c.len)); c.fout = Math.min(c.fout || 0, 0.3); }); status('The song now ends right where this piece ends'); });
    return;
  }
  if (t.id === 'editMotion') return openMotion(it, null);
  if (t.id === 'openSrc') return openSource(it.src, it);
  if (!it) return;
  if (t.dataset.addText) return addWords(it, t.dataset.addText, playhead);
  if (t.dataset.delText !== undefined || t.dataset.delOver !== undefined) return commit(() => { delPiece(pieceById(t.dataset.delText || t.dataset.delOver)); sel = {type: 'item', id: it.id}; });
  if (t.dataset.unpos !== undefined) { const p = pieceById(t.dataset.unpos); if (p) commit(() => { delete p.pos; }); return; }
  if (t.dataset.motionOver !== undefined) return openMotion(it, t.dataset.motionOver);
  const cobj = sel.type === 'over' ? pieceById(sel.pid) : it;
  if (t.dataset.cclear !== undefined) { commit(() => { delete cobj.color; }); return status('Color back to normal'); }
  if (t.dataset.cauto !== undefined) {
    t.disabled = true; t.textContent = '✨ Looking…';
    const a = it.kind === 'clip' && cobj === it ? it.in : 0, b = it.kind === 'clip' && cobj === it ? it.out : 0;
    fetch(`/api/autocolor?src=${encodeURIComponent(cobj.src)}&a=${a}&b=${b}`).then(r => r.json()).then(r => {
      if (!r.ok) { status('Auto fix could not read this picture'); renderInspector(); return; }
      commit(() => { cobj.color = r.color; if (!hasColor(cobj.color)) delete cobj.color; });
      status(hasColor(r.color) ? 'Auto fix done. Undo takes it back.' : 'Auto fix: this one already looks fine');
    }).catch(() => { status('Auto fix failed'); renderInspector(); });
    return;
  }
  if (t.dataset.ccopy) {
    const look = it.color ? JSON.parse(JSON.stringify(it.color)) : null, i = P.items.indexOf(it), day = dayOf(it.src);
    const targets = t.dataset.ccopy === 'near' ? [P.items[i - 1], P.items[i + 1]].filter(Boolean) : P.items.filter(x => x !== it && day && dayOf(x.src) === day);
    if (!targets.length) return status(t.dataset.ccopy === 'day' ? 'No other pieces from this day' : 'No pieces next to this one');
    commit(() => targets.forEach(x => { if (look) x.color = JSON.parse(JSON.stringify(look)); else delete x.color; }));
    return status(`Copied this look to ${targets.length} piece${targets.length > 1 ? 's' : ''}${t.dataset.ccopy === 'day' ? ' from ' + day : ''}`);
  }
  const card = t.closest('.card');
  if (card && !t.matches('input,select,button')) {
    const p = pieceById(card.dataset.tk || card.dataset.ok);
    if (p) { sel = {type: isWords(p) ? 'text' : 'over', pid: p.id, id: it.id}; seek(p._start + 0.5, true); }
    renderTimeline(); renderInspector();
  }
});

/* ---------- split / delete ---------- */
// A freeze frame: the clip stops on one picture for a while (a photo made from that moment), then goes on.
// The clip is cut in two around it. Music keeps playing unless "Stop the music while frozen" is on (music: 0).
function addFreeze(it, at) {
  at = clamp(at, 0, it._dur); const s0 = r2(it.in + at);
  const fz = {id: newId(), kind: 'photo', src: `${it.src}@${s0}`, dur: 2, freeze: true, motion: MOVES.still()};
  const i = P.items.indexOf(it);
  if (at < 0.3) P.items.splice(i, 0, fz);
  else if (at > it._dur - 0.3) { fz.transition = it.transition; fz.trans_len = it.trans_len; it.transition = 'cut'; P.items.splice(i + 1, 0, fz); }
  else {
    const b = JSON.parse(JSON.stringify(it, (k, v) => k.startsWith('_') ? undefined : v)); b.id = newId();
    b.in = s0; it.out = s0;
    PCS().forEach(p => { if (p.at === it.id && p.off >= at) { p.at = b.id; p.off = r2(p.off - at); } });
    it.fade_out = 0; it.transition = 'cut'; b.fade_in = 0; delete b.moves;
    P.items.splice(i + 1, 0, fz, b);
  }
  layout(); return fz;
}
function split() {
  const it = itemAt(playhead); if (!it) return;
  const at = playhead - it._start; if (at < 0.3 || at > it._dur - 0.3) { status('Move the red line inside a clip first'); return; }
  commit(() => {
    const b = JSON.parse(JSON.stringify(it, (k, v) => k.startsWith('_') ? undefined : v)); b.id = newId();
    if (it.kind === 'clip') { b.in = r1(it.in + at); it.out = b.in; } else { b.dur = r1(it.dur - at); it.dur = r1(at); }
    PCS().forEach(p => { if (p.at === it.id && p.off >= at) { p.at = b.id; p.off = r2(p.off - at); } });  // what starts in the second half rides on it
    it.fade_out = 0; it.transition = 'cut'; b.fade_in = 0;
    P.items.splice(P.items.indexOf(it) + 1, 0, b); sel = {type: 'item', id: b.id};
  });
  status('Split. Now you can delete or move either half.');
}
function del() {
  if (!sel) return; const it = findItem(sel.id); if (!it) return;
  commit(() => {
    if (sel.type === 'mclip') { const k = (MC() || []).findIndex(x => x.id === sel.mid); if (k >= 0) MC().splice(k, 1); sel = null; }
    else if (sel.type === 'item') {  // words and pictures that started on it stay where they were, on what's there now (format-2.0)
      const i = P.items.indexOf(it); P.items.splice(i, 1);
      const n = P.items[i] || P.items[i - 1]; sel = n ? {type: 'item', id: n.id} : null;
    }
    else if (sel.pid) { delPiece(pieceById(sel.pid)); sel = {type: 'item', id: it.id}; }
  });
}

/* ---------- photo movement (green start box, red end box) ---------- */
let mTarget = null;
function openMotion(it, k) {  // k: an Over piece's id, or null for the item itself
  const obj = k === null ? it : pieceById(k); if (!obj) return;
  pushUndo();
  const isClip = k === null && it.kind === 'clip';
  obj.motion = obj.motion || (isClip ? MOVES.still() : MOVES.in());
  mTarget = {it, k, obj};
  $('#mEase').checked = obj.motion.ease === 'smooth';
  const can = $('#mCanvas'); can.innerHTML = '';
  let w;
  if (isClip) {
    w = videoCanvas(thumbURL(obj.src)); w._v.muted = true; w._v.src = prevURL(obj.src);
    w._v.addEventListener('loadedmetadata', () => { w._v.currentTime = Math.min(obj.in + 0.5, obj.out - 0.05); }, {once: true});
  } else w = photoCanvas(obj.src);
  w._c.style.transform = 'none'; can.appendChild(w); can._c = w._c; applyShape(); frameFit(w._c, obj, isClip ? 0 : ASPECT[obj.src]);
  $('#mTitle').textContent = isClip ? 'Video zoom and movement' : 'Photo movement';
  $('#motionModal').hidden = false;
  drawBoxes();
}
function drawBoxes() {
  const m = mTarget.obj.motion;
  for (const [id, r] of [['#boxStart', m.start], ['#boxEnd', m.end]]) {
    const b = $(id); b.style.left = r.x * 100 + '%'; b.style.top = r.y * 100 + '%'; b.style.width = r.w * 100 + '%'; b.style.height = r.w * 100 + '%';
  }
}
for (const [id, key] of [['#boxStart', 'start'], ['#boxEnd', 'end']]) {
  $(id).addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    const wrap = $('#mCanvasWrap').getBoundingClientRect(), r = mTarget.obj.motion[key], o = {...r};
    const resize = e.target.tagName === 'I', x0 = e.clientX, y0 = e.clientY;
    const move = ev => {
      const dx = (ev.clientX - x0) / wrap.width, dy = (ev.clientY - y0) / wrap.height;
      if (resize) { r.w = r4(clamp(o.w + Math.max(dx, dy), 0.2, Math.min(1 - o.x, 1 - o.y))); }
      else { r.x = r4(clamp(o.x + dx, 0, 1 - r.w)); r.y = r4(clamp(o.y + dy, 0, 1 - r.w)); }
      drawBoxes(); renderFrame();
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); changed(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
}
document.querySelectorAll('[data-m]').forEach(b => b.closest('.mtools') && b.addEventListener('click', () => { mTarget.obj.motion = {...MOVES[b.dataset.m](), ...($('#mEase').checked ? {ease: 'smooth'} : {})}; drawBoxes(); renderFrame(); changed(); }));
$('#mEase').onchange = e => { const m = mTarget.obj.motion; if (e.target.checked) m.ease = 'smooth'; else delete m.ease; renderFrame(); changed(); };
$('#mSwap').onclick = () => { const m = mTarget.obj.motion; [m.start, m.end] = [m.end, m.start]; drawBoxes(); renderFrame(); changed(); };
$('#mPlay').onclick = () => {
  const c = $('#mCanvas')._c, m = mTarget.obj.motion, d = (mTarget.k === null ? mTarget.it._dur : mTarget.obj.len) * 1000;
  $('#boxStart').style.display = $('#boxEnd').style.display = 'none';
  const t0 = performance.now();
  const step = now => { const p = (now - t0) / d; applyMotion(c, m, p); if (p < 1) requestAnimationFrame(step); else setTimeout(() => { c.style.transform = 'none'; $('#boxStart').style.display = $('#boxEnd').style.display = ''; }, 500); };
  requestAnimationFrame(step);
};
$('#mClose').onclick = () => { $('#motionModal').hidden = true; refresh(); };

/* ---------- whole-video viewer: see the full clip, pick a new start and end ---------- */
let sCtx = null;
function openSource(name, it) {
  $('#sMotion').hidden = !it;
  const d = VDUR[name] || (it ? it.out + 5 : 10);
  sCtx = {name, it, d, a: it ? it.in : 0, b: it ? it.out : Math.min(d, 8), stopAt: null};
  const v = $('#sVid'); v.src = prevURL(name);
  v.addEventListener('loadedmetadata', () => { sCtx.d = v.duration || sCtx.d; v.currentTime = sCtx.a; drawSrc(); drawSrcWave(); }, {once: true});
  const lib = LIB.videos.find(x => x.name === name);
  $('#sTitle').textContent = name + (lib && lib.when ? '  ·  ' + lib.when : '');
  $('#sWords').textContent = lib && lib.words ? '“' + lib.words.slice(0, 90) + '…”' : '';
  $('#sUse').textContent = it ? 'Use this part' : 'Add this part to the video';
  if (playing) togglePlay(false);
  $('#srcModal').hidden = false; drawSrc(); drawSrcWave(); requestAnimationFrame(srcTick);
}
function drawSrc() {
  const {a, b, d} = sCtx, v = $('#sVid'), pc = x => clamp(x / d, 0, 1) * 100 + '%';
  $('#sIn').style.left = pc(a); $('#sOut').style.left = pc(b); $('#sSel').style.left = pc(a); $('#sSel').style.width = clamp((b - a) / d, 0, 1) * 100 + '%';
  $('#sHead').style.left = pc(v.currentTime || 0);
  $('#sTime').textContent = `${fmt(v.currentTime || 0)} of ${fmt(d)}  ·  your part ${fmt(a)} to ${fmt(b)} (${(b - a).toFixed(1)} s)`;
  $('#sPlay').textContent = v.paused ? '▶ Play' : '❚❚ Pause';
}
function srcTick() {
  if ($('#srcModal').hidden) return;
  const v = $('#sVid');
  if (sCtx.stopAt !== null && v.currentTime >= sCtx.stopAt) { v.pause(); sCtx.stopAt = null; }
  drawSrc(); requestAnimationFrame(srcTick);
}
function srcPlay() { const v = $('#sVid'); sCtx.stopAt = null; if (v.paused) v.play().catch(() => {}); else v.pause(); }
$('#sPlay').onclick = srcPlay;
$('#sPlaySel').onclick = () => { const v = $('#sVid'); v.currentTime = sCtx.a; sCtx.stopAt = sCtx.b; v.play().catch(() => {}); };
$('#sSetIn').onclick = () => { sCtx.a = r1(clamp($('#sVid').currentTime, 0, sCtx.b - 0.3)); drawSrc(); };
$('#sSetOut').onclick = () => { sCtx.b = r1(clamp($('#sVid').currentTime, sCtx.a + 0.3, sCtx.d)); drawSrc(); };
$('#sCancel').onclick = () => { $('#sVid').pause(); $('#srcModal').hidden = true; };
$('#sMotion').onclick = () => { const it = sCtx && sCtx.it; $('#sVid').pause(); $('#srcModal').hidden = true; if (it) openMotion(it, null); };
$('#sUse').onclick = () => {
  const {a, b, it, name} = sCtx; $('#sVid').pause(); $('#srcModal').hidden = true;
  if (it) commit(() => { it.in = a; it.out = b; });
  else {
    const cur = sel && findItem(sel.id), idx = cur ? P.items.indexOf(cur) + 1 : P.items.length;
    commit(() => { const n = makeItem(name); n.in = a; n.out = b; P.items.splice(idx, 0, n); sel = {type: 'item', id: n.id}; });
  }
  const s0 = findItem(sel.id); if (s0) seek(s0._start + 0.01);
  status('Clip updated');
};
$('#sBar').addEventListener('pointerdown', e => {
  const bar = $('#sBar').getBoundingClientRect(), v = $('#sVid');
  const which = e.target.closest('.sm')?.id;
  // grabbing a handle a few pixels off its line shouldn't make it jump: keep that gap while dragging
  const grab = which ? $('#' + which).getBoundingClientRect().left + $('#' + which).offsetWidth / 2 - e.clientX : 0;
  const at = ev => clamp((ev.clientX + grab - bar.left) / bar.width, 0, 1) * sCtx.d;
  const move = ev => {
    const t = at(ev);
    if (which === 'sIn') sCtx.a = r1(clamp(t, 0, sCtx.b - 0.3));
    else if (which === 'sOut') sCtx.b = r1(clamp(t, sCtx.a + 0.3, sCtx.d));
    v.currentTime = which === 'sIn' ? sCtx.a : which === 'sOut' ? sCtx.b : t;
    drawSrc();
  };
  v.pause(); move(e);
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
});
$('#rowMain').addEventListener('dblclick', e => {
  const b = e.target.closest('.blk'); if (!b) return;
  const it = findItem(b.dataset.id); if (!it) return;
  if (it.kind === 'clip') openSource(it.src, it); else openMotion(it, null);  // a photo: straight to zoom and move
});
$('#tlInner').addEventListener('dblclick', e => {  // something on an Over row: zoom and move it
  const b = e.target.closest('.blk.over[data-pid]'); if (!b) return;
  const p = pieceById(b.dataset.pid), it = p && findItem(p.at); if (it) openMotion(it, p.id);
});

/* ---------- Make the video ---------- */
async function flushSave() { if (saveTimer) await save(false); }
let renderPoll = null;
// Pick the size first. The full-size video always goes in the project's Finished folder;
// the size picked here is the one that lands in Downloads.
const SIZES = [
  ['full', 'Full size', 'Best quality (1080p). For TV, YouTube, or keeping.'],
  ['small', 'Smaller', 'For email or sharing. Still looks good.'],
  ['text', 'Tiny, for texting', 'About 15 MB or less. Easy to send in a text.'],
];
function makeVideo() {
  if ($('#makeBtn').classList.contains('running')) return;
  let el = $('#readyBox');
  if (!el) { el = document.createElement('div'); el.id = 'readyBox'; document.body.appendChild(el); }
  el.hidden = false;
  el.innerHTML = `<div class="rb">
    <button class="x" data-close title="Close">✕</button>
    <h3>🎬 Make the video</h3>
    <p class="muted">Which size do you want?</p>
    <div class="sizes">${SIZES.map(([k, t, d]) => `<button data-pick="${k}"><b>${t}</b><span>${d}</span></button>`).join('')}</div></div>`;
  el.querySelector('[data-close]').onclick = () => { el.hidden = true; };
  el.querySelectorAll('[data-pick]').forEach(b => b.onclick = async () => {
    el.hidden = true;
    await flushSave();
    await fetch(`/api/render?name=${NAME}&size=${b.dataset.pick}`, {method: 'POST'});
    watchRender();
  });
}
function watchRender() {
  clearTimeout(renderPoll);
  fetch('/api/render?name=' + NAME).then(r => r.json()).then(st => {
    const b = $('#makeBtn');
    let x = $('#makeStop');
    if (!x) { x = document.createElement('button'); x.id = 'makeStop'; x.className = 'jobX'; x.textContent = '✕'; x.title = 'Stop making the video'; b.after(x);
      x.onclick = async () => { clearTimeout(renderPoll); await fetch('/api/render-stop?name=' + NAME, {method: 'POST'}); watchRender(); }; }
    x.hidden = st.state !== 'running';
    if (st.state === 'running') {
      b.classList.add('running'); b.textContent = `🎬 Making… ${st.pct}%`;
      status('Making the video. You can keep editing; new changes go in the next one.');
      renderPoll = setTimeout(watchRender, 3000);
    } else {
      b.classList.remove('running'); b.textContent = '🎬 Make the video';
      if (st.state === 'done') { status('Video ready'); showReady(st); }
      if (st.state === 'stopped') status('Stopped making the video. Your last finished video is just as it was.');
      if (st.state === 'failed') { status('Making the video failed'); alert('Something went wrong making the video. Tell Claude in the chat:\n\n' + (st.detail || '')); }
    }
  }).catch(() => {});
}

// "Your video is ready": open it, show it in Finder, or make another size.
const SIZE_NAMES = {small: 'Smaller copy', text: 'Tiny copy for texting'};
function showReady(st = {}) {
  const picked = st.size || 'full';
  const others = SIZES.filter(([k]) => k !== 'full' && k !== picked);
  let el = $('#readyBox');
  if (!el) { el = document.createElement('div'); el.id = 'readyBox'; document.body.appendChild(el); }
  el.hidden = false;
  el.innerHTML = `<div class="rb">
    <button class="x" data-close title="Close">✕</button>
    <h3>🎉 Your video is ready</h3>
    <p class="muted">${st.file ? `<b>${esc(st.file)}</b>${st.mb ? ` (${st.mb} MB)` : ''} is in your Downloads folder` : 'It\'s in your Downloads folder'}${picked !== 'full' ? ', and the full-size one is in the project\'s Finished folder' : ' and the project\'s Finished folder'}.</p>
    <div class="row"><button class="primary" data-open>▶ Watch it</button><button data-show>Show in Finder</button></div>
    ${others.length ? `<h4>Need another size?</h4>
    <div class="sizes">${others.map(([k, t, d]) => `<button data-size="${k}"><b>${t}</b><span>${d}</span></button>`).join('')}</div>` : ''}
    <p class="sizeStatus muted"></p></div>`;
  el.querySelector('[data-close]').onclick = () => { el.hidden = true; };
  const which = picked === 'full' ? '' : '&which=' + picked;
  el.querySelector('[data-open]').onclick = () => fetch('/api/open?name=' + NAME + which, {method: 'POST'});
  el.querySelector('[data-show]').onclick = () => fetch('/api/open?name=' + NAME + '&show=1' + which, {method: 'POST'});
  el.querySelectorAll('[data-size]').forEach(b => b.onclick = async () => {
    el.querySelectorAll('[data-size]').forEach(x => x.disabled = true);
    el.querySelector('.sizeStatus').innerHTML = `Making the ${SIZE_NAMES[b.dataset.size].toLowerCase()}… this takes about a minute. <button class="jobX inline" data-sstop title="Stop">✕ Stop</button>`;
    el.querySelector('[data-sstop]').onclick = () => fetch('/api/render-stop?name=' + NAME, {method: 'POST'});
    await fetch(`/api/smaller?name=${NAME}&size=${b.dataset.size}`, {method: 'POST'});
    watchSmaller();
  });
}
function watchSmaller() {
  fetch('/api/smaller?name=' + NAME).then(r => r.json()).then(st => {
    const el = $('#readyBox'); if (!el) return;
    const line = el.querySelector('.sizeStatus');
    if (st.state === 'running') return setTimeout(watchSmaller, 1500);
    el.querySelectorAll('[data-size]').forEach(x => x.disabled = false);
    if (st.state === 'done') {
      line.innerHTML = `✓ Made <b>${esc(st.file)}</b> (${st.mb} MB). It's in Finished and in Downloads. <button class="mini" data-show2>Show in Finder</button>`;
      line.classList.remove('muted');
      line.querySelector('[data-show2]').onclick = () => fetch(`/api/open?name=${NAME}&show=1&which=${st.size}`, {method: 'POST'});
    } else if (st.state === 'stopped') line.textContent = 'Stopped. Nothing new was made.';
    else if (st.state === 'failed') line.textContent = 'That didn\'t work: ' + (st.detail || 'something went wrong') + ' Tell Claude in the chat.';
  }).catch(() => {});
}

/* ---------- What Claude changed: a glow on those pieces, and a short list under its reply ---------- */
function showChanges(msgEl, before) {
  if (!before || !P) return;
  const now = JSON.parse(snapshot()), J = v => JSON.stringify(v ?? null);
  const was = new Map(before.items.map(x => [x.id, J(x)]));
  const added = now.items.filter(x => !was.has(x.id)).map(x => x.id);
  const changed = now.items.filter(x => was.has(x.id) && was.get(x.id) !== J(x)).map(x => x.id);
  const removed = before.items.filter(x => !now.items.some(y => y.id === x.id)).length;
  const music = J(before.music) !== J(now.music), brief = J(before.brief) !== J(now.brief);
  const pWas = new Map((before.pieces || []).map(p => [p.id, J({...p, start: 0})]));
  const tops = (now.pieces || []).filter(p => pWas.get(p.id) !== J({...p, start: 0})).map(p => p.id);
  const topsGone = (before.pieces || []).filter(p => !(now.pieces || []).some(q => q.id === p.id)).length;
  // Pieces that only moved because others were added or taken out don't count as changed
  if (!added.length && !changed.length && !removed && !music && !tops.length && !topsGone) { if (brief) msgEl.insertAdjacentHTML('beforeend', '<div class="changes"><span class="ch">📝 Updated the brief</span></div>'); $('#chatLog').scrollTop = 1e9; return; }
  if (!before.items.length) {  // the first draft: everything is new, so no glow, just a line
    msgEl.insertAdjacentHTML('beforeend', `<div class="changes"><span class="ch">🎬 Built the first draft: ${now.items.length} pieces</span></div>`);
    $('#chatLog').scrollTop = 1e9; return;
  }
  glow = new Set([...added, ...changed, ...tops]);
  const mWas = new Map(((before.music || {}).clips || []).map(c => [c.id, J(c)]));
  glowMusic = new Set(((now.music || {}).clips || []).filter(c => mWas.get(c.id) !== J(c)).map(c => c.id));
  const num = id => P.items.findIndex(x => x.id === id) + 1;
  const chip = (id, word) => { const it = findItem(id); if (!it) return '';
    return `<button class="ch" data-goto="${id}">${word === 'new' ? '＋' : '✨'} Piece ${num(id)} · ${esc(it.src.replace(/\.[^.]+$/, ''))}${word === 'new' ? ' (new)' : ''}</button>`; };
  const list = [...changed.map(id => chip(id, 'changed')), ...added.map(id => chip(id, 'new'))];
  if (removed) list.push(`<span class="ch">− Took out ${removed} piece${removed > 1 ? 's' : ''}</span>`);
  if (tops.length) list.push(`<span class="ch">✨ Words or pictures on top (${tops.length})</span>`);
  if (topsGone) list.push(`<span class="ch">− Took out words or pictures on top (${topsGone})</span>`);
  if (music) list.push('<span class="ch">♪ Music</span>');
  if (brief) list.push('<span class="ch">📝 Brief</span>');
  const shown = list.slice(0, 8), more = list.length - shown.length;
  msgEl.insertAdjacentHTML('beforeend', `<div class="changes"><div class="chHead">What changed <button class="chOff" title="Stop the glow on these pieces">Hide glow</button></div>${shown.join('')}${more > 0 ? `<span class="ch">and ${more} more</span>` : ''}</div>`);
  msgEl.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => {
    const it = findItem(b.dataset.goto); if (!it) return;
    sel = {type: 'item', id: it.id}; seek(it._start + 0.01); refresh();
  });
  msgEl.querySelector('.chOff').onclick = e => { glow = new Set(); glowMusic = new Set(); renderTimeline(); e.target.remove(); };
  renderTimeline(); $('#chatLog').scrollTop = 1e9;
}

/* ---------- Ask Claude (chat) ---------- */
let claudeBusy = false;
// Claude's replies: **bold** shows bold and "- " lists get bullets (the rest is plain text)
// A line "[start]" from Claude (while the video is still empty) becomes a Start button (no guessing when to say go).
const START_BTN = '<button class="primary startdraft" data-start-draft>▶ Start the first draft</button>';
const chatHTML = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^- /gm, '• ')
  .replace(/\s*\[start\]\s*/gi, () => P && !P.items.length ? START_BTN : '').trim();
function startDraft() {
  if (claudeBusy) return;
  cancelListening(); document.querySelectorAll('[data-start-draft]').forEach(b => b.remove());
  openChat().then(() => sendChat("I'm ready. Please start the first draft."));
}
document.addEventListener('click', e => { if (e.target.closest('[data-start-draft]')) startDraft(); });
// 2.0: Ask Claude is one thin bar under the preview. The chat itself shows above the bar when there's
// something new to read; ✕ tucks it away and 💬 brings it back.
function chatAdd(who, text, cls = '', quiet = false) { const d = document.createElement('div'); d.className = `msg ${who} ${cls}`; if (who === 'claude') d.innerHTML = chatHTML(text || ''); else d.textContent = text; $('#chatLog').appendChild(d); if (!quiet) showChatLog(true); $('#chatLog').scrollTop = 1e9; return d; }
function showChatLog(on) {
  $('#chatBox').hidden = !on;
  $('#chatShow').hidden = on || !$('#chatLog').childElementCount;
  if (on) $('#chatLog').scrollTop = 1e9;
  placeSteps();
}
let chatLoaded = null;
function openChat() {  // get the chat ready: earlier messages, and Claude warmed up
  if (!claudeBusy) fetch('/api/chat-warm?name=' + NAME, {method: 'POST'}).catch(() => {});
  if (!chatLoaded) chatLoaded = (async () => {
    const log = await fetch('/api/chat?name=' + NAME).then(r => r.json()).catch(() => []);
    log.forEach(m => chatAdd(m.who === 'claude' ? 'claude' : 'you', m.text, m.ok === false ? 'err' : '', true));
    if (!log.length && P && !P.items.length) chatAdd('claude', 'Hi! I\'d love to hear your vision. What\'s this video about, and who\'s it for? Just talk. I\'ll ask a few questions as we go.');
    showChatLog(!$('#chatBox').hidden || (P && !P.items.length && !!$('#chatLog').childElementCount));
  })();
  return chatLoaded;
}
function chatContext() {
  const parts = [`The red line is at ${fmt(playhead)}.`];
  const cur = itemAt(playhead); if (cur) parts.push(`At the red line: item ${cur.id} (${cur.src}).`);
  if (sel) {
    const it = findItem(sel.id);
    if (it) parts.push(`Selected: ${sel.type === 'item' ? '' : sel.type + ' on '}item ${it.id} (${it.src}, ${it.kind}, starts at ${fmt(it._start)}, ${it._dur.toFixed(1)} s long)${sel.pid ? `, piece ${sel.pid} on ${rowName((pieceById(sel.pid) || {}).row)}` : ''}.`);
  } else parts.push('Nothing is selected.');
  parts.push(`The whole video is ${fmtShort(total)} long with ${P.items.length} pieces.`);
  return parts.join(' ');
}
/* While Claude works, the timeline is locked (2026-12-20): you can still play, move the red line, scroll and
   zoom, and ask for more. Each new ask waits its turn, with the red line and pins as they were when you asked.
   The same lock shows when a Claude outside Director (Claude Code) says it's working: .helper/claude-working.json. */
let askQueue = [], outsideBusy = null, CODE = null;
const locked = () => claudeBusy || !!outsideBusy;
function showLock() {
  const on = locked(); document.body.classList.toggle('claudeLock', on);
  let n = $('#lockNote');
  if (!on) { if (n) n.hidden = true; return; }
  if (!n) { n = document.createElement('div'); n.id = 'lockNote'; $('#timelineWrap').before(n); }
  n.hidden = false;
  const waiting = askQueue.length ? `<span class="q">${askQueue.length} more ${askQueue.length > 1 ? 'asks' : 'ask'} waiting</span>` : '';
  n.innerHTML = claudeBusy
    ? `<b>✨ Claude is working on your video</b><span>You can play it, move the red line and ask for more changes. Editing comes back when Claude is done.</span>${waiting}<button class="jobX" data-cstop title="Stop Claude${askQueue.length ? ' (and the asks waiting)' : ''}">✕</button>`
    : `<b>✨ Claude is working on your video</b><span>${outsideBusy.what ? esc(outsideBusy.what) + '. ' : ''}You can play it and move the red line. Editing comes back when Claude is done.</span><button data-unlock title="Only if Claude stopped and forgot to say so">Unlock</button>`;
  const cs = n.querySelector('[data-cstop]');
  if (cs) cs.onclick = () => {
    askQueue = []; document.querySelectorAll('#chatLog .queued').forEach(q => { q.textContent = 'Not sent (you stopped Claude).'; q.classList.remove('queued'); });
    cs.disabled = true; fetch('/api/chat-stop?name=' + NAME, {method: 'POST'});
  };
  const u = n.querySelector('[data-unlock]');
  if (u) u.onclick = () => { if (confirm('Unlock the timeline? Only do this if Claude has stopped. If Claude is still working, your changes could clash with its changes.')) fetch('/api/claude-working?off=1&name=' + NAME, {method: 'POST'}).then(() => setOutside(null)); };
}
async function setOutside(info) {
  const was = !!outsideBusy; outsideBusy = info || null;
  if (outsideBusy && !was) { dragging = false; await flushSave(); }  // what you just did is saved before Claude reads the file
  if (!outsideBusy && was && !claudeBusy) chatAdd('claude', 'Claude finished working. Take a look, and tell me what you think.', 'done', true), status('Claude finished. Editing is back on.');
  showLock();
}
async function sendChat(auto) {
  if (typeof auto === 'string') $('#chatIn').value = auto;
  const msg = $('#chatIn').value.trim(); if (!msg) return;
  $('#chatIn').value = ''; syncPh(); const mine = chatAdd('you', msg);
  const ask = {msg, full: expandTags(msg), context: chatContext()}; clearPins();
  if (claudeBusy) {  // Claude is busy: this one waits its turn
    askQueue.push(ask); mine.insertAdjacentHTML('beforeend', '<small class="queued">Next up. Claude will get to this when it finishes.</small>');
    showLock(); return;
  }
  claudeBusy = true; showLock();
  if (playing) togglePlay(false);
  let did = 0;
  for (let a = ask; a; a = askQueue.shift()) { showLock(); await runAsk(a); did++; }
  claudeBusy = false; showLock();
  if (did > 1) chatAdd('claude', `Claude finished all ${did} changes. Take a look, and tell me what you think.`, 'done');
  status('Claude finished. Editing is back on.');
}
async function runAsk(a) {
  const building = P && !P.items.length && /start the first draft/i.test(a.msg);
  const wait = chatAdd('claude', building ? '🎬 Building your first draft. This takes a few minutes, and it will show up right here…'
    : 'Working on it…', building ? 'wait building' : 'wait');
  claudeTurn++;
  document.querySelectorAll('#chatLog .queued').forEach((q, i) => { if (!i) q.textContent = 'Working on this now.'; });
  let beforeTurn = null;
  try {
    await flushSave();
    beforeTurn = JSON.parse(snapshot());
    const r = await fetch('/api/chat?name=' + NAME, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({message: a.full, context: a.context})}).then(r => r.json());
    wait.remove(); const said = chatAdd('claude', r.stopped ? 'Stopped. Anything I already changed is still there. Press Undo to take it back.' : r.reply, r.ok ? '' : 'err');
    await pickUpClaudeChanges();
    showChanges(said, beforeTurn);
    fetch('/api/chat-warm?name=' + NAME, {method: 'POST'}).catch(() => {});  // ready for the next message (after a first draft, editing mode)
  } catch (e) { wait.remove(); chatAdd('claude', 'I could not reach the editor helper. Is it still running?', 'err'); }
  document.querySelectorAll('#chatLog .queued').forEach((q, i) => { if (!i) q.remove(); });
}
// if Claude changed the project file, load it now (the every-second check would also catch it)
async function pickUpClaudeChanges() { await checkForChanges(true); }
$('#makeBtn').onclick = makeVideo;
$('#chatClose').onclick = () => showChatLog(false);
$('#chatShow').onclick = () => showChatLog(true);
$('#chatIn').addEventListener('focus', () => openChat(), {once: true});
// the placeholder: what the bar is for, and a "Try:" idea that changes every few seconds (Tab fills it in)
const TRY = ['make the title bigger', 'tighten up the beach clips', 'put a crossfade between every photo', 'swap the song for something calmer',
  'add a title that says Our Summer', 'put the cuts on the beat', 'make the music quieter when people talk', 'start with the funniest moment'];
let tryI = 0;
function syncPh() {
  const box = $('#chatIn'); $('#ph').hidden = !!box.value || listening();
  box.style.height = '20px'; box.style.height = Math.min(120, Math.max(20, box.scrollHeight - 12)) + 'px';
}
setInterval(() => {
  const b = $('#phTry'); if (!b || $('#ph').hidden) return;
  b.classList.add('out');
  setTimeout(() => { tryI = (tryI + 1) % TRY.length; b.textContent = TRY[tryI]; b.classList.remove('out'); }, 300);
}, 4000);
$('#chatIn').addEventListener('input', syncPh);
$('#chatIn').addEventListener('keydown', e => {
  if (e.key === 'Tab' && !e.target.value) { e.preventDefault(); e.target.value = TRY[tryI]; syncPh(); }
  else if (e.key === 'Escape') e.target.blur();
});
// Talk instead of type. Clicking Ask Claude starts listening right away. While you talk, what you have
// said so far is turned into words on this Mac every second or so and shown in the box. Send stops and sends.
let rec = null, recBits = [], recStream = null, prefix = '', liveTimer = null, liveBusy = false;
const listening = () => rec && rec.state === 'recording';
function showMic(state) {
  const b = $('#chatMic'), send = $('#chatSend');
  b.classList.toggle('rec', state === 'on'); b.classList.toggle('writing', state === 'writing'); b.disabled = state === 'writing';
  b.title = state === 'on' ? 'Stop listening' : 'Talk to Claude (or hold the Option key and talk)';
  $('#chatIn').placeholder = state === 'on' ? 'Listening… your words show up here as you talk' : '';
  $('#dock').classList.toggle('live', state === 'on');
  send.textContent = state === 'writing' ? 'Writing…' : '✨ Ask Claude';
  syncPh();
}
async function toWords(bits) {
  const blob = new Blob(bits, {type: (rec && rec.mimeType) || 'audio/webm'});
  const r = await fetch('/api/transcribe', {method: 'POST', body: blob}).then(r => r.json()).catch(() => ({}));
  return {text: r.text || '', words: r.words || []};
}
const withPrefix = w => (prefix && w ? prefix + ' ' : prefix) + w;
async function liveTick() {
  if (liveBusy || !recBits.length || !listening()) return;
  liveBusy = true;
  const w = await toWords(recBits.slice());
  liveBusy = false;
  if (listening()) { lastLive = w; showLive(); }
}
async function startListening() {
  if (listening()) return;
  if (startingMic) return startingMic;
  startingMic = startMic(); try { await startingMic; } finally { startingMic = null; }
}
let startingMic = null;
async function startMic() {
  try { recStream = await navigator.mediaDevices.getUserMedia({audio: true}); }
  catch (e) { chatAdd('claude', 'I can\'t hear you yet. Let the editor use your microphone (in a browser, click the mic icon in the address bar; in the app, say OK when your Mac asks, or turn it on in System Settings, Privacy & Security, Microphone), then click 🎤 Talk.', 'err'); showMic('off'); return; }
  prefix = $('#chatIn').value.trim();
  recBits = []; rec = new MediaRecorder(recStream);
  rec.onstop = () => { clearInterval(liveTimer); if (!recBits.length) showMic('off'); };
  rec.ondataavailable = e => { if (e.data.size) recBits.push(e.data); };
  rec.start(400); recStart = performance.now(); talkClicks = []; lastLive = null; showMic('on');
  clearInterval(liveTimer); liveTimer = setInterval(liveTick, 1000);
}
// final, careful pass over everything that was said ('' if nothing was heard)
async function wordsFromBits() {
  clearInterval(liveTimer);
  if (!recBits.length) { showMic('off'); return ''; }
  showMic('writing');
  const bits = recBits; recBits = [];
  const w = await toWords(bits);
  showMic('off'); return w;
}
function stopListening() {
  return new Promise(res => {
    if (!rec) return res('');
    if (!listening()) return wordsFromBits().then(res);  // the mic stopped by itself: still use what it heard
    rec.onstop = async () => { recStream.getTracks().forEach(t => t.stop()); res(await wordsFromBits()); };
    rec.stop();
  });
}
function cancelListening() { talkClicks = []; lastLive = null; clearInterval(liveTimer); if (listening()) { rec.onstop = () => recStream.getTracks().forEach(t => t.stop()); rec.stop(); } recBits = []; showMic('off'); }
async function finishTalking() {
  const w = placeTags(await stopListening());
  talkClicks = []; lastLive = null;
  if (w) $('#chatIn').value = withPrefix(w);
  return w;
}
async function sendOrStop() {
  if (listening() || (rec && recBits.length)) {
    await finishTalking();
    if (!$('#chatIn').value.trim()) { chatAdd('claude', 'I didn\'t catch that. Click 🎤 Talk and try again a little closer to the mic.', 'err'); return; }
  }
  sendChat();
}
$('#chatSend').onclick = sendOrStop;
$('#chatMic').onclick = async () => { if (listening()) { await finishTalking(); syncPh(); $('#chatIn').focus(); } else { openChat(); startListening(); } };
$('#chatIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendOrStop(); } });
/* Point while you talk (2026-12-04). While Ask Claude is open and you're talking or typing, a click on the
   timeline doesn't edit: it drops a 📍 tag into your message right where you are ("end it here 📍2 clip 4 · 0:42").
   Talking: the tag lands next to the word you were saying when you clicked (the speech helper says when each word was said).
   Claude gets each tag with the item id and file, so "here" and "this one" are exact. */
var recStart = 0, talkClicks = [], lastLive = null, pins = [], tagInfo = new Map();
// Clicks on the timeline become 📍 pins only while you're talking or have words in the box.
// With Ask Claude just open, a click should still move the red line so you can watch.
const pointing = () => (listening() || $('#chatIn').value.trim() !== '');
setInterval(() => document.body.classList.toggle('pointing', !!P && pointing()), 250);
function pointAt(e) {
  const t = clamp(tlX(e) / pps, 0, total), b = e.target.closest('.blk'), pc = b && pieceById(b.dataset.pid);
  const it = b ? findItem(b.dataset.id) || itemAt(t) : itemAt(t);
  const n = it ? P.items.indexOf(it) + 1 : 0, nm = it ? (it.kind === 'clip' ? 'clip ' : 'photo ') + n : '';
  let what, info;
  if (pc && isFx(pc)) { what = fxName(pc).toLowerCase() + ' on ' + nm; info = `piece ${pc.id} on ${rowName(pc.row)}: ${pc.what}${pc.set && pc.set.a ? ` "${String(pc.set.a).slice(0, 40)}"` : ''}`; }
  else if (pc && !isWords(pc)) { what = 'picture on top of ' + nm; info = `piece ${pc.id} on ${rowName(pc.row)}, ${pc.src}`; }
  else if (pc) { what = 'words on ' + nm; info = `piece ${pc.id} on ${rowName(pc.row)}: "${[pc.set && pc.set.a, pc.set && pc.set.b].filter(Boolean).join(' / ').slice(0, 50)}"`; }
  else if (e.target.closest('#rowMusic, #rowMusic2')) { what = 'the music'; info = 'the music' + (it ? `, during item ${it.id}` : ''); }
  else if (e.target.closest('#rowSound') && it) { what = 'sound of ' + nm; info = `item ${it.id}, ${it.src}, its own sound (volume ${it.volume ?? 1})`; }
  else if (it) { what = nm; info = `item ${it.id}, ${it.src}, ${(t - it._start).toFixed(1)} s into it`; }
  else { what = 'the end'; info = 'after the last piece'; }
  const tag = `📍${pins.length + 1} ${what} · ${fmt(t)}`;
  tagInfo.set(tag, `[${info}]`);
  return {t, tag};
}
function placePins() { pins.forEach(p => { p.el.style.left = (p.t * pps) + 'px'; }); }
function clearPins() { pins.forEach(p => p.el.remove()); pins = []; tagInfo.clear(); }
function placeTags(r) {
  if (!r || typeof r === 'string') r = {text: r || '', words: []};
  const words = r.words.length ? r.words.map(w => ({w: w.w, s: w.s})) : (r.text ? r.text.split(/\s+/).map(w => ({w, s: Infinity})) : []);
  const out = [];
  let k = 0; const clicks = talkClicks.slice().sort((a, b) => a.ms - b.ms);
  words.forEach(w => { while (k < clicks.length && clicks[k].ms < w.s) out.push(clicks[k++].tag); out.push(w.w); });
  while (k < clicks.length) out.push(clicks[k++].tag);
  return out.join(' ');
}
function showLive() { const box = $('#chatIn'), s = placeTags(lastLive); if (s) { box.value = withPrefix(s); box.scrollTop = box.scrollHeight; } }
function expandTags(msg) { tagInfo.forEach((info, tag) => { msg = msg.split(tag).join(tag + ' ' + info); }); return msg; }
$('#timeline').addEventListener('pointerdown', e => {
  if (!P || !pointing()) return;
  e.preventDefault(); e.stopPropagation();
  const p = pointAt(e), el = document.createElement('div');
  el.className = 'pin'; el.innerHTML = `<b>📍${pins.length + 1}</b>`; $('#pins').appendChild(el);
  pins.push({t: p.t, el}); placePins(); seek(p.t, true);
  if (listening()) { talkClicks.push({ms: performance.now() - recStart, tag: p.tag}); showLive(); return; }
  const box = $('#chatIn'), focused = document.activeElement === box;
  const at = focused ? box.selectionEnd : box.value.length, before = box.value.slice(0, at), after = box.value.slice(at);
  const ins = (before && !/\s$/.test(before) ? ' ' : '') + p.tag + (after && !/^\s/.test(after) ? ' ' : ' ');
  box.value = before + ins + after; box.focus(); box.selectionStart = box.selectionEnd = (before + ins).length;
}, true);
$('#timeline').addEventListener('pointerdown', () => { if (!pointing() && document.activeElement === $('#chatIn')) $('#chatIn').blur(); }, true);
$('#timeline').addEventListener('pointerdown', e => {
  if (!P || !locked() || pointing() || e.button) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const move = ev => seek(clamp(tlX(ev) / pps, 0, total)); move(e);
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}, true);
['dblclick', 'contextmenu'].forEach(k => document.addEventListener(k, e => { if (locked() && e.target.closest('#timeline, #stage, #rowLabels')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true));
['dragstart', 'drop'].forEach(k => document.addEventListener(k, e => { if (locked()) { e.preventDefault(); e.stopImmediatePropagation(); if (k === 'drop') status('Claude is still working. Try again when it\'s done.'); } }, true));
$('#rowLabels').addEventListener('click', e => { if (locked()) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
$('#stage').addEventListener('pointerdown', () => { if (document.activeElement === $('#chatIn') && !$('#chatIn').value) $('#chatIn').blur(); }, true);
$('#timeline').addEventListener('dblclick', e => { if (P && pointing()) { e.preventDefault(); e.stopPropagation(); } }, true);
// Hold the Option key to talk to Claude, let go to send (2026-12-02). Space stays play/pause.
let opt = null;  // {t0, other} while Option is held down
addEventListener('keydown', e => {
  if (e.key === 'Alt') {
    if (e.repeat || opt || !$('#motionModal').hidden || !$('#srcModal').hidden) return;
    e.preventDefault();
    opt = {t0: performance.now(), other: false, wasOn: listening()};
    (async () => { await openChat(); if (opt && !listening()) await startListening(); })();
  } else if (opt) opt.other = true;  // Option plus another key is a shortcut, not talking
}, true);
addEventListener('keyup', async e => {
  if (e.key !== 'Alt' || !opt) return;
  const o = opt; opt = null;
  if (startingMic) await startingMic;
  if (o.other) { if (!o.wasOn) cancelListening(); return; }
  if (performance.now() - o.t0 < 350 && !o.wasOn) { cancelListening(); status('Hold Option down while you talk, then let go'); return; }
  sendOrStop();
}, true);
addEventListener('blur', () => { if (opt) { opt = null; finishTalking(); } });  // switched away mid-talk: keep the words, don't send
watchRender();

/* ---------- wiring ---------- */
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { libTab = b.dataset.tab; document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b)); renderLibrary(); });
$('#search').addEventListener('input', renderLibrary);
$('#playBtn').onclick = () => togglePlay();
$('#startBtn').onclick = () => seek(0);
$('#undoBtn').onclick = doUndo; $('#redoBtn').onclick = doRedo;
$('#splitBtn').onclick = split; $('#delBtn').onclick = del;
$('#saveBtn').onclick = () => save(true);
$('#zoom').oninput = e => { pps = +e.target.value; renderTimeline(); keepPlayheadVisible(); };
// Pinch on the trackpad to zoom the timeline (2026-12-03). The browser reports a pinch as a scroll with Ctrl held,
// so this also works with Ctrl + scroll wheel. The spot under your fingers stays put while everything zooms around it.
$('#timeline').addEventListener('wheel', e => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  const zs = $('#zoom'), lo = +zs.min || 1, hi = +zs.max || 200;
  const tl = $('#timeline'), x = e.clientX - tl.getBoundingClientRect().left, t = (tl.scrollLeft + x) / pps;
  pps = clamp(pps * Math.exp(-e.deltaY * 0.01), lo, hi);
  zs.value = pps; renderTimeline();
  tl.scrollLeft = Math.max(0, t * pps - x);
}, {passive: false});
// Safari sends pinches as "gesture" events instead
let pinch0 = null;
$('#timeline').addEventListener('gesturestart', e => { e.preventDefault(); pinch0 = {pps, x: e.clientX}; });
$('#timeline').addEventListener('gesturechange', e => {
  if (!pinch0) return; e.preventDefault();
  const zs = $('#zoom'), tl = $('#timeline'), x = pinch0.x - tl.getBoundingClientRect().left, t = (tl.scrollLeft + x) / pps;
  pps = clamp(pinch0.pps * e.scale, +zs.min || 1, +zs.max || 200); zs.value = pps; renderTimeline();
  tl.scrollLeft = Math.max(0, t * pps - x);
});
$('#timeline').addEventListener('gestureend', () => { pinch0 = null; });
$('#rowMain').addEventListener('dblclick', e => { if (!e.target.closest('.blk')) { sel = null; renderTimeline(); renderInspector(); } });
addEventListener('resize', renderFrame);
addEventListener('keydown', e => {
  if (locked() && !e.target.matches('textarea') && !/^( |arrowleft|arrowright|home|end)$/i.test(e.key)) return;
  // Space plays even from Ask Claude's box, as long as nothing is typed there yet
  if (e.key === ' ' && e.target === $('#chatIn') && !e.target.value && !listening()) { e.preventDefault(); togglePlay(); return; }
  if (e.target.matches('input,textarea,select')) { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(true); } return; }
  if (!$('#projModal').hidden) return;  // My Projects is covering the editor
  if (!$('#motionModal').hidden) { if (e.key === 'Escape') $('#mClose').click(); return; }
  if (!$('#srcModal').hidden) {
    const kk = e.key.toLowerCase(), v = $('#sVid');
    if (kk === ' ') { e.preventDefault(); srcPlay(); }
    else if (kk === 'i') $('#sSetIn').click(); else if (kk === 'o') $('#sSetOut').click();
    else if (kk === 'escape') $('#sCancel').click(); else if (kk === 'enter') $('#sUse').click();
    else if (kk === 'arrowleft' || kk === 'arrowright') { e.preventDefault(); v.pause(); v.currentTime = clamp(v.currentTime + (kk === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / FPS), 0, sCtx.d); }
    return;
  }
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
  else if ((e.metaKey || e.ctrlKey) && k === 's') { e.preventDefault(); save(true); }
  else if (k === 'b') split();
  else if (k === 'delete' || k === 'backspace') { e.preventDefault(); del(); }
  else if (k === 'arrowleft') { e.preventDefault(); seek(playhead - (e.shiftKey ? 1 : 1 / FPS)); }
  else if (k === 'arrowright') { e.preventDefault(); seek(playhead + (e.shiftKey ? 1 : 1 / FPS)); }
  else if (k === 'home') seek(0);
  else if (k === 'escape') { sel = null; renderTimeline(); renderInspector(); }
});
addEventListener('beforeunload', () => { if (saveTimer) { navigator.sendBeacon?.(`/api/project?name=${NAME}&base=${VERSION}`, new Blob([cleanJSON()], {type: 'application/json'})); } });
/* ---------- My Projects: a full-screen grid of projects, then of a project's videos (like Photos) ---------- */
const fmtSize = b => b == null ? '' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB';
let PROJECTS = [], pOpen = null;  // pOpen: the project whose videos are showing (null = all projects)
const coverURL = (folder, video = '') => `/api/cover?folder=${encodeURIComponent(folder)}&video=${video}`;
const tile = (cls, data, pic, name, sub) => `<div class="tile ${cls}" ${data}><div class="pic">${pic}</div><div class="name">${esc(name)}</div><div class="sub">${sub}</div></div>`;
async function openProjects(folder = null) {
  $('#projModal').hidden = false;
  PROJECTS = await fetch('/api/myprojects').then(r => r.json());
  showProjects(folder);
}
function showProjects(folder) {
  pOpen = folder && PROJECTS.find(p => p.folder === folder);
  $('#pBack').hidden = !pOpen;
  $('#pClose').hidden = !P;
  if (!pOpen) {
    $('#pTitle').textContent = 'My Projects';
    $('#pGrid').innerHTML = tile('add', 'data-newproject title="Make a new project: a folder that holds one or more videos"', '+', 'New project', 'A folder for one or more videos') +
      PROJECTS.map(p => tile(p.status === 'archived' ? 'archived' : '', `data-folder="${esc(p.folder)}"`,
        `<img src="${coverURL(p.folder)}" loading="lazy" alt="">` + (p.open ? '<span class="badge here">Open</span>' : p.status === 'archived' ? '<span class="badge">Archived</span>' : ''),
        p.title, `${p.videos.length} video${p.videos.length === 1 ? '' : 's'}${p.bytes ? ' · ' + fmtSize(p.bytes) : ''}`)).join('');
    $('#pFoot').innerHTML = '<span class="space">Measuring space…</span>';
    showSpace();
    return;
  }
  const p = pOpen;
  $('#pTitle').textContent = p.title;
  if (p.status === 'archived') {
    $('#pGrid').innerHTML = p.videos.map(v => tile('archived', `data-video="${esc(v.name)}"`, `<img src="${coverURL(p.folder, v.name)}" loading="lazy" alt="">`, v.title, '&nbsp;')).join('');
    $('#pFoot').innerHTML = '<button data-reopen>Open this project (takes about 10 minutes)</button>';
    return;
  }
  $('#pGrid').innerHTML = tile('add', 'data-newvideo title="Start a new video in this project"', '+', 'New video', 'Add a video to this folder') +
    p.videos.map(v => tile('', `data-video="${esc(v.name)}"`,
      `<img src="${coverURL(p.folder, v.name)}" loading="lazy" alt="">` + (p.open && v.name === NAME ? '<span class="badge here">Open</span>' : ''), v.title, '&nbsp;')).join('');
  $('#pFoot').innerHTML = `<button data-finder>Show in Finder</button><button data-archive title="Make this project small to keep. You can open it again later.">Done with this project${p.bytes ? ' (' + fmtSize(p.bytes) + ')' : ''}</button>`;
}
// Space used, and "Free up space": clears leftover pieces from making finished videos (all rebuildable).
async function showSpace() {
  const r = await fetch('/api/space').then(r => r.json()).catch(() => null);
  if (!r || pOpen || $('#projModal').hidden) return;
  const can = r.leftovers > 100e6;
  $('#pFoot').innerHTML = `<span class="space">Your projects use ${fmtSize(r.total)} · ${fmtSize(r.free_on_mac)} free on this Mac</span>` +
    `<button data-free ${can ? '' : 'disabled'} title="Clears leftover pieces from making finished videos. Your photos, videos, edits and finished videos aren't touched.">` +
    (can ? `Free up space (${fmtSize(r.leftovers)})` : 'Nothing to free up right now') + '</button><button data-credits>Credits</button>';
}
// Who made the free songs, sounds, clips, photos and maps (editor/credits.html), in a small window
async function showCredits() {
  let d = $('#creditsBox');
  if (!d) {
    d = document.createElement('dialog'); d.id = 'creditsBox'; document.body.appendChild(d);
    d.onclick = e => { if (e.target === d || e.target.closest('[data-close]')) d.close(); };
  }
  const html = await fetch('/credits.html').then(r => r.text()).catch(() => '<p>The credits could not be loaded.</p>');
  d.innerHTML = '<button class="x" data-close title="Close">✕</button>' + html;
  d.showModal();
}
async function freeSpace(b) {
  const r = await fetch('/api/space').then(r => r.json());
  if (!confirm(`Free up ${fmtSize(r.leftovers)}?\n\nThis clears leftover pieces from making finished videos, in all your projects. ` +
    `Your photos, videos, edits and finished videos aren't touched.\n\nThe next time you make a video, it takes a little longer.\n\n` +
    `To make a project you're done with much smaller, open it and click "Done with this project."`)) return;
  b.disabled = true; b.textContent = 'Freeing up space…';
  const res = await fetch('/api/free-space', {method: 'POST'}).then(r => r.json()).catch(() => ({ok: false}));
  if (!res.ok) { alert('Something went wrong. Nothing was lost.'); showSpace(); return; }
  alert(`Freed ${fmtSize(res.freed)}.` + (res.skipped ? ' (A project that was busy making a video was skipped.)' : ''));
  openProjects();
}
async function switchTo(folder, video) {
  if (saveTimer) await save(false);
  const r = await fetch('/api/open-project?folder=' + encodeURIComponent(folder), {method: 'POST'}).then(r => r.json()).catch(() => ({ok: false}));
  if (!r.ok) { alert(r.error || 'That project could not be opened.'); return false; }
  if (video !== undefined) location.href = '/' + (video ? '?p=' + video : '');
  return true;
}
$('#projBtn').onclick = () => openProjects();
// The storyboard page for the open project. "from" is the video to come back to.
$('#sbBtn').onclick = () => { location.href = '/storyboard?folder=' + encodeURIComponent(OPEN_PROJECT || '') + '&p=' + NAME + '&from=' + NAME; };
$('#projName').onclick = () => openProjects(OPEN_PROJECT);
$('#pClose').onclick = () => { if (P) $('#projModal').hidden = true; };
$('#pBack').onclick = () => showProjects(null);
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#projModal').hidden) { pOpen ? showProjects(null) : $('#pClose').onclick(); } });
$('#pGrid').onclick = async e => {
  const t = e.target.closest('.tile'); if (!t) return;
  if ('newproject' in t.dataset) {
    const title = prompt('Name your new project (a folder for one or more videos):');
    if (!title || !title.trim()) return;
    const r = await fetch('/api/new-project?title=' + encodeURIComponent(title.trim()), {method: 'POST'}).then(r => r.json());
    if (r.ok) location.href = '/';
    return;
  }
  if (t.dataset.folder) return showProjects(t.dataset.folder);
  const p = pOpen; if (!p) return;
  if (p.status === 'archived') return $('#pFoot [data-reopen]').click();
  if (t.dataset.video) return p.open ? (location.href = '/?p=' + t.dataset.video) : switchTo(p.folder, t.dataset.video);
  if ('newvideo' in t.dataset) {
    const name = prompt('Name the new video:', 'My new video'); if (name === null) return;
    if (!p.open && !(await switchTo(p.folder))) return;
    const r = await fetch('/api/new-video?title=' + encodeURIComponent(name), {method: 'POST'}).then(r => r.json());
    if (r.ok) location.href = '/?p=' + r.name;
  }
};
$('#pFoot').onclick = async e => {
  const b = e.target.closest('button'), p = pOpen;
  if (b && 'free' in b.dataset) return freeSpace(b);
  if (b && 'credits' in b.dataset) return showCredits();
  if (!b || !p) return;
  if ('reopen' in b.dataset) {
    if (confirm(`Open "${p.title}"? It takes about 10 minutes to get ready.`)) switchTo(p.folder, '');
    return;
  }
  if (!p.open && !(await switchTo(p.folder))) return;  // the buttons below work on the open project
  if ('finder' in b.dataset) return fetch('/api/show-project', {method: 'POST'});
  if ('archive' in b.dataset) {
    const pl = await fetch('/api/archive-plan').then(r => r.json());
    let msg = `Done with "${p.title}"?\n\n` +
      `It keeps your videos and the ${pl.keep_count} photos and clips they use, and goes from ${fmtSize(pl.now_bytes)} to about ${fmtSize(pl.keep_bytes + pl.finished_bytes)}.\n\n` +
      `The other ${pl.trash_count} photos and clips go to the Trash (they're still in Google Photos or wherever they came from).\n\n` +
      `You can open it again any time.`;
    if (pl.missing_songs.length) msg += `\n\n${pl.missing_songs.length} song(s) couldn't be found and won't be kept.`;
    if (!confirm(msg)) return;
    if (saveTimer) await save(false);
    b.disabled = true; b.textContent = 'Putting it away…';
    const r = await fetch('/api/archive', {method: 'POST'}).then(r => r.json()).catch(() => ({ok: false}));
    if (!r.ok) { alert(r.error || 'Something went wrong. Nothing more was changed.'); b.disabled = false; return; }
    location.reload();
  }
};
function waitUntilReady(rd) {
  if (rd.state === 'archived') { P = null; openProjects(); return; }  // pick a project (or reopen this one)
  $('#readyCover').hidden = false;
  $('#rTitle').textContent = `Getting "${rd.project}" ready to edit.`;
  if (rd.state === 'failed') { $('#rProg').textContent = 'Something went wrong while getting it ready. Ask Claude to look at .helper/getting-ready.log in the project folder.'; return; }
  $('#rProg').textContent = rd.total ? `${Math.min(rd.done, rd.total)} of ${rd.total} pictures made · ${rd.mins} min so far` : 'Starting…';
  setTimeout(async () => {
    const n = await fetch('/api/ready').then(r => r.json()).catch(() => rd);
    if (n.state === 'ready') location.reload(); else waitUntilReady(n);
  }, 3000);
}

/* ---------- ⓘ hover notes ---------- */
const tipBox = document.createElement('div'); tipBox.id = 'tipBox'; tipBox.hidden = true; document.body.append(tipBox);
document.addEventListener('mouseover', e => {
  const i = e.target.closest && e.target.closest('.info[data-tip]');
  if (!i) { tipBox.hidden = true; return; }
  tipBox.textContent = i.dataset.tip; tipBox.hidden = false;
  const r = i.getBoundingClientRect(), w = tipBox.offsetWidth, h = tipBox.offsetHeight;
  tipBox.style.left = clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8) + 'px';
  tipBox.style.top = (r.bottom + 8 + h > innerHeight ? r.top - h - 8 : r.bottom + 8) + 'px';
});

/* ---------- 2.2: Simple mode (option A of the simple-mode mockups) ----------
   A slim strip of icons down the left. Each one slides its shelf panel out over the left side; click away or ✕ tucks it back.
   Settings show as a floating card only when something is picked. The timeline is one short row of shots, with a handle for
   the full one. The Simple / Full editor switch at the top right flips to the full editor; the choice is kept on this Mac.
   The Words button shows only Words, Captions and Name bars; Effects shows the rest (the full editor's Effects shows all). */
// Director's own icons (not Canva's): each sits in a small tile in the color its row has on the timeline
const SIMPLE_ICON = {
  videos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M7.5 4v16M16.5 4v16" /><path d="M3.8 8h3M3.8 12h3M3.8 16h3M17.2 8h3M17.2 12h3M17.2 16h3" stroke-linecap="round"/></svg>',
  photos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="2.5" y="6" width="13" height="13" rx="1.5" transform="rotate(-9 9 12.5)"/><rect x="8.5" y="5" width="13" height="13" rx="1.5" transform="rotate(7 15 11.5)" fill="var(--panel)"/><path d="M10 15.5l3-3 2.5 2.5 2-2 2.4 2.4" stroke-linecap="round" transform="rotate(7 15 11.5)"/></svg>',
  music: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/></svg>',
  words: '<svg viewBox="0 0 24 24"><text x="12" y="17.5" text-anchor="middle" fill="currentColor" font-family="Georgia,serif" font-weight="700" font-size="15">Aa</text></svg>',
  effects: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20L15 9"/><path d="M13.5 7.5l3 3"/><path d="M18 3v3M16.5 4.5h3M20 11v2M19 12h2M10 3v2M9 4h2"/></svg>',
  full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>',
};
const SIMPLE_NAMES = {videos: 'Videos', photos: 'Photos', music: 'Music', words: 'Words', effects: 'Effects'};
const WORDISH = ['words', 'captions', 'lower'];
let shelfOpen = null;
const isSimple = () => document.body.classList.contains('simple');
$('#rail').innerHTML = Object.keys(SIMPLE_NAMES).map(k => `<button data-open="${k}" class="k-${k}"><i>${SIMPLE_ICON[k]}</i>${SIMPLE_NAMES[k]}</button>`).join('') +
  `<span class="grow"></span><button data-full title="Show every tool" class="k-full"><i>${SIMPLE_ICON.full}</i>Full editor</button>`;
const TL_SMALL = '⌃ <b>Show the full timeline</b> words, pictures on top, sounds and music rows', TL_BIG = '⌄ <b>Smaller timeline</b> just the shots';
$('#tlHandle').innerHTML = TL_SMALL;
function openShelf(what) {
  if (shelfOpen === what) return closeShelf();
  shelfOpen = what;
  libTab = what === 'words' ? 'effects' : what;
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === libTab));
  document.body.classList.toggle('shelfWords', what === 'words');
  document.body.classList.toggle('shelfFx', what === 'effects');
  if (what === 'words' && !WORDISH.includes(fxTab)) fxTab = 'words';
  if (what === 'effects' && WORDISH.includes(fxTab)) fxTab = 'moves';
  $('#paneTitle').textContent = SIMPLE_NAMES[what];
  document.body.classList.add('libOpen');
  document.querySelectorAll('#rail [data-open]').forEach(b => b.classList.toggle('on', b.dataset.open === what));
  renderLibrary();
}
function closeShelf() {
  shelfOpen = null; document.body.classList.remove('libOpen');
  document.querySelectorAll('#rail [data-open]').forEach(b => b.classList.remove('on'));
}
// fit the whole video into the short timeline
function fitSimple() {
  if (!P || !total) return;
  const zs = $('#zoom'), w = $('#timeline').clientWidth - 24;
  if (w > 100) { pps = clamp(w / total, +zs.min || 1, +zs.max || 200); zs.value = pps; renderTimeline(); }
}
function setSimple(on, keep = true) {
  document.body.classList.toggle('simple', on);
  if (!on) { closeShelf(); document.body.classList.remove('shelfWords', 'shelfFx', 'tlBig'); $('#tlHandle').innerHTML = TL_SMALL; }
  document.querySelectorAll('#modeSw button').forEach(b => b.classList.toggle('on', (b.dataset.mode === 'simple') === on));
  if (keep) try { localStorage.setItem('editorMode', on ? 'simple' : 'full'); } catch (e) {}
  if (P) { renderLibrary(); renderTimeline(); renderFrame(); if (on) fitSimple(); scheduleState(); }
  dispatchEvent(new Event('resize'));
}
document.addEventListener('click', e => {
  const t = e.target;
  const m = t.closest('#modeSw button'); if (m) return setSimple(m.dataset.mode === 'simple');
  if (!isSimple()) return;
  if (t.closest('#rail [data-full]')) return setSimple(false);
  const r = t.closest('#rail [data-open]'); if (r) return openShelf(r.dataset.open);
  if (t.closest('#paneX')) return closeShelf();
  if (t.closest('#insX')) { sel = null; renderTimeline(); renderInspector(); scheduleState(); return; }
  if (t.closest('#tlHandle')) {
    const big = document.body.classList.toggle('tlBig'); $('#tlHandle').innerHTML = big ? TL_BIG : TL_SMALL;
    renderTimeline(); dispatchEvent(new Event('resize')); return;
  }
});
// a click anywhere else tucks the shelf back (not on the picture, so words can be dragged there with it open)
addEventListener('pointerdown', e => {
  if (shelfOpen && isSimple() && !e.target.closest('#library,#rail,#stage,#tour,#motionModal,#srcModal,#projModal,#tipBox,#beatPop,#shapePop')) closeShelf();
}, true);
// while something is dragged from the shelf, the shelf gets out of the way so the timeline shows
addEventListener('dragstart', e => { if (isSimple() && e.target.closest && e.target.closest('#library')) setTimeout(() => document.body.classList.add('sDrag'), 0); });
addEventListener('dragend', () => document.body.classList.remove('sDrag'));
addEventListener('drop', () => document.body.classList.remove('sDrag'));
addEventListener('keydown', e => { if (e.key === 'Escape' && shelfOpen && !e.target.matches('input,textarea,select')) closeShelf(); });
// On a narrow screen (a phone), the picture always shows whole: a panel stops just under it, and the bar on top drags it
// taller. If the panel needs more room (a tall video), the picture shrinks so it still shows whole above it.
const PHONE = matchMedia('(max-width: 700px)');
let phoneH = null, fitting = false;
document.body.insertAdjacentHTML('beforeend', '<div id="phGrab" hidden title="Drag to make the panel taller or shorter"><i></i></div>');
const phonePanel = () => document.body.classList.contains('libOpen') ? $('#library') : document.body.classList.contains('insProj') ? null : $('#inspector');
function fitPhone() {
  if (fitting) return; fitting = true;
  const v = $('#viewer'), grab = $('#phGrab'), on = isSimple() && PHONE.matches, pan = on ? phonePanel() : null;
  [$('#library'), $('#inspector')].forEach(x => { if (x !== pan) x.style.height = ''; });
  const vt = v.getBoundingClientRect().top, full = Math.min(v.clientWidth / frameAR(), innerHeight * 0.5);
  v.style.height = on ? full + 'px' : '';
  if (!pan) { grab.hidden = true; phoneH = null; $('#insX').style.top = ''; fitting = false; return; }
  const railTop = $('#rail').getBoundingClientRect().top;
  pan.style.height = 'auto';
  const need = pan.offsetHeight + 22, room = railTop - (vt + full) - 6, minH = Math.min(need, innerHeight * 0.38);
  let h = phoneH ?? Math.min(need, Math.max(room, minH));
  h = Math.max(90, Math.min(h, railTop - 120));
  pan.style.height = h + 'px';
  const top = railTop - h;
  v.style.height = Math.max(60, Math.min(full, top - 6 - vt)) + 'px';   // the panel would cover the picture: shrink the picture
  grab.hidden = false; grab.style.bottom = (innerHeight - railTop + h - 22) + 'px';
  $('#insX').style.top = (top + 6) + 'px';
  fitting = false;
}
const refitPhone = () => requestAnimationFrame(fitPhone);
$('#phGrab').addEventListener('pointerdown', e => {
  const pan = phonePanel(); if (!pan) return;
  e.preventDefault();
  const y0 = e.clientY, h0 = pan.offsetHeight;
  const mv = ev => { phoneH = h0 + (y0 - ev.clientY); fitPhone(); };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
});
new MutationObserver(() => { if (PHONE.matches) refitPhone(); }).observe($('#inspector'), {childList: true});
new MutationObserver(() => { if (!document.body.classList.contains('libOpen') && !phonePanel()) phoneH = null; refitPhone(); }).observe(document.body, {attributes: true, attributeFilter: ['class']});
addEventListener('resize', refitPhone);
{ let m = null; try { m = localStorage.getItem('editorMode'); } catch (e) {} setSimple(m ? m === 'simple' : true, false); }

/* ---------- First-time tour: points at each part, one step at a time ---------- */
let TOUR = [
  ['#projBtn', 'Your projects', 'Every project and video lives here. Click + to start a new one.'],
  ['#library', 'Your photos, videos, music and effects', 'Drag anything onto the timeline to add it. Double-click a video to watch the whole thing. Effects has titles, movements and transitions. The i button tells you more.'],
  ['#viewer', 'The preview', 'Watch your edit here. Press the space bar to play and pause. The finished video looks sharper.'],
  ['#timelineWrap', 'The timeline', 'Your video, left to right. Drag clips to reorder them and drag their ends to trim. Words, photos on top, sound and music each get a row.'],
  ['#rowMain', 'Fine-tune a clip', 'Double-click a clip to pick the exact part you want, or to zoom in and slowly move the picture.'],
  ['#tbEdit', 'Editing tools', 'Undo, history, split and delete. Shortcuts: ⌘Z undoes, B splits at the red line, Delete removes.'],
  ['#beatBtn', 'Beat and shape', '♪ shows the music\'s beat and can make what you drag snap to it. The shape button beside it makes a Tall (phone) or Square copy.'],
  ['#inspector', 'Settings', 'Click anything on the timeline and its settings show here: sound, fades, color and words. Click a heading to open it. Hover over ⓘ for tips.'],
  ['#dock', 'Ask Claude', 'You\'re the director. Tell Claude what you want, by typing here or by holding the Option key and talking. Claude sees what you have selected.'],
  ['#makeBtn', 'Make the video', 'When you like it, click here and pick a size. It lands in your Downloads folder.'],
  ['#tourBtn', 'That\'s it', 'Click ? any time to see this again.'],
];
// simple mode's own tour (2.2): its parts, then a click on Full editor and a look around there, then back to Simple.
// A step can say which screen it needs (mode) or wait for a click on the lit-up part (click).
const TOUR_FULL = TOUR, TOUR_SIMPLE = [
  ['#modeSw', 'Simple or full', 'You\'re in Simple: just the basics. Full editor shows every tool, and Simple brings you back.', {mode: 'simple'}],
  ['#rail', 'Your things', 'Videos, photos, music, words and effects. Click one and its panel slides out. Drag anything onto the shots at the bottom to add it.', {mode: 'simple'}],
  ['#viewer', 'The preview', 'Watch your edit here. Press the space bar to play and pause. Double-click words on the picture to change them right there.', {mode: 'simple'}],
  ['#timelineWrap', 'Your shots', 'Your video, left to right. Click a shot to change it, drag to reorder. Show the full timeline brings every row.', {mode: 'simple'}],
  ['#dock', 'Ask Claude', 'You\'re the director. Tell Claude what you want, by typing here or by holding the Option key and talking.', {mode: 'simple'}],
  ['#makeBtn', 'Make the video', 'When you like it, click here and pick a size. It lands in your Downloads folder.', {mode: 'simple'}],
  ['#modeSw [data-mode="full"]', 'Now the full editor', 'Click Full editor to see every tool. Nothing in your video changes.', {mode: 'simple', click: true}],
  ['#library', 'The shelf', 'Everything from the icon strip, all in one place: Videos, Photos, Music and Effects. The i button tells you more about each tab.', {mode: 'full'}],
  ['#timelineWrap', 'The full timeline', 'Every row: words, pictures on top, the shots, clip sound, sound effects and music. Drag things to move them and drag their ends to trim.', {mode: 'full'}],
  ['#rowMain', 'Fine-tune a clip', 'Double-click a clip to pick the exact part you want, or to zoom in and slowly move the picture.', {mode: 'full'}],
  ['#tbEdit', 'Editing tools', 'Undo, history, split and delete. Shortcuts: ⌘Z undoes, B splits at the red line, Delete removes.', {mode: 'full'}],
  ['#beatBtn', 'Beat and shape', '♪ shows the music\'s beat and can make what you drag snap to it. The shape button beside it makes a Tall (phone) or Square copy.', {mode: 'full'}],
  ['#inspector', 'Settings', 'Click anything on the timeline and its settings show here. With nothing picked, this shows your video\'s brief and music.', {mode: 'full'}],
  ['#modeSw [data-mode="simple"]', 'Back to Simple', 'That\'s the full editor. Done takes you back to Simple. Switch any time up here, and click ? to see this tour again.', {mode: 'full', back: true}],
];
let tourAt = -1, tourMoved = false;
function startTour() { TOUR = isSimple() ? TOUR_SIMPLE : TOUR_FULL; tourMoved = false; closeShelf(); $('#projModal').hidden = true; tourAt = 0; $('#tour').hidden = false; showTourStep(); }
function endTour() {
  $('#tour').hidden = true; $('#tour').classList.remove('waitClick'); tourAt = -1;
  if (tourMoved && !isSimple()) setSimple(true);   // the tour took them to the full editor: bring them back
  tourMoved = false;
  try { localStorage.setItem('tourDone', '1'); } catch (e) {}
}
function showTourStep() {
  const [q, title, text, o = {}] = TOUR[tourAt];
  if (o.mode && (o.mode === 'simple') !== isSimple()) { tourMoved = true; setSimple(o.mode === 'simple', false); return requestAnimationFrame(() => requestAnimationFrame(showTourStep)); }
  const el = $(q);
  if (!el || !el.getClientRects().length) return tourAt < TOUR.length - 1 ? (tourAt++, showTourStep()) : endTour();
  $('#tour').classList.toggle('waitClick', !!o.click);   // the lit-up button can be clicked (Next works too)
  const r = el.getBoundingClientRect(), pad = 6, hole = $('#tourHole'), bub = $('#tourBubble');
  Object.assign(hole.style, {left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px'});
  $('#tourT').textContent = title; $('#tourP').textContent = text;
  $('#tourN').textContent = `${tourAt + 1} of ${TOUR.length}`;
  $('#tourBack').hidden = tourAt === 0;
  $('#tourNext').textContent = tourAt === TOUR.length - 1 ? 'Done' : 'Next';
  const bw = 300, bh = bub.offsetHeight || 150;
  let top = r.bottom + 14, left = r.left + r.width / 2 - bw / 2;          // below it if there's room...
  if (top + bh > innerHeight - 10) top = r.top - bh - 14;                 // ...otherwise above
  if (top < 10) { top = clamp(r.top + r.height / 2 - bh / 2, 10, innerHeight - bh - 10); left = r.right + 14 > innerWidth - bw - 10 ? r.left - bw - 14 : r.right + 14; }  // big areas: beside it
  bub.style.left = clamp(left, 10, innerWidth - bw - 10) + 'px'; bub.style.top = top + 'px';
}
// a click on the lit-up button in a "click" step: the switch does its job, then the tour goes on
document.addEventListener('click', e => {
  if (tourAt < 0) return; const s = TOUR[tourAt], o = s && s[3] || {};
  if (o.click && e.target.closest(s[0])) { tourMoved = true; tourAt++; requestAnimationFrame(() => requestAnimationFrame(showTourStep)); }
});
$('#tourNext').onclick = () => { if (tourAt >= TOUR.length - 1) return endTour(); tourAt++; showTourStep(); };
$('#tourBack').onclick = () => { if (tourAt > 0) { tourAt--; showTourStep(); } };
$('#tourSkip').onclick = endTour;
$('#tourBtn').onclick = startTour;
// Settings (the gear), with My style: your taste for every video, in every project
async function openSettings() {
  const st = await fetch('/api/settings').then(r => r.json()).catch(() => ({}));
  let el = $('#setBox');
  if (!el) { el = document.createElement('div'); el.id = 'setBox'; document.body.appendChild(el); }
  el.hidden = false;
  el.innerHTML = `<div class="sb"><button class="x" data-close title="Close">✕</button>
    <h3>⚙ Settings</h3>
    <label class="big"><b>My style</b><span>Your taste for every video, one line each. Claude follows it in every project, and adds to it when you say things like "I always like..."</span>
      <textarea id="setStyle" rows="7" placeholder="Short clips, 3 to 5 seconds&#10;Calm, warm music. No cheesy songs&#10;Titles in white, simple and clean&#10;No zoom-in effects on photos&#10;End on a happy moment">${esc(st.my_style || '')}</textarea></label>
    <label><b>Your name</b><span>What Claude calls you.</span><input id="setName" value="${esc(st.your_name || '')}"></label>
    <label><b>Music folder</b><span>Where your songs are. Claude picks music from here.</span>
      <span class="frow"><input id="setMusic" value="${esc(st.music_folder || '')}"><button class="mini" data-pick-music>Choose…</button></span></label>
    <label class="check"><input type="checkbox" id="setDl"${st.copy_to_downloads !== false ? ' checked' : ''}> Also put finished videos in Downloads</label>
    <p class="setLink"><a href="/changes">Shared changes &rarr;</a> <span>Changes people loved and shared, each with a clip. Your own changes are kept safe through every update.</span></p>
    <div class="row"><button class="primary" data-save>Save</button><span class="saved"></span></div></div>`;
  el.querySelector('[data-close]').onclick = () => { el.hidden = true; };
  el.onclick = e => { if (e.target === el) el.hidden = true; };
  el.querySelector('[data-pick-music]').onclick = async () => {
    const r = await fetch('/api/pick-folder', {method: 'POST'}).then(r => r.json()).catch(() => ({}));
    if (r.path) $('#setMusic').value = r.path;
  };
  el.querySelector('[data-save]').onclick = async () => {
    await fetch('/api/settings', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
      my_style: $('#setStyle').value, your_name: $('#setName').value.trim(), music_folder: $('#setMusic').value.trim(),
      copy_to_downloads: $('#setDl').checked})});
    el.querySelector('.saved').textContent = '✓ Saved. Claude uses it from your next message.';
    setTimeout(() => { el.hidden = true; }, 1400);
  };
  $('#setStyle').focus();
}
$('#setBtn').onclick = openSettings;
addEventListener('resize', () => { if (tourAt >= 0) showTourStep(); });
addEventListener('keydown', e => {
  if (tourAt < 0) return;
  if (e.key === 'Escape') endTour(); else if (e.key === 'ArrowRight' || e.key === 'Enter') $('#tourNext').click(); else if (e.key === 'ArrowLeft') $('#tourBack').click();
  e.preventDefault(); e.stopImmediatePropagation();  // no editing shortcuts while the tour is showing
}, true);
function maybeFirstTour() { let done = false; try { done = !!localStorage.getItem('tourDone'); } catch (e) {} if (!done) setTimeout(startTour, 600); }

/* ---------- Update notice: a newer version is on GitHub ---------- */
async function checkUpdate() {
  const r = await fetch('/api/update').then(r => r.json()).catch(() => null);
  if (!r) return;
  document.getElementById('updBtn')?.remove();
  if (!r.latest) return;
  const b = document.createElement('button');
  b.id = 'updBtn'; b.textContent = '✨ Update ready';
  b.title = `Director ${r.latest} is ready. You have ${r.current}.`;
  b.onclick = e => { e.stopPropagation(); showUpdate(r); };
  $('#setBtn').before(b);
}
function showUpdate(r) {
  let el = document.getElementById('updPop');
  if (el) { el.remove(); return; }
  el = document.createElement('div'); el.id = 'updPop';
  const phrase = 'update my video editor';
  el.innerHTML = `<b>Director ${esc(r.latest)} is ready</b><small>You have version ${esc(r.current)}.</small>
    <div class="h">What's new</div><ul>${r.new.flatMap(c => c.new || []).map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    <div class="h">To get it</div><p>Tell Claude: <b>"${phrase}"</b> <button data-copy>Copy</button></p>
    <p class="note">Your projects, music and settings stay just as they are. When Claude is done, quit Director and open it again.</p>
    <div class="end"><button data-close>Got it</button></div>`;
  el.onclick = e => e.stopPropagation();
  el.querySelector('[data-copy]').onclick = async e => { try { await navigator.clipboard.writeText(phrase); e.target.textContent = '✓ Copied'; } catch (err) {} };
  el.querySelector('[data-close]').onclick = () => el.remove();
  document.body.appendChild(el);
  setTimeout(() => addEventListener('click', function off() { el.remove(); removeEventListener('click', off); }), 0);
}
checkUpdate(); setInterval(checkUpdate, 6 * 3600 * 1000);

load();
