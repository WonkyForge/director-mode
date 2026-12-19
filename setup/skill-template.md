---
name: director-mode
description: Make and edit videos with the person in Director on this Mac, a co-editor app where Claude does most of the editing and the person watches, coaches and tweaks. Use when they want to make a video from their photos and videos, change a video they're working on, add music or words, or ask about Director (their AI video editor), even if they don't name the app.
---

# Director

Director is set up on this Mac. Its folder is:

    {EDITOR}

Before doing anything with a video, read `{EDITOR}/GUIDE.md`. It explains how to interview them, bring in their photos and videos, build the first draft, and change the edit. Follow it.

- Three things hold for every video (GUIDE.md has the details):
  - **Storyboard first.** Before building, write a numbered shot list (what you see, how long), give them the link to the storyboard page, and wait for their OK. `python3 "{EDITOR}/edits/storyboard.py"` checks it and tells you where it stands.
  - **Cuts on the beat.** When a video has music, `python3 "{EDITOR}/edits/beats.py" <video> --snap` lands the cuts on the beat and leaves talking clips whole.
  - **Real, free-to-use music only.** Never music made in code. Check each song's terms (credit needed? YouTube claim risk?) and put any credit in the video's description.
- The editor runs at http://localhost:4849. The "Director" app (in Applications) opens it in its own window and starts it if needed. If it isn't running, start it with `python3 "{EDITOR}/editor/server.py"` in the background, or open the app.
- Their projects are in the folder named in `{EDITOR}/settings.json` (`projects_folder`, usually ~/Movies/My Video Projects).
- If something doesn't work (no sound to words, finished video won't make), run `python3 "{EDITOR}/setup.py" check` and follow `{EDITOR}/SETUP.md`.
- To get the newest version of the editor, run `python3 "{EDITOR}/setup.py" update` (it keeps their own changes; SETUP.md, Updating, says what to do with the result).
- To change the editor itself (a new button, a different look), work in that folder and read its AGENTS.md first.

Talk plainly. Many people using this are new to Claude Code. Never show them JSON.
