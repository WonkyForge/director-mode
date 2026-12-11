"""Match test (Director Mode 2.0, Stage 0): does the finished video look like the preview?

  "$(python3 edits/tools.py python)" tests/match.py "<project folder>" video1 [--at 3.2 7.5] [--browser webkit|chromium] [--skip-render]

What it does:
1. Makes the finished video (edits/render.py; pieces made before are reused, so a second run is quick).
2. Opens a private copy of the editor on its own port (AVE_PORT), using the project's own projects folder,
   so the real editor and real projects are never touched.
3. For each moment, moves the red line there in a hidden browser and takes a picture of the preview.
   WebKit (Safari's engine, the one the Mac app uses) is the default.
4. Takes the same frame from the finished video, and lays the two side by side with a difference picture.

Moments: with --at, those seconds. Without, it picks them itself: the middle of every piece, every piece of
words when it's fully on screen, every photo or video on top, and the middle of every blend between pieces.

Pictures and a report go in <project>/.helper/match/<video>/ (index.html shows them all). The score is how
different the two pictures are, 0 = the same. Under 4 is a match (small differences from scaling and video
compression); 4 to 8 is worth a look; over 8 means something is wrong. Claude still looks at every picture.
"""
import argparse, base64, json, os, pathlib, re, shutil, socket, subprocess, sys, time, urllib.parse, urllib.request

APP = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP / "edits"))
import tools  # noqa: E402  (finds ffmpeg and friends)

GOOD, LOOK = 4.0, 8.0


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def render(proj, name):
    env = {**os.environ, "AVE_PROJECT": str(proj), "AVE_NO_DOWNLOAD": "1"}
    r = subprocess.run([sys.executable, str(APP / "edits" / "render.py"), name], cwd=APP, env=env, capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit("Making the video failed:\n" + (r.stderr or r.stdout)[-1500:])


def finished_path(proj, name):
    data = json.loads((proj / "Videos" / f"{name}.json").read_text())
    title = "".join(c for c in (data.get("title") or name) if c not in '/:\\').strip() or name
    return proj / "Finished" / f"{title}.mp4"


def fps_of(video):
    out = subprocess.run([tools.find("ffprobe") or "ffprobe", "-v", "error",
                          "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", str(video)],
                         capture_output=True, text=True).stdout.strip()
    a, b = (out or "30/1").split("/")
    return float(a) / float(b)


def start_editor(proj, port):
    env = {**os.environ, "AVE_PORT": str(port), "AVE_PROJECTS_FOLDER": str(proj.parent)}
    log = open(proj / ".helper" / "match-editor.log", "w")
    srv = subprocess.Popen([sys.executable, str(APP / "editor" / "server.py")], cwd=APP, env=env, stdout=log, stderr=log)
    base = f"http://localhost:{port}"
    for _ in range(100):
        try:
            urllib.request.urlopen(base + "/api/ready", timeout=1)
            break
        except Exception:
            time.sleep(0.2)
    else:
        srv.kill()
        raise SystemExit("The test editor didn't start (see .helper/match-editor.log)")
    q = urllib.parse.urlencode({"folder": proj.name})
    urllib.request.urlopen(urllib.request.Request(f"{base}/api/open-project?{q}", method="POST"), timeout=10)
    return srv, base


# Runs in the editor page: move the red line, then wait until every picture on screen has caught up.
SETTLE = """async t => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  seek(t, true);
  for (let i = 0; i < 120; i++) {
    await sleep(60); renderFrame();
    const vids = [...document.querySelectorAll('#stage video')].filter(v => v.isConnected && v.getClientRects().length);
    const imgs = [...document.querySelectorAll('#stage img')];
    if (vids.every(v => v.readyState >= 2 && !v.seeking) && imgs.every(im => im.complete)) break;
  }
  await document.fonts.ready; renderFrame(); await frame(); await sleep(150); renderFrame(); await frame();
  return true;
}"""

# Runs in a blank page: compare two pictures and draw the side-by-side sheet.
COMPARE = """async ([a, b, label, t]) => {
  const load = src => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.src = src; });
  const [A, B] = await Promise.all([load(a), load(b)]);
  const w = A.naturalWidth, h = A.naturalHeight;
  // score on small, slightly blurred copies, so scaling and compression don't count
  const sw = 240, sh = Math.round(240 * h / w);
  const px = im => { const c = new OffscreenCanvas(sw, sh), x = c.getContext('2d'); x.filter = 'blur(1.5px)'; x.drawImage(im, 0, 0, sw, sh); return x.getImageData(0, 0, sw, sh).data; };
  const pa = px(A), pb = px(B);
  let sum = 0, worst = 0;
  const cells = 8, cw = sw / cells, ch = sh / cells, grid = new Float64Array(cells * cells), gn = new Float64Array(cells * cells);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const i = (y * sw + x) * 4, d = (Math.abs(pa[i] - pb[i]) + Math.abs(pa[i+1] - pb[i+1]) + Math.abs(pa[i+2] - pb[i+2])) / 3;
    sum += d; const g = Math.min(cells - 1, Math.floor(y / ch)) * cells + Math.min(cells - 1, Math.floor(x / cw)); grid[g] += d; gn[g]++;
  }
  for (let g = 0; g < grid.length; g++) worst = Math.max(worst, grid[g] / gn[g]);
  const score = sum / (sw * sh) / 2.55, worstPart = worst / 2.55;
  // the sheet: preview | finished video | difference (bright = different)
  const pw = 640, ph = Math.round(640 * h / w), c = document.createElement('canvas');
  c.width = pw * 3 + 40; c.height = ph + 96; const x = c.getContext('2d');
  x.fillStyle = '#1b1b1f'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(A, 10, 76, pw, ph); x.drawImage(B, pw + 20, 76, pw, ph);
  x.drawImage(A, pw * 2 + 30, 76, pw, ph); x.globalCompositeOperation = 'difference'; x.drawImage(B, pw * 2 + 30, 76, pw, ph);
  x.globalCompositeOperation = 'source-over';
  const d = x.getImageData(pw * 2 + 30, 76, pw, ph); for (let i = 0; i < d.data.length; i += 4) { for (let k = 0; k < 3; k++) d.data[i + k] = Math.min(255, d.data[i + k] * 4); } x.putImageData(d, pw * 2 + 30, 76);
  x.fillStyle = '#fff'; x.font = '600 18px -apple-system, Helvetica, sans-serif';
  x.fillText('Preview', 10, 62); x.fillText('Finished video', pw + 20, 62); x.fillText('Difference (brighter = more different)', pw * 2 + 30, 62);
  x.fillStyle = score < 4 ? '#7CDB8A' : score < 8 ? '#FFD23F' : '#FF6B6B';
  x.fillText(`${label}  ·  ${t.toFixed(2)} s  ·  score ${score.toFixed(1)}`, 10, 28);
  return {score, worstPart, sheet: c.toDataURL('image/png')};
}"""


def moments(page):
    """Good moments to check, picked from the editor's own timing of the video."""
    return page.evaluate("""() => {
      const out = [], add = (t, label) => out.push([Math.max(0, Math.min(total - 0.05, t)), label]);
      P.items.forEach((it, i) => {
        const n = `piece ${i + 1} (${it.src})`;
        add(it._start + it._dur / 2, n + ', middle');
        if (it._x > 0) add(it._start + it._dur - it._x / 2, n + `, ${it.transition} into the next piece`);
        else if (i && P.items[i - 1].transition && P.items[i - 1].transition !== 'cut' && !P.items[i - 1]._x)
          add(it._start + Math.min(0.15, it._dur / 4), n + `, just after the ${P.items[i - 1].transition}`);
      });
      (P.pieces || []).forEach(p => {  // 2.0: words and pictures on the Words and Over rows
        const n = `${p.row}${p.at ? ' on ' + p.at : ''}`, s = p.set || {};
        if (/^words/.test(p.row)) add(p._start + Math.min(p.len * 0.6, Math.max(0, p.len - 0.5)), n + `, words "${s.b || s.a || p.what}"`);
        else add(p._start + p.len / 2, n + `, ${p.src || p.what} on top`);
      });
      return out.sort((a, b) => a[0] - b[0]);
    }""")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("project")
    ap.add_argument("video")
    ap.add_argument("--at", nargs="*", type=float)
    ap.add_argument("--browser", default="webkit", choices=["webkit", "chromium"])
    ap.add_argument("--skip-render", action="store_true")
    a = ap.parse_args()
    proj = pathlib.Path(a.project).expanduser().resolve()
    if not (proj / "Videos" / f"{a.video}.json").exists():
        raise SystemExit(f"No video named {a.video} in {proj}")
    if not a.skip_render:
        print("Making the finished video...", flush=True)
        render(proj, a.video)
    final = finished_path(proj, a.video)
    if not final.exists():
        raise SystemExit(f"No finished video at {final}")
    fps = fps_of(final)
    out = proj / ".helper" / "match" / a.video
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)

    from playwright.sync_api import sync_playwright
    srv, base = start_editor(proj, free_port())
    results = []
    try:
        with sync_playwright() as pw:
            kind = getattr(pw, a.browser)
            br = kind.launch(args=["--mute-audio"]) if a.browser == "chromium" else kind.launch()
            pg = br.new_page(viewport={"width": 1700, "height": 1100})
            pg.add_init_script("try { localStorage.tourDone = '1'; } catch (e) {}")  # no welcome tour over the preview
            pg.goto(f"{base}/?p={a.video}")
            pg.wait_for_function("typeof P !== 'undefined' && P && P.items && typeof total === 'number'", timeout=30000)
            todo = [(t, f"at {t:.2f} s") for t in a.at] if a.at else moments(pg)
            cmp = br.new_page()
            for k, (t, label) in enumerate(todo, 1):
                n = int(t * fps)  # the frame shown at this moment
                tt = (n + 0.5) / fps
                pg.evaluate(SETTLE, tt)
                prev = pg.locator("#stage").screenshot()
                w = pg.evaluate("stage.clientWidth")
                # the frame itself, and the one before and after: half a frame of timing is not a real difference
                url = lambda b: "data:image/png;base64," + base64.b64encode(b).decode()
                best = None
                for m in (n, n - 1, n + 1):
                    if m < 0:
                        continue
                    fin = out / f"_fin{k}.png"
                    subprocess.run([tools.ffmpeg(), "-v", "error", "-y", "-ss", f"{max(0, (m - 0.25) / fps):.4f}", "-i", str(final),
                                    "-frames:v", "1", "-vf", f"scale={w}:-2", str(fin)], check=True)
                    r = cmp.evaluate(COMPARE, [url(prev), url(fin.read_bytes()), label, tt])
                    fin.unlink()
                    if best is None or r["score"] < best["score"]:
                        best = r
                    if r["score"] < GOOD:
                        break
                r = best
                name = f"{k:02d}-{re.sub(r'[^a-z0-9]+', '-', label.lower()).strip('-')[:50]}.png"
                (out / name).write_bytes(base64.b64decode(r["sheet"].split(",", 1)[1]))
                verdict = "match" if r["score"] < GOOD else "look" if r["score"] < LOOK else "WRONG"
                results.append({"t": round(tt, 3), "label": label, "score": round(r["score"], 2), "worst_part": round(r["worstPart"], 1), "verdict": verdict, "picture": name})
                print(f"{verdict:>5}  {r['score']:5.1f}  {tt:6.2f} s  {label}", flush=True)
            br.close()
    finally:
        srv.terminate()
    (out / "report.json").write_text(json.dumps({"video": a.video, "browser": a.browser, "finished": str(final), "moments": results}, indent=1))
    rows = "".join(f'<figure><img src="{r["picture"]}" loading="lazy"><figcaption>{r["verdict"]} · {r["score"]} · {r["label"]}</figcaption></figure>' for r in results)
    (out / "index.html").write_text(f"<!doctype html><meta charset=utf-8><title>Match test: {a.video}</title><style>body{{background:#111;color:#ddd;font:14px -apple-system,sans-serif;margin:20px}}img{{width:100%;max-width:1960px}}figure{{margin:0 0 24px}}</style><h1>Match test: {a.video} ({a.browser})</h1>{rows}")
    bad = [r for r in results if r["verdict"] != "match"]
    print(f"\n{len(results) - len(bad)} of {len(results)} match. Pictures: {out / 'index.html'}")
    sys.exit(1 if any(r["verdict"] == "WRONG" for r in results) else 0)


if __name__ == "__main__":
    main()
