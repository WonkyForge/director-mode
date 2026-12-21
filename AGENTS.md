# Director: notes for any AI helper

This folder is the Director app. The person you're helping may be new to Claude Code and not a coder: use plain words, explain any tech word the first time, and don't show them code or JSON unless they ask.

- To set the editor up: SETUP.md.
- To make or change a video with them: GUIDE.md.
- What it is, for people: README.md.
- If there's a NOTES.md, it's the owner's private notes (story, decisions, history). Read it, write their decisions there with the date, and never copy it into README or anything shared.

## Rules
- No one's private photos, videos, chats or names go in this folder's code or notes. People's projects live outside this folder (My Video Projects), never inside it.
- Never delete a project's Originals without asking. Archiving moves unused ones to the Trash, and only after the person confirms in the editor.
- Keep code comments free of names and private details. Reasons and history go in NOTES.md.
- Helper programs (ffmpeg, whisper, the render browser, claude) are found in one place: edits/tools.py. It looks in the editor's own .tools folder first, then the usual Mac places. Don't hard-code tool paths anywhere else.
- The voice clean-up (edits/clean.py, Resemble Enhance: takes room echo out of a talking recording) is optional and never automatic: it runs only when the person asks, and it's added only with `python3 setup.py clean`.
- The voice and music splitter (edits/voice.py, Demucs) is optional and never automatic: it runs only when the person asks, and it's added only with `python3 setup.py voice`.
- The setup helper is setup.py (what it does and how Claude walks someone through it: SETUP.md). If the editor gains a new helper program, add it to both.
- The editor runs at http://localhost:4849. `python3 editor/server.py` starts it; the "Director" app opens it in its own window. After changing app/DirectorMode.swift or app/icon.png, rebuild the app with `app/make-app.sh`. The editor keeps running in the background after the app quits, so after changing editor/server.py or the edits/ files it loads, restart it (stop what's on port 4849; the app starts a fresh one when opened).
- Before each push to GitHub, raise the number in version.json and add a plain-words "what's new" entry at the top. People see it in the editor's Update ready note. (`AVE_UPDATE_CHECK` points the check somewhere else, for tests.)
- For tests, `AVE_PORT` and `AVE_PROJECTS_FOLDER` run a second editor with its own projects, so tests never touch the real ones.
- Match test: `"$(python3 edits/tools.py python)" tests/match.py "<project folder>" <video>` checks that the preview and the finished video look the same (it uses its own test editor). Run it after changing how anything is drawn, and look at the pictures it makes.
- People's own changes: anyone's Claude that changes the editor for them writes it in my-changes.md (`edits/mychanges.py`; git-ignored, never part of an update). After an update their Claude checks each one (GUIDE.md, "Changing Director itself"). `python3 tests/update_test.py` checks that an update keeps a person's change and that a clash changes nothing; run it after changing `update()` in setup.py.
- Everything new must be reachable on screen, not just by asking Claude (the owner's rule, 2026-12-20). A new piece (words, mark, shape, panel, look) is a `K()` kind in editor/engine.js with a `group` and `sub`, so it shows on the shelf (usually Effects); pick the heading where people would look, not just the nearest one. A new setting on something that exists (like smooth moves) gets a control in that thing's panel or window. Check that it shows up before saying it's done.
- The Claude-is-working lock: Ask Claude in the editor locks the timeline by itself (asks made meanwhile wait in a queue). A Claude working from outside uses `edits/working.py start/stop` (GUIDE.md, Changing a video); the editor reads it through /api/version. While locked, only playing, moving the red line, scrolling, zooming and asking work.
- Shared changes (`edits/share.py`, the page at /changes): a shared change is a card, a plain-words recipe and a demo clip, never code. Ones built in for everyone live in `changes/gallery/` (part of the code, so they arrive with updates); ones sent to someone wait in `changes/inbox/` (git-ignored). Demo clips must use sample or made-up pictures only. `python3 tests/share_test.py` checks packing, adding, accepting and turning away bad zips.
- Quick checks, each a few seconds: `python3 tests/pieces_test.py`, `python3 tests/beats_test.py` (cuts on the beat; it makes its own click track for the song listener) and `python3 tests/storyboard_test.py` (the storyboard step, on its own test editor and pretend projects). Run them after changing edits/pieces.py, edits/beats.py, edits/storyboard.py or the storyboard parts of editor/server.py. `python3 tests/sound_test.py` checks that clips cut from one unbroken stretch keep their sound unbroken in the finished video; run it after changing how edits/render.py handles sound.
