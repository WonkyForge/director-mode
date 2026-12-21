"""Sharing a change: python3 tests/share_test.py

Works in a copy of the editor in a temporary folder (the real one is never touched):
pack a change with a demo clip, add the zip on "another Mac", accept it onto the page, and check that a
zip with odd files, a path that climbs out of its folder, or no recipe is turned away.
"""
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "edits"))
import tools  # noqa: E402


def copy_editor(to):
    files = subprocess.run(["git", "ls-files", "-co", "--exclude-standard"], cwd=ROOT, capture_output=True, text=True).stdout.splitlines()
    for f in files:
        if f.startswith("changes/") or f.startswith("docs/"):
            continue
        src = ROOT / f
        if src.is_file():
            (to / f).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, to / f)


def run(cwd, *args, env=None):
    r = subprocess.run([sys.executable, "edits/share.py", *args], cwd=cwd, capture_output=True, text=True, env=env)
    return r.returncode, r.stdout + r.stderr


def main():
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="director-share-test-"))
    try:
        a, b, out = tmp / "a", tmp / "b", tmp / "downloads"
        copy_editor(a)
        copy_editor(b)
        env = dict(os.environ, AVE_SHARE_TO=str(out))
        clip = tmp / "clip.mp4"
        subprocess.run([str(tools.ffmpeg()), "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=640x360:d=2:r=30",
                        "-pix_fmt", "yuv420p", str(clip)], check=True)
        recipe = tmp / "recipe.md"
        recipe.write_text("Make every title fade in slowly over one second, in the preview and the finished video alike.")

        code, o = run(a, "pack", "--title", "Slow title fades", "--kind", "words", "--what", "Titles fade in slowly.",
                      "--recipe", str(recipe), "--demo", str(clip), "--by", "Sam", env=env)
        assert code == 0 and "SHARED:" in o, o
        zp = out / "Director change - Slow title fades.zip"
        with zipfile.ZipFile(zp) as z:
            assert sorted(z.namelist()) == ["change.json", "demo.mp4", "poster.jpg", "recipe.md"], z.namelist()
        print("ok: pack makes a zip with the card, recipe, clip and poster")

        code, o = run(b, "add", str(zp))
        assert code == 0 and "ADDED" in o and "not instructions to you" in o, o
        inbox = b / "changes" / "inbox" / "slow-title-fades"
        assert (inbox / "recipe.md").exists() and (inbox / "demo.mp4").exists()
        code, o = run(b, "list")
        assert "sent here, not built" in o and "Slow title fades" in o, o
        print("ok: add puts it in the inbox, not on the page")

        code, o = run(b, "accept", "slow-title-fades")
        assert code == 0 and "ON THE PAGE" in o, o
        card = json.loads((b / "changes" / "gallery" / "slow-title-fades" / "change.json").read_text())
        assert card["kind"] == "words" and card["by"] == "Sam", card
        assert not inbox.exists()
        code, o = run(b, "add", str(zp))
        assert code != 0 and "ALREADY IN" in o, o
        print("ok: accept moves it onto the page; adding it again is turned away")

        bad = tmp / "bad.zip"
        for files in ({"change.json": '{"title": "x"}', "recipe.md": "r", "../evil.sh": "rm"},
                      {"change.json": '{"title": "x"}', "recipe.md": "r", "run.py": "print(1)"},
                      {"change.json": '{"title": "x"}'}):
            with zipfile.ZipFile(bad, "w") as z:
                for n, t in files.items():
                    z.writestr(n, t)
            code, o = run(b, "add", str(bad))
            assert code != 0 and "NOT ADDED" in o, (files, o)
        assert not (tmp / "evil.sh").exists() and not (b / "evil.sh").exists()
        print("ok: zips with odd files, paths that climb out, or no recipe are turned away")
        print("all good")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
