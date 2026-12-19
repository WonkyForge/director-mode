"""Checks for the storyboard step (edits/storyboard.py and the editor's /storyboard page):
run  python3 tests/storyboard_test.py
It uses its own pretend projects folder and its own test editor (AVE_PORT), so real projects are never touched."""
import json, os, pathlib, subprocess, sys, tempfile, time, urllib.request, urllib.error
APP = pathlib.Path(__file__).resolve().parent.parent
PORT = "4873"

with tempfile.TemporaryDirectory() as home:
    os.environ["AVE_PROJECTS_FOLDER"] = home
    os.environ["AVE_PORT"] = PORT
    sys.path.insert(0, str(APP / "edits"))
    import paths, storyboard as SB, tools
    proj = paths.Project(pathlib.Path(home) / "Lake Week").make()
    other = paths.Project(pathlib.Path(home) / "Other One").make()
    subprocess.run([tools.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=30:duration=3", "-pix_fmt", "yuv420p",
                    str(proj.media / "clip.mp4")], check=True)

    raw = {"title": "Lake Week", "shape": "tall", "why": "Three best moments", "target": "about 12 seconds", "status": "ok",
           "music": {"song": "Free Starter Songs/Calm/Sincere Love.m4a", "license": "CC0 (public domain)", "credit": "", "checked": "2026-12-19"},
           "shots": [{"see": "The dock at sunrise", "src": "clip.mp4", "in": 0.5, "out": 2.5},
                     {"see": "Title: LAKE WEEK", "secs": "4"},
                     {},
                     {"see": "Everyone jumps in", "hear": "Three, two, one!", "src": "clip.mp4", "in": 1, "secs": 3.5, "focus": {"x": 0.6}}]}
    SB.folder(proj).mkdir(parents=True)
    (SB.folder(proj) / "video1.json").write_text(json.dumps(raw))

    # tidy shape: numbered shots, a length for each, the empty row dropped
    d = SB.load(proj, "video1")
    assert [s["n"] for s in d["shots"]] == [1, 2, 3] and [s["secs"] for s in d["shots"]] == [2.0, 4.0, 3.5], d["shots"]
    assert SB.total(d) == 9.5 and d["shape"] == "tall" and d["shots"][2]["focus"] == {"x": 0.6, "y": 0.5}
    # Claude can't OK its own storyboard by writing "ok" into a brand new file and running check
    d = SB.save(proj, "video1", raw, by="claude")
    assert d["status"] == "draft" and "ok_at" not in d and len(d["first"]) == 3
    assert SB.changes(d) == []
    assert SB.load(proj, "nope") is None and SB.load(proj, "../x") is None
    try:
        SB.save(proj, "../x", raw); raise SystemExit("a bad name was saved")
    except ValueError:
        pass
    assert SB.credits(d) == ""
    pic = SB.frame(proj, "clip.mp4", 1.0)
    assert pic and pic.stat().st_size > 500 and SB.frame(proj, "clip.mp4", 1.0) == pic
    assert SB.frame(proj, "../../etc/hosts", 0) is None and SB.frame(proj, "missing.mov", 0) is None
    print("file ok: 3 shots,", SB.clock(SB.total(d)))

    # the page and its helper, on a test editor
    paths.set_current(other)  # a different project is "open": a storyboard link must not switch it
    srv = subprocess.Popen([sys.executable, str(APP / "editor" / "server.py")], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    base = f"http://localhost:{PORT}"
    try:
        for _ in range(60):
            try:
                urllib.request.urlopen(base + "/api/version", timeout=1); break
            except (urllib.error.URLError, OSError):
                time.sleep(0.25)
        else:
            raise SystemExit("the test editor didn't start: " + srv.stderr.read().decode()[-800:] if srv.poll() is not None else "the test editor didn't start")
        get = lambda u: urllib.request.urlopen(base + u, timeout=20).read()  # noqa: E731
        assert b"Storyboard" in get("/storyboard?folder=Lake%20Week")
        api = json.loads(get("/api/storyboard?folder=Lake%20Week"))
        assert api["project"] == "Lake Week" and len(api["boards"]) == 1 and api["boards"][0]["status"] == "draft"
        assert json.loads(get("/api/storyboard"))["project"] == "Other One"  # no folder: the open project (none here)
        assert get("/api/storyboard-frame?folder=Lake%20Week&src=clip.mp4&t=1.00")[:2] == b"\xff\xd8"  # a JPG
        for bad in ("/api/storyboard?folder=Nope", "/api/storyboard-frame?folder=Lake%20Week&src=..%2F..%2Fx&t=0"):
            try:
                get(bad); raise SystemExit("should have been refused: " + bad)
            except urllib.error.HTTPError as e:
                assert e.code == 404
        # the person makes shot 1 longer, removes the title, and OKs it
        b = api["boards"][0]
        b["shots"][0]["secs"] = 3
        del b["shots"][1]
        b["status"], b["note"] = "ok", "Start on the dock"
        post = lambda name, body: json.loads(urllib.request.urlopen(urllib.request.Request(  # noqa: E731
            base + f"/api/storyboard?folder=Lake%20Week&name={name}", data=json.dumps(body).encode(), method="POST"), timeout=20).read())
        r = post("video1", b)
        assert r["ok"] and r["board"]["status"] == "ok" and r["board"]["ok_at"] and r["board"]["changed_by"] == "you"
        assert any("3 s" in c for c in r["board"]["changes"]) and any("2 shots" in c for c in r["board"]["changes"]), r["board"]["changes"]
        try:
            post("video9", b); raise SystemExit("saved a storyboard that doesn't exist")
        except urllib.error.HTTPError as e:
            assert e.code == 404
        saved = SB.load(proj, "video1")
        assert saved["status"] == "ok" and saved["note"] == "Start on the dock" and len(saved["shots"]) == 2 and len(saved["first"]) == 3
        assert paths.LAST.read_text().strip().endswith("Other One")  # the open project didn't switch
        assert b"Director" in get("/")  # the editor itself still opens
        print("page ok: read, changed and OK'd through the test editor")
    finally:
        srv.terminate()
        srv.wait(timeout=10)

    # the command line Claude uses
    env = {**os.environ, "AVE_PROJECT": str(proj.root)}
    run = lambda *a: subprocess.run([sys.executable, str(APP / "edits" / "storyboard.py"), *a], capture_output=True, text=True, env=env).stdout  # noqa: E731
    out = run("status", "video1")
    assert "video1 is ok" in out and "Start on the dock" in out, out
    out = run("check", "video1")
    assert "2 shots" in out and "/storyboard?folder=Lake%20Week&p=video1" in out, out
    assert SB.load(proj, "video1")["status"] == "ok"  # checking again doesn't undo the person's OK or their changes
    assert "No credit" in run("credits", "video1")
    print("commands ok")
print("all good")
