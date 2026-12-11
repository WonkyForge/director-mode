"""Shared helpers for making videos (media paths, titles, built-in music beds).

Run:  python3 edits/build.py video1   (with Playwright: see edits/tools.py)
Steps: SDR proxies of each clip (Apple avconvert tone-maps the iPhone HDR),
upright photos (Quick Look), Bold title overlays (Playwright), one normalized
segment per edit, then join them. Work files go in work/ (ignored by git).
"""
import json, subprocess, sys, pathlib, importlib, shlex, hashlib
import sdr
from space import reuse  # marks a remembered piece as just used, so the space cleanup keeps it

ROOT = pathlib.Path(__file__).resolve().parent.parent  # the editor app
sys.path.insert(0, str(ROOT / "edits"))
import paths
PROJ = paths.current()  # the project being edited (see paths.py)
MEDIA, WORK, OUT = PROJ.media, PROJ.work, PROJ.out
FPS = 30
W, H = 1920, 1080


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print("FAILED:", " ".join(shlex.quote(c) for c in cmd))
        print(r.stderr[-3000:])
        if pathlib.Path(cmd[0]).name == "ffmpeg" and pathlib.Path(cmd[-1]).suffix:  # a half-made file must never be reused
            pathlib.Path(cmd[-1]).unlink(missing_ok=True)
        sys.exit(1)
    return r.stdout


def probe_wh(path):
    out = run(["ffprobe", "-v", "quiet", "-select_streams", "v:0", "-show_entries",
               "stream=width,height", "-of", "csv=p=0", str(path)])
    w, h = out.strip().split(",")[:2]
    return int(w), int(h)


# ---------- inputs ----------
def proxy(src):
    """Full clip converted to normal (SDR) H.264, upright."""
    p = WORK / "proxy" / (pathlib.Path(src).stem + ".mov")
    if not reuse(p):
        p.parent.mkdir(parents=True, exist_ok=True)
        cmd = ["avconvert", "-s", str(MEDIA / src), "-p", "Preset1920x1080", "-o", str(p), "--replace"]
        if subprocess.run(cmd, capture_output=True).returncode != 0:
            # a few long clips fail on Apple's extra data tracks; these flags skip them
            run(cmd + ["--disableSpatialConversion", "--disableMetadataFilter"])
        sdr.fix(p)  # a file Apple passed through still marked HDR
    return p


def photo_png(src):
    """Upright full-size PNG of a photo (Quick Look honors the HEIC rotation)."""
    d = WORK / "photos"
    d.mkdir(parents=True, exist_ok=True)
    p = d / (src + ".png")
    if not reuse(p):
        if "@" in src:  # a freeze frame: "clip.MOV@3.25" is that clip's picture 3.25 s in
            clip, at = src.rsplit("@", 1)
            run(["ffmpeg", "-v", "error", "-y", "-ss", at, "-i", str(proxy(clip)), "-frames:v", "1", str(p)])
        else:
            run(["qlmanage", "-t", "-s", "3200", "-o", str(d), str(MEDIA / src)])
    return p


def overlay_png(kind, a="", b="", c=""):
    from urllib.parse import urlencode
    d = WORK / "overlays"
    d.mkdir(parents=True, exist_ok=True)
    look = hashlib.md5((ROOT / "edits" / "overlay.html").read_bytes()).hexdigest()[:6]  # re-made when the look changes
    key = "".join(ch if ch.isalnum() else "_" for ch in f"{kind}_{a}_{b}_{c}")[:110] + "_" + look
    if (W, H) != (1920, 1080):
        key += f"_{W}x{H}"
    p = d / (key + ".png")
    if not reuse(p):
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw:
            br = pw.chromium.launch()
            pg = br.new_page(viewport={"width": W, "height": H})
            pg.goto((ROOT / "edits" / "overlay.html").as_uri() + "?" + urlencode({"type": kind, "a": a, "b": b, "c": c, "w": W, "h": H}))
            pg.wait_for_load_state("networkidle")
            pg.evaluate("document.fonts.ready")
            pg.wait_for_timeout(300)
            pg.screenshot(path=str(p), omit_background=True)
            br.close()
    return p


def motion(src, dur, move="in"):
    """Slow Ken Burns move on a still photo -> silent mp4, 1920x1080."""
    png = photo_png(src)
    tag = move if isinstance(move, str) else "push_%g_%g" % tuple(move[1:])
    p = WORK / "motion" / f"{src}_{dur}_{tag}.mp4"
    if reuse(p):
        return p
    p.parent.mkdir(parents=True, exist_ok=True)
    w, h = probe_wh(png)
    BW, BH = 3840, 2160
    if w / h >= 1.2:  # normal 4:3 or wider photos fill the screen
        canvas = f"scale={BW}:{BH}:force_original_aspect_ratio=increase,crop={BW}:{BH},setsar=1"
    else:  # tall photo: sharp photo centered on a soft blurred copy of itself
        canvas = (f"split[a][b];[a]scale={BW}:{BH}:force_original_aspect_ratio=increase,crop={BW}:{BH},"
                  f"boxblur=60:2,eq=brightness=-0.12[bg];[b]scale=-2:{BH}[fg];[bg][fg]overlay=(W-w)/2:0,setsar=1")
    n = int(round(dur * FPS))
    cx, cy = "iw/2-iw/zoom/2", "ih/2-ih/zoom/2"
    if move == "in":
        z, x, y = f"1+0.14*on/{n}", cx, cy
    elif move == "out":
        z, x, y = f"1.14-0.14*on/{n}", cx, cy
    elif move == "right":
        z, x, y = "1.12", f"(iw-iw/zoom)*on/{n}", cy
    elif move == "left":
        z, x, y = "1.12", f"(iw-iw/zoom)*(1-on/{n})", cy
    elif move == "up":
        z, x, y = "1.12", cx, f"(ih-ih/zoom)*(1-on/{n})"
    else:  # ("push", fx, fy): slow push in toward a person
        _, fx, fy = move
        z = f"1+0.28*on/{n}"
        x = f"max(0,min(iw-iw/zoom,{fx}*iw-iw/zoom/2))"
        y = f"max(0,min(ih-ih/zoom,{fy}*ih-ih/zoom/2))"
    vf = f"{canvas},zoompan=z='{z}':x='{x}':y='{y}':d={n}:s={W}x{H}:fps={FPS},format=yuv420p"
    run(["ffmpeg", "-v", "error", "-y", "-i", str(png), "-filter_complex", vf, "-frames:v", str(n),
         "-c:v", "libx264", "-crf", "16", "-preset", "medium", str(p)])
    return p


def joined(src, parts):
    """Several (in, out) pieces of one clip glued together, pauses removed."""
    tag = "_".join(f"{a:g}-{b:g}" for a, b in parts)
    p = WORK / "joins" / f"{pathlib.Path(src).stem}_{hashlib.md5(tag.encode()).hexdigest()[:8]}.mp4"
    if reuse(p):
        return p
    p.parent.mkdir(parents=True, exist_ok=True)
    fc, cat = [], ""
    for i, (a, b) in enumerate(parts):
        d = b - a
        fc.append(f"[0:v]trim={a}:{b},setpts=PTS-STARTPTS,fps={FPS}[v{i}];"
                  f"[0:a]atrim={a}:{b},asetpts=PTS-STARTPTS,afade=in:d=0.03,afade=out:st={d - 0.04:.3f}:d=0.04[a{i}]")
        cat += f"[v{i}][a{i}]"
    fc.append(f"{cat}concat=n={len(parts)}:v=1:a=1[v][a]")
    run(["ffmpeg", "-v", "error", "-y", "-i", str(proxy(src)), "-filter_complex", ";".join(fc), "-map", "[v]", "-map", "[a]",
         "-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", str(p)])
    return p


# ---------- music ----------
LOOPS = pathlib.Path("/Library/Audio/Apple Loops/Apple/07 Chillwave")
# Apple Loops are free to use in your own videos. Each song: loop files that fit together,
# block length (seconds), and a pattern of which loops play in each block (letters = stems).
SONGS = {
    "Road Trip Summer": {"block": 16.0, "stems": {
        "g": ("Road Trip Summer Guitar.caf", 1.0), "s": ("Road Trip Summer Synth.caf", 0.8),
        "b": ("Road Trip Summer Bass.caf", 0.9), "d": ("Doubledown Beat 01.caf", 0.55)},
        "pattern": ["g", "gs", "gsb", "gsbd", "gsbd", "gsbd", "gsb", "gsbd", "gsbd", "gs"]},
    "Contrails": {"block": 8.727279 * 2, "stems": {
        "g": ("Contrails Acoustic Guitar.caf", 1.0), "s": ("Contrails Synth.caf", 0.7),
        "b": ("Contrails Bass.caf", 0.9), "l": ("Contrails Lead Guitar.caf", 0.6), "d": ("Next Wave Beat 01.caf", 0.5)},
        "pattern": ["g", "gs", "gsb", "gsbd", "gsbdl", "gsbd", "gsb", "gsbdl", "gsbd", "gs"]},
    "Summers End (gentle)": {"block": 16.0, "stems": {
        "g": ("Summers End Acoustic Guitar.caf", 1.0), "b": ("Summers End Bass.caf", 0.8)},
        "pattern": ["g", "g", "gb", "gb", "gb", "g", "gb", "gb"]},
}
PATTERN = SONGS["Road Trip Summer"]["pattern"]


def music(total, out, song="Road Trip Summer"):
    """A music bed as long as the video: builds up, then loops with small changes."""
    S = SONGS[song]
    blk = S["block"]
    d = WORK / "music" / "".join(c for c in song if c.isalnum())
    d.mkdir(parents=True, exist_ok=True)
    pat = S["pattern"]
    for combo in sorted(set(pat)):
        bp = d / f"block_{combo}.wav"
        if not bp.exists():
            cmd, fc = ["ffmpeg", "-v", "error", "-y"], []
            for i, k in enumerate(combo):
                f, vol = S["stems"][k]
                cmd += ["-stream_loop", "-1", "-t", f"{blk}", "-i", str(LOOPS / f)]
                fc.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo,volume={vol}[s{i}]")
            fc.append("".join(f"[s{i}]" for i in range(len(combo))) + f"amix=inputs={len(combo)}:normalize=0,atrim=0:{blk}[m]")
            run(cmd + ["-filter_complex", ";".join(fc), "-map", "[m]", "-t", f"{blk}", str(bp)])
    n = int(total // blk) + 1
    seq = [pat[i] if i < 3 else pat[3 + (i - 3) % (len(pat) - 3)] for i in range(n)]
    lst = d / "list.txt"
    lst.write_text("".join(f"file '{d / f'block_{c}.wav'}'\n" for c in seq))
    run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst),
         "-af", f"atrim=0:{total:.3f},loudnorm=I=-20:TP=-2,afade=in:d=1.5,afade=out:st={max(0, total - 4):.3f}:d=4",
         "-ar", "48000", str(out)])
    return out


# ---------- one segment ----------
def compose(out, base, dur, start=0.0, audio=True, overlays=(), cutaways=(), fade_in=0, fade_out=0):
    """base: video file. overlays: (png, t0, t1). cutaways: (mp4, t0)."""
    cmd = ["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", str(base)]
    fc = []
    w, h = probe_wh(base)
    if h > w:  # tall video: center it on a blurred copy
        fc.append(f"[0:v]fps={FPS},split[a][b];[a]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},"
                  f"boxblur=40:2,eq=brightness=-0.12[bg];[b]scale=-2:{H}[fg];[bg][fg]overlay=(W-w)/2:0,setsar=1[v0]")
    else:
        fc.append(f"[0:v]fps={FPS},scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1[v0]")
    cur, k = "v0", 1
    for mp4, t0 in cutaways:
        cmd += ["-i", str(mp4)]
        fc.append(f"[{k}:v]setpts=PTS-STARTPTS+{t0}/TB[c{k}];[{cur}][c{k}]overlay=eof_action=pass:enable='gte(t,{t0})'[v{k}]")
        cur, k = f"v{k}", k + 1
    for png, t0, t1 in overlays:
        cmd += ["-loop", "1", "-t", f"{dur:.3f}", "-i", str(png)]
        fc.append(f"[{k}:v]format=rgba,fade=in:st={t0}:d=0.4:alpha=1,fade=out:st={max(t0, t1 - 0.4)}:d=0.4:alpha=1[o{k}];"
                  f"[{cur}][o{k}]overlay=0:0[v{k}]")
        cur, k = f"v{k}", k + 1
    vf_end = []
    if fade_in:
        vf_end.append(f"fade=in:st=0:d={fade_in}")
    if fade_out:
        vf_end.append(f"fade=out:st={dur - fade_out}:d={fade_out}")
    fc.append(f"[{cur}]{','.join(vf_end + ['format=yuv420p']) }[vout]")
    if audio:
        af = f"[0:a]aresample=48000,aformat=channel_layouts=stereo,afade=in:d=0.06,afade=out:st={max(0, dur - 0.1)}:d=0.1"
        if fade_out:
            af = af.rsplit(",", 1)[0] + f",afade=out:st={dur - fade_out}:d={fade_out}"
        fc.append(af + ",apad[aout]")
    else:
        cmd += ["-f", "lavfi", "-t", f"{dur:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]
        fc.append(f"[{k}:a]anull[aout]")
    cmd += ["-filter_complex", ";".join(fc), "-map", "[vout]", "-map", "[aout]", "-t", f"{dur:.3f}",
            "-r", str(FPS), "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", str(out)]
    run(cmd)


def build(name):
    edl = importlib.import_module(name).EDL
    segdir = WORK / name / "seg"
    segdir.mkdir(parents=True, exist_ok=True)
    files, log = [], []
    t = 0.0
    for i, e in enumerate(edl):
        out = segdir / f"{i:03d}.mp4"
        ovs = []
        if e.get("banner"):
            a, b = e["banner"]
            ovs.append((overlay_png("banner", a, b), 0.3, 4.3))
        if e.get("caption"):
            a, b, t0, d = e["caption"]
            ovs.append((overlay_png("caption", a, b or ""), t0, t0 + d))
        if e["kind"] == "clip":
            parts = e.get("parts") or [(e["in"], e["out"])]
            dur = sum(b - a for a, b in parts)
            base, start = (joined(e["src"], parts), 0.0) if len(parts) > 1 else (proxy(e["src"]), parts[0][0])
            cws = [(motion(p, cd, mv), ct) for (ct, cd, p, mv) in e.get("cutaways", [])]
            compose(out, base, dur, start=start, overlays=ovs, cutaways=cws,
                    fade_in=e.get("fade_in", 0), fade_out=e.get("fade_out", 0))
            log.append((t, dur, e["src"], parts, None, e.get("banner"), e.get("caption"), e.get("cutaways", [])))
        else:
            dur = e.get("dur", 3.4)
            if e["kind"] == "title":
                ovs.append((overlay_png("title", *e["text"]), 0.4, dur))
            if e["kind"] == "next":
                ovs.append((overlay_png("next", *e["text"]), 0.5, dur))
            compose(out, motion(e["src"], dur, e.get("move", "in")), dur, audio=False, overlays=ovs,
                    fade_in=e.get("fade_in", 0), fade_out=e.get("fade_out", 0))
            log.append((t, dur, e["src"], None, None, e.get("banner"), e.get("caption") or e.get("text"), []))
        files.append(out)
        t += dur
        print(f"{i:03d} {t:7.1f}s  {e['kind']:6s} {e['src']}", flush=True)
    lst = segdir / "list.txt"
    lst.write_text("".join(f"file '{f}'\n" for f in files))
    OUT.mkdir(exist_ok=True)
    final = OUT / f"{name}.mp4"
    plain = WORK / name / "no_music.mp4"
    run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(plain)])
    song = music(t, WORK / name / "music.wav")
    # music dips under talking (sidechain = the voices push the music down), comes up on photos
    fc = ("[0:a]asplit[v1][v2];[1:a]volume=0.85[m];"
          "[m][v1]sidechaincompress=threshold=0.015:ratio=12:attack=40:release=700:makeup=1[md];"
          "[v2][md]amix=inputs=2:normalize=0,alimiter=limit=0.95[a]")
    run(["ffmpeg", "-v", "error", "-y", "-i", str(plain), "-i", str(song), "-filter_complex", fc,
         "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(final)])
    (WORK / name / "timeline.json").write_text(json.dumps(log, indent=1, default=str))
    print("DONE", final, f"{t/60:.1f} min")


if __name__ == "__main__":
    sys.path.insert(0, str(ROOT / "edits"))
    build(sys.argv[1])
