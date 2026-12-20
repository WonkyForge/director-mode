"""Check that clips which carry straight on from each other keep their sound unbroken in the finished video
(edits/render.py, unbroken_sound):  python3 tests/sound_test.py
It makes its own pretend project with a steady tone, so real projects are never touched. About 15 seconds."""
import array, json, os, pathlib, subprocess, sys, tempfile
APP = pathlib.Path(__file__).resolve().parent.parent

with tempfile.TemporaryDirectory() as home:
    os.environ["AVE_PROJECTS_FOLDER"] = home
    sys.path.insert(0, str(APP / "edits"))
    import paths, tools
    proj = paths.Project(pathlib.Path(home) / "Tone").make()
    ff = tools.ffmpeg()
    subprocess.run([ff, "-v", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=30:duration=8", "-f", "lavfi", "-i", "sine=frequency=440:duration=8",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(proj.media / "tone.mp4")], check=True)
    clip = lambda i, a, b: {"id": f"i{i}", "kind": "clip", "src": "tone.mp4", "in": a, "out": b, "volume": 1, "music": 1,
                            "fade_in": 0, "fade_out": 0, "transition": "cut", "trans_len": 0.5}
    # one clip cut in three where it stands (i1, i2, i3), then a jump back to another spot (i4)
    video = {"name": "video1", "title": "Tone", "version": 1, "music": {"volume": 0.85, "duck": True, "under": 0.3, "clips": []},
             "format": 2, "rows": [], "items": [clip(1, 0.5, 2.5), clip(2, 2.5, 4.5), clip(3, 4.5, 6.5), clip(4, 1.0, 2.0)], "pieces": []}
    (proj.videos / "video1.json").write_text(json.dumps(video))
    env = {**os.environ, "AVE_PROJECT": str(proj.root), "AVE_NO_DOWNLOAD": "1"}
    r = subprocess.run([tools.render_python(), str(APP / "edits" / "render.py"), "video1"], cwd=APP, env=env, capture_output=True, text=True)
    assert r.returncode == 0 and "DONE" in r.stdout, r.stdout[-1500:] + r.stderr[-1500:]
    out = proj.out / "Tone.mp4"
    raw = subprocess.run([ff, "-v", "error", "-i", str(out), "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], capture_output=True, check=True).stdout
    x = array.array("h", raw)

    def quietest(t, half=0.15, win=0.01):  # the quietest hundredth of a second near time t, next to the tone's usual level
        lv = []
        for k in range(int((t - half) / win), int((t + half) / win)):
            s = x[int(k * win * 8000):int((k + 1) * win * 8000)]
            lv.append((sum(v * v for v in s) / max(1, len(s))) ** 0.5)
        return min(lv)
    usual = quietest(1.0)
    assert usual > 500, "the tone isn't in the finished video"
    assert abs(len(x) / 8000 - 7.0) < 0.15, len(x) / 8000
    for t in (2.0, 4.0):  # the two places the clip was only cut: the sound must run on without a drop
        assert quietest(t) > 0.8 * usual, f"the sound drops at {t} s: {quietest(t):.0f} against {usual:.0f}"
    assert quietest(6.0) < 0.5 * usual, "a real jump to another spot should still get its tiny fade"
    print(f"unbroken ok: steady tone through both cuts ({quietest(2.0) / usual:.2f}, {quietest(4.0) / usual:.2f} of its usual level), tiny fade kept at the real jump ({quietest(6.0) / usual:.2f})")
print("all good")
