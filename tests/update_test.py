"""Updates keep the person's own changes: python3 tests/update_test.py

Makes a pretend "GitHub" copy, a pretend maker's copy and a pretend person's copy of this editor in a
temporary folder (the real one is never touched), then checks two things:
1. The person changed one file and the maker changed another: the update brings in the maker's change,
   keeps the person's change, leaves my-changes.md alone, and names their change when it's done.
2. Both changed the same line: the update stops with CLASH and changes nothing.
"""
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent


def sh(*args, cwd=None, env=None, ok=True):
    r = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True)
    if ok and r.returncode:
        raise SystemExit(f"failed: {' '.join(args)}\n{r.stdout}\n{r.stderr}")
    return r.returncode, (r.stdout + r.stderr)


def git(cwd, *args, ok=True):
    return sh("git", "-c", "user.name=Test", "-c", "user.email=test@localhost", *args, cwd=cwd, ok=ok)


def main():
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="director-update-test-"))
    try:
        # the editor as it is now (with any changes not saved yet), as the maker's copy
        maker = tmp / "maker"
        files = sh("git", "ls-files", "-co", "--exclude-standard", cwd=ROOT)[1].splitlines()
        for f in files:
            src = ROOT / f
            if src.is_file():
                dst = maker / f
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
        git(maker, "init", "-q", "-b", "main")
        git(maker, "add", "-A")
        git(maker, "commit", "-q", "-m", "version one")
        hub = tmp / "hub.git"
        sh("git", "clone", "-q", "--bare", str(maker), str(hub))
        git(maker, "remote", "add", "origin", str(hub))
        person = tmp / "person"
        sh("git", "clone", "-q", str(hub), str(person))

        # the person's Claude changes how a move eases, and lists it
        target = person / "edits" / "render.py"
        text = target.read_text()
        line = 'return f"({q}*{q}*{q}*({q}*(6*{q}-15)+10))" if m.get("ease") == "smooth" else q'
        assert line in text, "the line this test changes has moved; update the test"
        target.write_text(text.replace(line, line + "  # my own tweak"))
        sh(sys.executable, "edits/mychanges.py", "add", "My own ease tweak", "--asked", "make moves feel softer",
           "--changed", "edits/render.py", "--check", "a slide starts gently", cwd=person)
        mine_before = (person / "my-changes.md").read_text()

        # the maker ships an update somewhere else
        readme = maker / "README.md"
        readme.write_text(readme.read_text() + "\nA new line from the maker.\n")
        git(maker, "commit", "-qam", "maker update")
        git(maker, "push", "-q", "origin", "main")

        env = dict(os.environ, AVE_UPDATE_TEST="1")
        code, out = sh(sys.executable, "setup.py", "update", cwd=person, env=env, ok=False)
        assert code == 0 and "UPDATED" in out, out
        assert "YOUR CHANGES: 1" in out and "My own ease tweak" in out, out
        assert "A new line from the maker." in (person / "README.md").read_text(), "the update didn't arrive"
        assert "# my own tweak" in target.read_text(), "the person's change was lost"
        assert (person / "my-changes.md").read_text() == mine_before, "my-changes.md was touched"
        print("ok: an update elsewhere keeps the person's change and names it")

        # both change the same line: nothing may change
        mtext = (maker / "edits" / "render.py").read_text()
        (maker / "edits" / "render.py").write_text(mtext.replace(line, line + "  # the maker's tweak"))
        git(maker, "commit", "-qam", "maker changes the same line")
        git(maker, "push", "-q", "origin", "main")
        before = target.read_text()
        head = git(person, "rev-parse", "HEAD")[1].strip()
        code, out = sh(sys.executable, "setup.py", "update", cwd=person, env=env, ok=False)
        assert code == 2 and "CLASH" in out and "edits/render.py" in out, out
        assert "my-changes.md says what each" in out, out
        assert target.read_text() == before, "a clash changed the person's file"
        assert git(person, "rev-parse", "HEAD")[1].strip() == head, "a clash moved the person's copy"
        assert not (person / ".git" / "MERGE_HEAD").exists(), "a clash left a half-done merge"
        print("ok: a clash changes nothing and points to my-changes.md")
        print("all good")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
