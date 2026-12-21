"""Tell Director that a Claude outside it (Claude Code, a chat) is working on a project (2026-12-20).

While it is on, the editor locks the timeline the same way it does for its own Ask Claude: the person can
play, move the red line and ask for more, but can't change pieces, so the two of you never write over
each other. It turns itself off after 20 minutes without a new "start", in case Claude forgets.

    python3 edits/working.py start "Smoothing the slides"   # before reading the video file
    python3 edits/working.py stop                             # when every change is saved

AVE_PROJECT=<project folder> picks the project (otherwise the one opened last), like the other scripts.
"""
import json
import sys
import time
from pathlib import Path

LAST = 20 * 60  # seconds a "start" lasts
FILE = "claude-working.json"


def now(work):
    """What the outside Claude said it's doing, or None (nothing on, or it ran out)."""
    f = Path(work) / FILE
    try:
        d = json.loads(f.read_text())
    except Exception:
        return None
    if d.get("until", 0) < time.time():
        f.unlink(missing_ok=True)
        return None
    return {"what": str(d.get("what", ""))[:120], "since": d.get("since")}


def start(work, what=""):
    f = Path(work) / FILE
    was = now(work)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({"what": what, "since": (was or {}).get("since") or time.time(), "until": time.time() + LAST}))
    return was is None


def stop(work):
    (Path(work) / FILE).unlink(missing_ok=True)


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).parent))
    import paths
    p = paths.current()
    do = sys.argv[1] if len(sys.argv) > 1 else ""
    if do == "start":
        fresh = start(p.work, " ".join(sys.argv[2:]))
        if fresh:
            time.sleep(2.5)  # the editor checks every second; this gives it time to save what the person just did
        print(f"Director's timeline is locked for {p.name} while you work. Read the video file now, not before. "
              "Run 'stop' when every change is saved (it turns off by itself after 20 minutes; 'start' again to keep it on).")
    elif do == "stop":
        stop(p.work)
        print(f"Unlocked. {p.name} can be edited again.")
    elif do == "status":
        print(now(p.work) or "Not locked.")
    else:
        print(__doc__)
