"""The person's own list of changes they asked their Claude to make to Director itself.

my-changes.md sits in the editor folder. Updates never touch it (it's not part of Director's code),
so even if an update rewrites a file, the list still says what the person wanted and why. After every
update their Claude reads it and makes sure each change still works (SETUP.md, Updating).

    python3 edits/mychanges.py add "<short name>" --asked "<their words>" --changed "<files, plain words>" --check "<how to see it working>"
    python3 edits/mychanges.py list
    python3 edits/mychanges.py checked <version>     (after an update, once every change was looked at)
"""
import argparse
import pathlib
import re
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
FILE = ROOT / "my-changes.md"

TOP = """# My changes to Director

Changes I asked my Claude to make to Director itself (not to a video). Updates never touch this list.
After every update, Claude reads it and checks that each change still works, and puts back any that an
update dropped. Ask Claude to share one you love: see "Sharing a change" in GUIDE.md.
"""


def entries(text=None):
    """Each change: its name and its lines."""
    text = FILE.read_text() if text is None and FILE.exists() else (text or "")
    out = []
    for part in re.split(r"(?m)^## ", text)[1:]:
        name, _, body = part.partition("\n")
        out.append({"name": name.strip(), "body": body.strip()})
    return out


def add(name, asked, changed, check):
    if not FILE.exists():
        FILE.write_text(TOP)
    with FILE.open("a") as f:
        f.write(f"\n## {name} ({time.strftime('%Y-%m-%d')})\n"
                f"- What I asked for: {asked}\n"
                f"- What changed: {changed}\n"
                f"- How to check it: {check}\n"
                f"- Last checked after an update: not yet\n")


def checked(version):
    if not FILE.exists():
        return 0
    text = FILE.read_text()
    new = re.sub(r"(?m)^- Last checked after an update: .*$",
                 f"- Last checked after an update: version {version}, {time.strftime('%Y-%m-%d')}", text)
    FILE.write_text(new)
    return len(entries(new))


def main():
    p = argparse.ArgumentParser(description="The list of your own changes to Director.")
    p.add_argument("what", choices=["add", "list", "checked"])
    p.add_argument("name", nargs="?")
    p.add_argument("--asked", default="")
    p.add_argument("--changed", default="")
    p.add_argument("--check", default="")
    a = p.parse_args()
    if a.what == "add":
        if not a.name or not a.asked:
            sys.exit("Give a short name and --asked (what they asked for, in their words).")
        add(a.name, a.asked, a.changed, a.check)
        print(f"Added to my-changes.md: {a.name}")
    elif a.what == "list":
        es = entries()
        print(f"{len(es)} change(s) of your own" + (":" if es else "."))
        for e in es:
            print(f"- {e['name']}")
    else:
        if not a.name:
            sys.exit("Say which version was just checked.")
        print(f"Marked {checked(a.name)} change(s) as checked after version {a.name}.")


if __name__ == "__main__":
    main()
