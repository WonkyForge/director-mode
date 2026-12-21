"""Make the finished video from an editor project file (edits/<name>.json).

Run:  "$(python3 edits/tools.py python)" edits/render.py video1   (AVE_PROJECT=<project folder> picks the project)
Each piece is rendered on its own and remembered, so after small changes only the changed
pieces are re-made. Then the pieces are joined (with any crossfades) and the music is mixed in.
"""
import sys, os, re, json, math, hashlib, pathlib, datetime, shutil, urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import build as B
import settings as S  # your music folder and Downloads choice (settings.json)
from build import run, W, H, FPS

SEG = B.WORK / "segments"


def h(obj):
    return hashlib.md5(json.dumps(obj, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]


# Shapes (2026-12-04): Wide 1920x1080, Tall 1080x1920 (phones), Square 1080x1080. main() sets W and H from the
# video's "shape". The editor's preview uses the same rules (editor/app.js, frameFit).
SIZES = {"wide": (1920, 1080), "tall": (1080, 1920), "square": (1080, 1080)}


def canvas(w, hh, BW, BH, look=None, blur=60):
    """Put a picture of size w x hh into a BW x BH frame. It fills the frame (cropped around its "focus", centered
    if none) unless it's much narrower than the frame: then all of it shows on a blurred copy. "fit" overrides."""
    look = look or {}
    fill = look["fit"] == "fill" if look.get("fit") else w / hh >= (BW / BH) * 0.675
    if fill:
        f = look.get("focus") or {}
        fx, fy = float(f.get("x", 0.5)), float(f.get("y", 0.5))
        return f"scale={BW}:{BH}:force_original_aspect_ratio=increase,crop={BW}:{BH}:(iw-{BW})*{fx:.4f}:(ih-{BH})*{fy:.4f},setsar=1"
    return (f"split[a][b];[a]scale={BW}:{BH}:force_original_aspect_ratio=increase,crop={BW}:{BH},"
            f"boxblur={blur}:2,eq=brightness=-0.12[bg];[b]scale={BW}:{BH}:force_original_aspect_ratio=decrease:force_divisible_by=2[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1")


def look_of(o):
    """The parts of a piece that change how its picture sits in the frame."""
    return {k: o[k] for k in ("fit", "focus") if o.get(k)}


def ease_q(q, m):
    """How far along a move is. "ease": "smooth" starts gently, speeds up, and settles gently (a soft S curve with
    no push at either end, like fading music in and out), the same curve as the editor's preview and engine.js easeSoft.
    Without it the move keeps one even pace."""
    return f"({q}*{q}*{q}*({q}*(6*{q}-15)+10))" if m.get("ease") == "smooth" else q


def motion_rect(src, dur, m, look=None):
    """Slow move from the start box to the end box (boxes are x, y, w parts of the 16:9 frame)."""
    p = B.WORK / "motion2" / f"{h([src, dur, m] + ([W, H, look] if (W, H) != (1920, 1080) or look else []))}.mp4"
    if B.reuse(p):
        return p
    p.parent.mkdir(parents=True, exist_ok=True)
    png = B.photo_png(src)
    w, hh = B.probe_wh(png)
    BW, BH = 2 * W, 2 * H
    canvas_f = canvas(w, hh, BW, BH, look)
    n = max(1, int(round(dur * FPS)))
    a, b = m["start"], m["end"]
    q = ease_q(f"(on/{max(1, n - 1)})", m)
    lerp = lambda k: f"({a[k]}+({b[k]}-{a[k]})*{q})"
    z, x, y = f"1/{lerp('w')}", f"{lerp('x')}*iw", f"{lerp('y')}*ih"
    vf = f"{canvas_f},zoompan=z='{z}':x='{x}':y='{y}':d={n}:s={W}x{H}:fps={FPS},format=yuv420p"
    run(["ffmpeg", "-v", "error", "-y", "-i", str(png), "-filter_complex", vf, "-frames:v", str(n),
         "-c:v", "libx264", "-crf", "16", "-preset", "medium", str(p)])
    return p


LIVE = json.loads((B.WORK / "live.json").read_text()) if (B.WORK / "live.json").exists() else {}
FULL = {"x": 0, "y": 0, "w": 1}


def has_motion(m):
    return bool(m) and not (m["start"] == FULL and m["end"] == FULL) and not all(
        abs(m[k][j] - FULL[j]) < 1e-4 for k in ("start", "end") for j in "xyw")


def shown_wh(path):
    """Width and height as the picture is shown (phones store some clips sideways with a turn flag)."""
    out = run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
               "stream=width,height:stream_side_data=rotation", "-of", "json", str(path)])
    st = json.loads(out)["streams"][0]
    rot = next((abs(int(sd["rotation"])) for sd in st.get("side_data_list", []) if "rotation" in sd), 0)
    return (st["height"], st["width"]) if rot in (90, 270) else (st["width"], st["height"])


def moving_video(path, start, dur, m, live_dur=None, look=None):
    """A video (or Live Photo clip) with the same green-to-red box move photos get. No sound.
    A Live clip plays at its real speed (slowing it down looked choppy) and holds its last frame if asked for more time."""
    m = m or {"start": FULL, "end": FULL}
    p = B.WORK / "motion_v" / f"{h([str(path), start, dur, m, live_dur] + ([W, H, look] if (W, H) != (1920, 1080) or look else []))}.mp4"
    if B.reuse(p):
        return p
    p.parent.mkdir(parents=True, exist_ok=True)
    w, hh = shown_wh(path)
    BW, BH = 2 * W, 2 * H
    canvas_f = canvas(w, hh, BW, BH, look)
    n = max(1, int(round(dur * FPS)))
    a, b = m["start"], m["end"]
    q = ease_q(f"(on/{max(1, n - 1)})", m)
    lerp = lambda k: f"({a[k]}+({b[k]}-{a[k]})*{q})"
    pre = ""
    if live_dur:
        pre = f"tpad=stop_mode=clone:stop_duration={dur:.3f},"
        inp = ["-i", str(path)]
    else:
        inp = ["-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", str(path)]
    vf = (f"{pre}fps={FPS},{canvas_f},zoompan=z='1/{lerp('w')}':x='{lerp('x')}*iw':y='{lerp('y')}*ih':d=1:s={W}x{H}:fps={FPS},"
          f"format=yuv420p")
    run(["ffmpeg", "-v", "error", "-y", *inp, "-filter_complex", vf, "-frames:v", str(n), "-an",
         "-c:v", "libx264", "-crf", "16", "-preset", "medium", str(p)])
    return p


def picture(src, dur, m, live, look=None):
    """Moving picture for a photo: the Live Photo clip if asked for and there is one, else the still."""
    if live and src in LIVE:
        clip, cd = B.MEDIA / LIVE[src]["clip"], LIVE[src]["dur"]
        # real speed, like on the phone; if the spot is longer, it holds the last frame while the move goes on
        # (blending into the still photo jumped, because the phone trims the edges off the Live clip)
        return moving_video(clip, 0, dur, m, cd, look)
    return motion_rect(src, dur, m, look)


# Transitions that overlap the two pieces (Phase 2, 2026-12-02). "black" is a dip: fade out, then fade in.
MOVING = ("slideleft", "slideright", "slideup", "slidedown", "smoothup", "smoothdown", "zoom", "wipe", "wiperight", "wipeup", "wipedown", "smoothleft", "smoothright", "circle")  # transitions that move or cut off the pictures
XFADE = {"crossfade": "fade", "white": "fadewhite", "slideleft": "slideleft", "slideright": "slideright", "slideup": "slideup", "slidedown": "slidedown",
         "smoothup": "smoothup", "smoothdown": "smoothdown",
         "wipe": "wipeleft", "wiperight": "wiperight", "wipeup": "wipeup", "wipedown": "wipedown",
         "smoothleft": "smoothleft", "smoothright": "smoothright", "whip": "hblur", "zoom": "zoomin", "circle": "circleopen"}


def color_filter(c):
    """Brightness, contrast, warmth and color from the editor's Color sliders (each -1 to 1, 0 = untouched).
    The editor's preview uses the same numbers."""
    if not c:
        return ""
    b, k, w, s = (float(c.get(x, 0) or 0) for x in "bcws")
    if max(abs(b), abs(k), abs(w), abs(s)) < 1e-3:
        return ""
    sat = 1 + s * 0.6 if s > 0 else 1 + s
    f = f"eq=brightness={b * 0.12:.4f}:contrast={1 + k * 0.35:.4f}:saturation={sat:.4f}"
    if abs(w) > 1e-3:
        f += (f",colorbalance=rs={w * .08:.4f}:rm={w * .12:.4f}:rh={w * .05:.4f}"
              f":bs={-w * .08:.4f}:bm={-w * .12:.4f}:bh={-w * .05:.4f}")
    return f


ANIM_TYPES = tuple(re.findall(r"STYLES\.(\w+)\s*=", (B.ROOT / "editor" / "titles.js").read_text()))  # the title collection


def anim_title(tx):
    """An animated title as a see-through video (made once, then remembered).
    Opens edits/anim.html in a hidden browser, poses the title at every frame and saves the pictures."""
    p = B.WORK / "anim_titles" / f"{h([tx.get('type'), tx.get('a', ''), tx.get('b', ''), tx.get('c', ''), tx['len'], (B.ROOT / 'editor' / 'titles.js').read_text()] + ([W, H] if (W, H) != (1920, 1080) else []))}.mov"
    if B.reuse(p):
        return p
    p.parent.mkdir(parents=True, exist_ok=True)
    from urllib.parse import urlencode
    from playwright.sync_api import sync_playwright
    import tempfile
    n = max(1, int(round(tx["len"] * FPS)))
    with tempfile.TemporaryDirectory() as d, sync_playwright() as pw:
        br = pw.chromium.launch()
        pg = br.new_page(viewport={"width": W, "height": H})
        pg.goto((B.ROOT / "edits" / "anim.html").as_uri() + "?" + urlencode(
            {"type": tx["type"], "a": tx.get("a", ""), "b": tx.get("b", ""), "c": tx.get("c", ""), "len": tx["len"], "w": W, "h": H}))
        pg.evaluate("window.ready")
        for f in range(n):
            pg.evaluate(f"pose({f / FPS})")
            pg.screenshot(path=f"{d}/{f:05d}.png", omit_background=True)
        br.close()
        run(["ffmpeg", "-v", "error", "-y", "-framerate", str(FPS), "-i", f"{d}/%05d.png", "-c:v", "qtrle", "-pix_fmt", "argb", str(p)])
    return p


FX = "engine"  # pieces.lower() marks 2.0 drawing-engine pieces with this type


SOFT_LOOKS = {"grain", "leak", "vignette", "snow"}  # editor/engine.js looks that stay soft when drawn small


def fx_piece(fx):
    """A 2.0 piece (editor/engine.js: words, marks, shapes) as a see-through video (made once, then remembered).
    Opens edits/engine.html in a hidden browser, poses the piece at every frame and saves the pictures.
    The preview draws it with the same engine.js, so the two match."""
    eng = (B.ROOT / "editor" / "engine.js").read_text()
    pics = [str(B.MEDIA / n.strip()) for n in str((fx.get("set") or {}).get("img") or "").split("|") if n.strip()]  # pictures inside a piece: re-made if one changes
    stamp = [[x, os.path.getmtime(x) if os.path.exists(x) else 0] for x in pics]
    p = B.WORK / "fx_pieces" / f"{h([fx, eng, W, H] + ([stamp] if stamp else []))}.mov"
    if B.reuse(p):
        return p
    p.parent.mkdir(parents=True, exist_ok=True)
    from playwright.sync_api import sync_playwright
    import tempfile
    n = max(1, int(round(fx.get("len", 3) * FPS)))
    # soft looks over the whole picture are drawn at half size and scaled back up: film grain is pure noise, and a
    # full-size picture of it took long enough to save that the browser gave up (2026-12-11)
    sc = 0.5 if fx.get("what") in SOFT_LOOKS else 1
    with tempfile.TemporaryDirectory() as d, sync_playwright() as pw:
        br = pw.chromium.launch(args=["--mute-audio"])
        pg = br.new_page(viewport={"width": round(W * sc), "height": round(H * sc)})
        pg.goto((B.ROOT / "edits" / "engine.html").as_uri() + f"?w={W}&h={H}&s={sc}&orig={urllib.parse.quote(B.MEDIA.as_uri() + '/', safe='')}")
        pg.evaluate("p => show(p)", fx)
        for f in range(n):
            pg.evaluate(f"pose({f / FPS})")
            pg.screenshot(path=f"{d}/{f:05d}.png", omit_background=True, timeout=120000)
        br.close()
        up = ["-vf", f"scale={W}:{H}:flags=bicubic"] if sc != 1 else []
        run(["ffmpeg", "-v", "error", "-y", "-framerate", str(FPS), "-i", f"{d}/%05d.png", *up, "-c:v", "qtrle", "-pix_fmt", "argb", str(p)])
    return p


def seek_frame(t):
    """How far into a picture on top to start when it began before this clip: on a whole frame, a hair early.
    (Written to 3 places, 3.5667 became 3.567, just past frame 107, so the page lost a frame and the clip under it flashed.)"""
    return max(0.0, round(t * FPS) / FPS - 0.004)


def fx_layer(fx, a, k, cur, cmd, fc, lo=0.0):
    """Lay a drawing-engine piece that starts a seconds into this segment over the picture so far (shown from lo on)."""
    mov = fx_piece(fx)
    skip, t0 = seek_frame(-a), max(0.0, a)
    cmd += ["-ss", f"{skip:.3f}", "-i", str(mov)]
    fc.append(f"[{k}:v]format=rgba,setpts=PTS-STARTPTS+{t0:.3f}/TB[o{k}];"
              f"[{cur}][o{k}]overlay=0:0:eof_action=pass:enable='gte(t,{max(t0, lo):.3f})'[v{k}]")
    return f"v{k}", k + 1


def move_track(moves, d):
    """Where a moving photo or clip is at every frame (editor/engine.js itemTrack, the same math the preview uses).
    Asked once of a hidden browser, then remembered."""
    eng = (B.ROOT / "editor" / "engine.js").read_text()
    p = B.WORK / "move_tracks" / f"{h([moves, round(d, 3), FPS, eng])}.json"
    if p.exists():
        return json.loads(p.read_text())
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=["--mute-audio"])
        pg = br.new_page()
        pg.goto((B.ROOT / "edits" / "engine.html").as_uri())
        tr = pg.evaluate("([m, d, f]) => itemTrack(m, d, f)", [moves, d, FPS])
        br.close()
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(tr))
    return tr


def _per_frame(vals):
    """An ffmpeg expression that gives vals[n] on frame n (runs of the same value are joined, the last one holds on)."""
    runs, i = [], 0
    while i < len(vals):
        j = i
        while j + 1 < len(vals) and abs(vals[j + 1] - vals[i]) < 0.05:
            j += 1
        runs.append((i, j, vals[i]))
        i = j + 1
    # looked up as a balanced tree of ifs (a long flat sum ran out of room in ffmpeg's expression reader)
    def tree(rs):
        if len(rs) == 1:
            return f"{rs[0][2]:.1f}"
        m = len(rs) // 2
        return f"if(lt(in,{rs[m][0]}),{tree(rs[:m])},{tree(rs[m:])})"
    return tree(runs)


def item_moves(moves, d, cur, fc):
    """Move the whole picture (2.0 movements on a main-row photo or clip): it turns, grows or shrinks, slides and fades
    over black, frame by frame. Each frame's four corners are worked out here and the picture is stretched onto them
    (ffmpeg's perspective filter), so the frame keeps its size. (Changing the size frame by frame didn't work: ffmpeg
    quietly scaled every frame back to the first size, so zooms were lost.)"""
    tr = move_track(moves, d)
    PW, PH = W + 4, H + 4  # a see-through edge of 2 px, so the space around the moved picture stays clear
    corners = [[] for _ in range(8)]
    for op, x, y, s, r, bl in tr:
        cx, cy, hw, hh = PW / 2 + x * W, PH / 2 + y * H, s * PW / 2, s * PH / 2
        ca, sa = math.cos(r * 3.141592653589793 / 180), math.sin(r * 3.141592653589793 / 180)
        for n, (dx, dy) in enumerate(((-hw, -hh), (hw, -hh), (-hw, hh), (hw, hh))):
            corners[2 * n].append(cx + dx * ca - dy * sa)
            corners[2 * n + 1].append(cy + dx * sa + dy * ca)
    blur = any(f[5] > 0.01 for f in tr)
    lines = []
    for f, (op, x, y, s, r, bl) in enumerate(tr):
        c = f"colorchannelmixer@mc aa {max(0.0, min(1.0, op)):.4f}" + (f", gblur@mg sigma {max(0.0, bl * W / 1920):.2f}" if blur else "")
        lines.append(f"{max(0.0, f / FPS - 0.001):.4f} [enter] {c};")
    cf = B.WORK / "move_tracks" / f"{h(lines)}.cmd"
    cf.parent.mkdir(parents=True, exist_ok=True)
    if not cf.exists():
        cf.write_text("\n".join(lines) + "\n")
    q = str(cf).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
    pers = ":".join(f"{'xy'[n % 2]}{n // 2}='{_per_frame(c)}'" for n, c in enumerate(corners))
    fc.append(f"color=black:s={W}x{H}:r={FPS}:d={d:.3f}[mb];"
              f"[{cur}]format=yuva444p,pad={PW}:{PH}:2:2:color=black@0,perspective={pers}:sense=destination:eval=frame,"
              f"crop={W}:{H}:2:2,sendcmd=f='{q}',colorchannelmixer@mc=aa=1{',gblur@mg=sigma=0' if blur else ''}[mm];"
              f"[mb][mm]overlay=0:0:shortest=1[mv]")
    return "mv"


_SOUND = {}


def has_sound(path):
    """Does this video have a sound track? (Many stock clips don't.)"""
    if str(path) not in _SOUND:
        out = run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(path)])
        _SOUND[str(path)] = bool(out.strip())
    return _SOUND[str(path)]


def frames(it):
    """A piece's length in whole video frames (the editor uses the same rule), so nothing drifts by the end."""
    raw = (it["out"] - it["in"]) if it["kind"] == "clip" else it["dur"]
    return max(1, round(raw * FPS)) / FPS


def layout(items):
    t = 0.0
    for i, it in enumerate(items):
        it["_start"], it["_dur"] = t, frames(it)
        x = 0.0
        if it.get("transition") in XFADE and i < len(items) - 1:
            nd = frames(items[i + 1])
            x = min(it.get("trans_len", 0.5), it["_dur"] / 2, nd / 2)
        it["_x"] = x
        t += it["_dur"] - x
    return t


def shift(tx):
    """Where a words picture goes: words dragged on the preview keep their spot ("pos", the center as parts of the frame)."""
    p = tx.get("pos") or {}
    return f"{round((float(p.get('x', 0.5)) - 0.5) * W)}:{round((float(p.get('y', 0.5)) - 0.5) * H)}"


def segment(items, i):
    """One finished piece: picture (clip or moving photo), its photos on top, words, fades, sound."""
    it = items[i]
    d, s0 = it["_dur"], it["_start"]
    pv = items[i - 1] if i else None
    fi = max(it.get("fade_in", 0), pv["trans_len"] / 2 if pv and pv.get("transition") == "black" else 0)
    fo = max(it.get("fade_out", 0), it["trans_len"] / 2 if it.get("transition") == "black" else 0)
    # words and photos from any piece that reach into this one's time
    texts, overs = [], []
    for o in items:
        for tx in o.get("texts", []):
            a = o["_start"] + tx["start"] - s0
            if a < d and a + tx["len"] > 0:
                texts.append((tx, a))
        for ov in o.get("overlays", []):
            a = o["_start"] + ov["start"] - s0
            if a < d and a + ov["len"] > 0:
                overs.append((ov, a))
    texts.sort(key=lambda x: x[0].get("_z", 0))  # 2.0 rows: higher rows on top (sort keeps the old order within a row)
    overs.sort(key=lambda x: x[0].get("_z", 0))
    # In a slide, zoom, wipe or circle, words and pictures on top go with the clip they started on (the editor does the
    # same): one that started before this clip waits until the change into it is over, and one that starts during the
    # change out of this clip belongs to the next clip. (Before, a piece running across a slide showed twice.)
    x_in = pv["_x"] if pv and pv.get("transition") in MOVING else 0.0
    x_out = it["_x"] if it.get("transition") in MOVING else 0.0
    lo = {}
    if x_in or x_out:
        keep = lambda lst: [(o, a) for o, a in lst if not (x_out and a >= d - x_out - 1e-6)]
        texts, overs = keep(texts), keep(overs)
        for o, a in texts + overs:
            if x_in and a < 0:
                lo[id(o)] = x_in
    key = h({"it": {k: v for k, v in it.items() if not k.startswith("_") and k not in ("texts", "overlays", "id")},
             "d": d, "fi": fi, "fo": fo, "texts": [[tx, round(a, 3)] + ([round(lo[id(tx)], 3)] if id(tx) in lo else []) for tx, a in texts],
             "overs": [[ov, round(a, 3)] + ([round(lo[id(ov)], 3)] if id(ov) in lo else []) for ov, a in overs],
             # bump when the way Live Photo clips are made changes, so old pieces get re-made
             "seek_rule": 2, "live_rule": 2 if it.get("live") or any(ov.get("live") for ov, _ in overs) else 0,
             # words: re-made when the banner/caption look changes (lower third, 2026-12-03)
             "frames_rule": 1,
             **({"dip_in": pv["trans_color"]} if pv and pv.get("transition") == "black" and pv.get("trans_color") else {}),
             **({"moves_rule": 4} if it.get("moves") else {}),  # bump when the way whole pictures move changes
             **({"size": [W, H]} if (W, H) != (1920, 1080) else {}),  # pieces are cut to their exact number of frames (2026-12-03)
             "look": h((B.ROOT / "edits" / "overlay.html").read_text()) if any(tx.get("type") not in ANIM_TYPES + (FX,) for tx, _ in texts) else 0,
             # animated titles: re-made when their style in titles.js changes (thank-you order, 2026-12-03)
             "anim_look": h((B.ROOT / "editor" / "titles.js").read_text()) if any(tx.get("type") in ANIM_TYPES for tx, _ in texts) else 0,
             # 2.0 drawing-engine pieces: re-made when editor/engine.js changes
             **({"fx_look": h((B.ROOT / "editor" / "engine.js").read_text())} if it.get("moves") or any(o.get("type") == FX for o, _ in texts + overs) else {})})
    out = SEG / f"{key}.mp4"
    if B.reuse(out):
        return out
    SEG.mkdir(parents=True, exist_ok=True)
    cmd, fc = ["ffmpeg", "-v", "error", "-y"], []
    alabel, k = "0:a", 1
    if it["kind"] == "clip" and has_motion(it.get("motion")):
        base = B.proxy(it["src"])
        cmd += ["-i", str(moving_video(base, it["in"], d, it["motion"], look=look_of(it))), "-ss", f"{it['in']:.3f}", "-t", f"{d:.3f}", "-i", str(base)]
        fc.append(f"[0:v]fps={FPS},setsar=1[v0]")
        has_audio, alabel, k = True, "1:a", 2
    elif it["kind"] == "clip":
        base = B.proxy(it["src"])
        cmd += ["-ss", f"{it['in']:.3f}", "-t", f"{d:.3f}", "-i", str(base)]
        bw, bh = B.probe_wh(base)
        fc.append(f"[0:v]fps={FPS},{canvas(bw, bh, W, H, look_of(it), 40)}[v0]")
        has_audio = True
    else:
        cmd += ["-i", str(picture(it["src"], d, it.get("motion") or {"start": FULL, "end": FULL}, it.get("live"), look_of(it)))]
        fc.append(f"[0:v]fps={FPS},setsar=1[v0]")
        has_audio = False
    if has_audio and not has_sound(base):  # many stock clips have no sound track at all
        has_audio = False
    cur = "v0"
    if color_filter(it.get("color")):
        fc.append(f"[v0]{color_filter(it['color'])}[vc]")
        cur = "vc"
    if it.get("moves"):
        cur = item_moves(it["moves"], d, cur, fc)
    for ov, a in overs:
        if ov.get("type") == FX:  # a mark or shape (2.0 drawing engine)
            cur, k = fx_layer(ov["fx"], a, k, cur, cmd, fc, lo.get(id(ov), 0.0))
            continue
        if pathlib.Path(ov["src"]).suffix.lower() in (".mov", ".mp4", ".m4v"):  # a video cutaway: no sound (2026-12-03)
            mp4 = moving_video(B.proxy(ov["src"]), ov.get("in", 0), ov["len"], ov.get("motion"), look=look_of(ov))  # the proxy has normal (non-HDR) colors
        else:
            mp4 = picture(ov["src"], ov["len"], ov.get("motion") or {"start": {"x": 0, "y": 0, "w": 1}, "end": {"x": 0.06, "y": 0.06, "w": 0.88}}, ov.get("live"), look_of(ov))
        skip = seek_frame(-a)
        cmd += ["-ss", f"{skip:.3f}", "-i", str(mp4)]
        t0 = max(0.0, a)
        cf = color_filter(ov.get("color"))
        fc.append(f"[{k}:v]{cf + ',' if cf else ''}setpts=PTS-STARTPTS+{t0:.3f}/TB[c{k}];[{cur}][c{k}]overlay=eof_action=pass:enable='gte(t,{max(t0, lo.get(id(ov), 0.0)):.3f})'[v{k}]")
        cur, k = f"v{k}", k + 1
    for tx, a in texts:
        if tx.get("type") == FX:  # 2.0 drawing-engine words
            cur, k = fx_layer(tx["fx"], a, k, cur, cmd, fc, lo.get(id(tx), 0.0))
            continue
        if tx.get("type") in ANIM_TYPES:  # animated title: its own see-through video, does its own in and out
            mov = anim_title(tx)
            skip = seek_frame(-a)
            t0 = max(0.0, a)
            cmd += ["-ss", f"{skip:.3f}", "-i", str(mov)]
            fc.append(f"[{k}:v]format=rgba,setpts=PTS-STARTPTS+{t0:.3f}/TB[o{k}];"
                      f"[{cur}][o{k}]overlay={shift(tx)}:eof_action=pass:enable='gte(t,{max(t0, lo.get(id(tx), 0.0)):.3f})'[v{k}]")
            cur, k = f"v{k}", k + 1
            continue
        png = B.overlay_png(tx["type"], tx.get("a", ""), tx.get("b", ""), tx.get("c", ""))
        t0, t1 = max(0.0, a), min(d, a + tx["len"])
        cmd += ["-loop", "1", "-t", f"{d:.3f}", "-i", str(png)]
        fades = []
        if a >= 0:
            fades.append(f"fade=in:st={t0:.3f}:d=0.4:alpha=1")
        if a + tx["len"] <= d + 1e-6:
            fades.append(f"fade=out:st={max(t0, t1 - 0.4):.3f}:d=0.4:alpha=1")
        fc.append(f"[{k}:v]format=rgba{',' if fades else ''}{','.join(fades)}[o{k}];"
                  f"[{cur}][o{k}]overlay={shift(tx)}:enable='between(t,{max(t0, lo.get(id(tx), 0.0)):.3f},{t1:.3f})'[v{k}]")
        cur, k = f"v{k}", k + 1
    vf = []
    # a dip can be any color ("trans_color" on the clip before the change); plain fades go to black
    dip = lambda o: ":c=0x" + o["trans_color"].lstrip("#") if o and o.get("transition") == "black" and o.get("trans_color") else ""
    if fi:
        vf.append(f"fade=in:st=0:d={fi:.3f}{dip(pv)}")
    if fo:
        vf.append(f"fade=out:st={d - fo:.3f}:d={fo:.3f}{dip(it)}")
    fc.append(f"[{cur}]{','.join(vf + ['format=yuv420p'])}[vout]")
    if has_audio:
        vol = it.get("volume", 1.0)
        boost = ",alimiter=limit=0.95" if vol > 1 else ""  # louder than 100%: keep peaks from crackling
        af = f"[{alabel}]aresample=48000,aformat=channel_layouts=stereo,volume={vol}{boost},afade=in:d={max(0.06, fi):.3f}"
        af += f",afade=out:st={max(0, d - max(0.1, fo)):.3f}:d={max(0.1, fo):.3f},apad[aout]"
        fc.append(af)
    else:
        cmd += ["-f", "lavfi", "-t", f"{d:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]
        fc.append(f"[{k}:a]anull[aout]")
    cmd += ["-filter_complex", ";".join(fc), "-map", "[vout]", "-map", "[aout]", "-t", f"{d:.3f}", "-frames:v", str(max(1, round(d * FPS))), "-r", str(FPS),
            "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", str(out)]
    run(cmd)
    return out


def join(items, segs, out):
    if not any(it["_x"] > 0 for it in items):
        lst = out.with_suffix(".txt")
        lst.write_text("".join(f"file '{s}'\n" for s in segs))
        # The picture is copied as it is. The sound is read and saved again, pinned to the picture's clock: copying it
        # kept a sliver of silent lead-in from every piece (about 0.02 s each), so by the end of a video with many
        # talking clips the voice ran most of a second behind the lips (found 2026-12-20 on a 35-clip video).
        run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c:v", "copy",
             "-af", "aresample=async=1000:first_pts=0", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", str(out)])
        return
    cmd, fc = ["ffmpeg", "-v", "error", "-y"], []
    for s in segs:
        cmd += ["-i", str(s)]
    for i in range(len(segs)):  # same clock on every piece, or crossfades refuse to join them
        fc.append(f"[{i}:v]settb=AVTB[s{i}]")
    vcur, acur, length = "s0", "0:a", items[0]["_dur"]
    for i in range(1, len(segs)):
        x = items[i - 1]["_x"]
        if x > 0:
            kind = XFADE.get(items[i - 1].get("transition"), "fade")
            if kind == "zoomin":  # ffmpeg's own zoom dives too far in; push in 60% while the next piece fades up (same as the editor)
                z = "(1+(1-P)*0.6)"
                pt = lambda n: f"a{n}(W/2+(X-W/2)/{z},H/2+(Y-H/2)/{z})"
                kind = f"custom:expr='if(eq(PLANE,0),{pt(0)},if(eq(PLANE,1),{pt(1)},{pt(2)}))*P+B*(1-P)'"
            fc.append(f"[{vcur}][s{i}]xfade=transition={kind}:duration={x:.3f}:offset={length - x:.3f}[v{i}]")
            fc.append(f"[{acur}][{i}:a]acrossfade=d={x:.3f}[a{i}]")
        else:
            fc.append(f"[{vcur}][{acur}][s{i}][{i}:a]concat=n=2:v=1:a=1[c{i}][a{i}]")
            fc.append(f"[c{i}]settb=AVTB[v{i}]")
        vcur, acur = f"v{i}", f"a{i}"
        length += items[i]["_dur"] - x
    cmd += ["-filter_complex", ";".join(fc), "-map", f"[{vcur}]", "-map", f"[{acur}]",
            "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", str(out)]
    run(cmd)


def straight_on(a, b):
    """Does clip b carry straight on from clip a: the same video, starting where a stops, with nothing done to the
    sound between them? (A long clip cut at its camera changes, or a clip that was split and left in place.)"""
    return (a["kind"] == "clip" and b["kind"] == "clip" and a["src"] == b["src"] and not a.get("_x") and not b.get("_x")
            and a.get("transition", "cut") == "cut" and b.get("transition", "cut") == "cut"
            and abs(b["in"] - a["out"]) < 0.5 / FPS and a.get("volume", 1) == b.get("volume", 1) and a.get("volume", 1) > 0
            and not a.get("fade_out") and not b.get("fade_in") and not has_motion(a.get("motion")) and not has_motion(b.get("motion")))


def unbroken_sound(items, total, plain):
    """Clips that carry straight on from each other keep their sound in one piece. Each piece of the video is made
    on its own, with a tiny fade at both ends of its sound, so a long clip cut into parts had a short drop in its
    sound at every cut (easy to hear when there's music in it). Here the sound for the whole run is read from the
    video in one go and put in place of the joined-up parts."""
    runs, i = [], 0
    while i < len(items):
        j = i
        while j + 1 < len(items) and straight_on(items[j], items[j + 1]):
            j += 1
        if j > i and has_sound(B.proxy(items[i]["src"])) and not (i and items[i - 1].get("_x")):
            runs.append((i, j))
        i = j + 1
    if not runs:
        return
    cmd, fc, mute, labels = ["ffmpeg", "-v", "error", "-y", "-i", str(plain)], [], [], []
    for k, (i, j) in enumerate(runs, 1):
        a, z, pv = items[i], items[j], items[i - 1] if i else None
        t0 = a["_start"]
        t1 = items[j + 1]["_start"] if j + 1 < len(items) else total
        ln = min(t1 - t0, z["out"] - a["in"] + 1 / FPS)
        fi = max(0.06, a.get("fade_in", 0), pv["trans_len"] / 2 if pv and pv.get("transition") == "black" else 0)  # the same
        fo = max(0.1, z.get("fade_out", 0), z["trans_len"] / 2 if z.get("transition") == "black" else 0)  # fades segment() gives
        vol = a.get("volume", 1.0)
        cmd += ["-ss", f"{a['in']:.3f}", "-t", f"{ln:.3f}", "-i", str(B.proxy(a["src"]))]
        fc.append(f"[{k}:a]aresample=48000,aformat=channel_layouts=stereo,volume={vol}{',alimiter=limit=0.95' if vol > 1 else ''},"
                  f"afade=in:d={fi:.3f},afade=out:st={max(0, ln - fo):.3f}:d={fo:.3f},adelay={round(t0 * 1000)}:all=1[r{k}]")
        mute.append(f"between(t,{t0:.3f},{t0 + ln:.3f})")
        labels.append(f"[r{k}]")
    fc.append(f"[0:a]volume=0:enable='{'+'.join(mute)}'[rest]")
    fc.append("[rest]" + "".join(labels) + f"amix=inputs={len(labels) + 1}:normalize=0:duration=first[a]")
    out = plain.with_name("unbroken.mp4")
    run(cmd + ["-filter_complex", ";".join(fc), "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", str(out)])
    out.replace(plain)


MUSICLIB = S.MUSIC  # your music folder (settings.json)
XF = 1.5  # seconds of crossfade between songs


def song_file(name):
    """A song name is either one of the built-in Apple Loops beds or a file path inside your music folder."""
    if name in B.SONGS:
        out = B.WORK / "music" / ("".join(c for c in name if c.isalnum()) + "_600.wav")
        if not out.exists():
            B.music(600, out, name)
        return out
    p = B.paths.find_song(B.PROJ, name)
    if not p:
        raise SystemExit(f"music file not found: {name}")
    return p


def music_bed(items, total, first, out):
    """Songs back to back: the first one from the start, and a new one wherever a piece says "song".
    Each song plays from its beginning, loops if its section is longer, and crossfades into the next."""
    spans = [[0.0, first, False]]
    for it in items:
        if it.get("song") and it["_start"] > 0.5:
            spans.append([it["_start"], it["song"], bool(it.get("song_end"))])
    cmd, fc, labels = ["ffmpeg", "-v", "error", "-y"], [], []
    for k, (a, name, end_on_it) in enumerate(spans):
        b = spans[k + 1][0] if k + 1 < len(spans) else total
        length = b - a + (XF if k + 1 < len(spans) else 0)
        if end_on_it and k + 1 == len(spans):
            # "End on this song's ending" (2026-12-03): start partway in so the song's own ending lands on the video's last frame
            sd = float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(song_file(name))]).strip())
            cmd += ["-ss", f"{max(0.0, sd - length):.3f}", "-t", f"{length + 0.05:.3f}", "-i", str(song_file(name))]
        else:
            cmd += ["-stream_loop", "-1", "-t", f"{length + 0.05:.3f}", "-i", str(song_file(name))]
        fc.append(f"[{k}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{length:.3f},"
                  f"loudnorm=I=-20:TP=-2,aresample=48000,afade=in:d={0.8 if k else 1.5}[s{k}]")
        labels.append(f"s{k}")
    cur = labels[0]
    for k in range(1, len(labels)):
        fc.append(f"[{cur}][{labels[k]}]acrossfade=d={XF}:c1=tri:c2=tri[x{k}]")
        cur = f"x{k}"
    fade = 0.3 if spans[-1][2] else 4  # a song that ends by itself only needs a tiny fade
    fc.append(f"[{cur}]apad,atrim=0:{total:.3f},afade=out:st={max(0, total - fade):.3f}:d={fade}[m]")
    run(cmd + ["-filter_complex", ";".join(fc), "-map", "[m]", "-ar", "48000", "-t", f"{total:.3f}", str(out)])
    return out


def song_gain(name):
    """How much to turn a song up or down so every song plays at about the same loudness (-20 LUFS, like before).
    Measured once per song and remembered in work/music/gains.json."""
    f = B.WORK / "music" / "gains.json"
    g = json.loads(f.read_text()) if f.exists() else {}
    if name not in g:
        err = __import__("subprocess").run(["ffmpeg", "-v", "info", "-nostats", "-i", str(song_file(name)), "-af", "ebur128", "-f", "null", "-"],
                                           capture_output=True, text=True).stderr
        loud = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", err)[-1])
        g[name] = round(-20 - loud, 2)
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps(g, indent=1))
    return g[name]


def music_from_pieces(clips, total, out):
    """Music pieces placed freely on two rows (2026-12-03, like Final Cut): each one is a part of a song
    (starts "in" seconds into it), at its own spot and volume, with its own fade in and fade out. They can overlap."""
    cmd, fc, labels = ["ffmpeg", "-v", "error", "-y"], [], []
    for k, c in enumerate(clips):
        ln = max(0.05, float(c["len"]))
        # each song input stops on its own (a looped input with no end once hung for 8 hours, 2026-12-04)
        cmd += ["-stream_loop", "-1", "-t", f"{float(c.get('in', 0)) + ln + 1:.3f}", "-i", str(song_file(c["song"]))]
        gain = 10 ** ((song_gain(c["song"])) / 20) * float(c.get("vol", 1))
        f = [f"aresample=48000,aformat=channel_layouts=stereo,atrim=start={float(c.get('in', 0)):.3f}:duration={ln:.3f},asetpts=PTS-STARTPTS",
             f"volume={gain:.4f}"]
        if c.get("fin"): f.append(f"afade=in:d={min(float(c['fin']), ln):.3f}")
        if c.get("fout"): f.append(f"afade=out:st={max(0, ln - float(c['fout'])):.3f}:d={min(float(c['fout']), ln):.3f}")
        ms = int(round(max(0.0, float(c["start"])) * 1000))
        f.append(f"adelay={ms}|{ms}")
        fc.append(f"[{k}:a]" + ",".join(f) + f"[c{k}]")
        labels.append(f"[c{k}]")
    if not clips:
        run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-t", f"{total:.3f}", "-i", "anullsrc=r=48000:cl=stereo", str(out)])
        return out
    fc.append("".join(labels) + f"amix=inputs={len(labels)}:normalize=0:duration=longest,apad,atrim=0:{total:.3f},"
              f"afade=out:st={max(0, total - 0.3):.3f}:d=0.3[m]")
    run(cmd + ["-filter_complex", ";".join(fc), "-map", "[m]", "-ar", "48000", "-t", f"{total:.3f}", str(out)])
    return out


SOUNDS = B.ROOT / "editor" / "sounds"  # the free sound effects that come with the app


def sounds_track(sounds, total, out):
    """The sound effects on the Sounds rows (2.0), each at its spot and volume, mixed into one track.
    sounds: [{"sound": file name in editor/sounds, "start": seconds in the finished video, "in", "len", "vol"}]."""
    cmd, fc, labels = ["ffmpeg", "-v", "error", "-y"], [], []
    for s in sounds:
        f = SOUNDS / pathlib.Path(s["sound"]).name
        if not f.exists():
            print("Skipped a sound that isn't there:", s["sound"], flush=True)
            continue
        k = len(labels)
        ln = max(0.05, float(s.get("len", 1)))
        cmd += ["-i", str(f)]
        ms = int(round(max(0.0, float(s["start"])) * 1000))
        fc.append(f"[{k}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=start={float(s.get('in', 0)):.3f}:duration={ln:.3f},"
                  f"asetpts=PTS-STARTPTS,volume={float(s.get('vol', 1)):.3f},afade=out:st={max(0, ln - 0.03):.3f}:d=0.03,adelay={ms}|{ms}[s{k}]")
        labels.append(f"[s{k}]")
    if not labels:
        return None
    fc.append("".join(labels) + f"amix=inputs={len(labels)}:normalize=0:duration=longest,apad,atrim=0:{total:.3f}[x]")
    run(cmd + ["-filter_complex", ";".join(fc), "-map", "[x]", "-ar", "48000", "-t", f"{total:.3f}", str(out)])
    return out


def main(name):
    global W, H
    proj = json.loads((B.PROJ.videos / f"{name}.json").read_text())
    W, H = SIZES.get(proj.get("shape") or "wide", SIZES["wide"])
    B.W, B.H = W, H  # the words (build.overlay_png) are drawn at this size too
    items = proj["items"]
    total = layout(items)
    # 2.0: words and pictures on top are pieces that ride on a main-row item; put them back on their items
    import pieces as PC
    PC.to_v2(proj, {it["id"]: it["_start"] for it in items})
    import places
    places.fill(proj, B.PROJ)  # a map Claude wrote with only place names gets its spots
    starts0 = {it["id"]: it["_start"] for it in items}
    sounds = []
    for sp in proj.get("pieces") or []:  # sound effects: where each one starts on the editor's timeline
        if sp.get("what") == "sound" and sp.get("sound"):
            t, _ = PC.place(sp, items, starts0)
            sounds.append({**sp, "start": t})
    PC.lower(proj, {it["id"]: it["_start"] for it in items})
    for c in (proj.get("music") or {}).get("clips") or []:  # music pieces ride along with the clip they start on
        at = next((it for it in items if it["id"] == c.get("at")), None)
        if at:
            c["start"] = max(0.0, at["_start"] + float(c.get("off", 0)))
    segs = []
    for i in range(len(items)):
        segs.append(segment(items, i))
        print(f"{i + 1:3d}/{len(items)}  {items[i]['src']}", flush=True)
    wd = B.WORK / name
    wd.mkdir(parents=True, exist_ok=True)
    plain = wd / "no_music.mp4"
    join(items, segs, plain)
    planned = [(it["_start"], it["_dur"]) for it in items]  # where the editor shows each piece
    if not any(it["_x"] > 0 for it in items):
        # Each piece comes out a few thousandths of a second off its planned length (whole frames), which added up
        # to about 0.2 s by the end of Video 1. Use where each piece really starts, so the music lines up with the picture.
        t = 0.0
        for it, s in zip(items, segs):
            it["_start"] = t
            t += float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(s)]).strip())
        total = t
    unbroken_sound(items, total, plain)
    # The finished video goes in the project's Finished folder, named after its title.
    title = "".join(c for c in (proj.get("title") or name) if c not in '/:\\').strip() or name
    B.OUT.mkdir(exist_ok=True)
    final = B.OUT / f"{title}.mp4"
    for old in {B.PROJ.finished_file(name), final}:
        if old and old.exists():  # keep the last one in the Trash, in case it was wanted
            stamp = datetime.date.today().isoformat()
            shutil.move(str(old), str(pathlib.Path.home() / ".Trash" / f"{old.stem} (old, replaced {stamp} {datetime.datetime.now():%H%M%S}).mp4"))
    mus = proj.get("music") or {}
    first = mus.get("track") or mus.get("song")
    pieces = mus.get("clips")

    def real(t):  # a time on the editor's timeline -> the same moment in the finished video
        for (ps, pd), it in zip(reversed(planned), reversed(items)):
            if t >= ps - 1e-6:
                return it["_start"] + (t - ps)
        return t
    sfx = sounds_track([{**x, "start": real(x["start"])} for x in sounds], total, wd / "sounds.wav") if sounds else None
    if pieces is not None or first:
        if pieces is not None:
            moved = [{**c, "start": real(c["start"]), "len": real(c["start"] + c["len"]) - real(c["start"])} for c in pieces]
            song = music_from_pieces(moved, total, wd / "music.wav")
            for it in items:  # each piece has its own volume now
                it.pop("song", None)
            mus = {**mus, "track_vol": 1.0}
        else:
            song = music_bed(items, total, first, wd / "music.wav")
        # Music level for each piece, the same rule the editor shows: all music x this song x "Music here"
        # x "Music under talking" for clips with sound. Changes glide over half a second.
        songs = [(0.0, mus.get("track_vol", 1.0))] + [(it["_start"], it.get("song_vol", 1.0)) for it in items if it.get("song") and it["_start"] > 0.5]
        under = mus.get("under", 0.3) if mus.get("duck", True) else 1.0
        lv = []
        for it in items:
            sv = [v for t0, v in songs if t0 <= it["_start"] + 1e-6][-1]
            talk = it["kind"] == "clip" and it.get("volume", 1) > 0
            lv.append(mus.get("volume", 0.85) * sv * it.get("music", 1.0) * (under if talk else 1.0))
        expr = f"{lv[0]:.4f}"
        for i in range(1, len(items)):
            if abs(lv[i] - lv[i - 1]) > 1e-4:
                expr += f"+({lv[i] - lv[i - 1]:.4f})*clip((t-{items[i]['_start']:.3f})/0.5+0.5,0,1)"
        fc = f"[1:a]volume='{expr}':eval=frame[m];[0:a][m]{'[2:a]' if sfx else ''}amix=inputs={3 if sfx else 2}:normalize=0,alimiter=limit=0.95[a]"
        run(["ffmpeg", "-v", "error", "-y", "-i", str(plain), "-i", str(song), *(["-i", str(sfx)] if sfx else []), "-filter_complex", fc,
             "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(final)])
    elif sfx:  # no music, but sound effects
        run(["ffmpeg", "-v", "error", "-y", "-i", str(plain), "-i", str(sfx), "-filter_complex", "[0:a][1:a]amix=inputs=2:normalize=0,alimiter=limit=0.95[a]",
             "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(final)])
    else:
        run(["ffmpeg", "-v", "error", "-y", "-i", str(plain), "-c", "copy", "-movflags", "+faststart", str(final)])
    B.PROJ.remember_finished(name, final.name)
    try:  # clear render pieces nothing needs anymore, so the project doesn't keep growing
        import space
        freed = space.trim(B.PROJ, name, segs)
        if freed > 50e6:
            print(f"Cleared {freed / 1e9:.1f} GB of old render pieces", flush=True)
    except Exception as e:  # noqa: BLE001  (a cleanup problem never stops a finished video)
        print("Cleanup skipped:", e, flush=True)
    # Every finished video also lands in Downloads, named after its title (replacing the last copy there).
    # Turn this off with "copy_to_downloads": false in settings.json.
    if not S.S.get("copy_to_downloads", True) or os.environ.get("AVE_NO_DOWNLOAD"):
        print("DONE", final, f"{total / 60:.1f} min")
        return
    dl = pathlib.Path.home() / "Downloads" / f"{title}.mp4"
    dl.parent.mkdir(exist_ok=True)
    if dl.exists():
        stamp = datetime.date.today().isoformat()
        shutil.move(str(dl), str(pathlib.Path.home() / ".Trash" / f"{dl.stem} (old, replaced {stamp} {datetime.datetime.now():%H%M%S}).mp4"))
    shutil.copy2(final, dl)
    print("DONE", final, f"{total / 60:.1f} min", "| copy in Downloads:", dl.name)


if __name__ == "__main__":
    main(sys.argv[1])
