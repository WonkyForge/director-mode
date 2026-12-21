# Setting up Director (for Claude)

Someone asked you to set up Director on their Mac. Most people doing this are new to Claude Code and not coders. Talk in short, plain, friendly sentences, explain any tech word the first time, and tell them what's happening while you wait. Don't show them commands unless they ask.

## What it needs
A Mac with macOS 13 or newer and about 3 GB free. `setup.py` gets the rest:
- **ffmpeg** (cuts and joins video), **whisper** plus its speech model (turns talking into words), and **Playwright** (draws the words on screen). If the Mac already has them, it uses those. If not, it downloads them from conda-forge (a big free library of open-source programs) into the editor's own `.tools` folder. No password needed, and nothing spread around the Mac.
- **The song listener** (lets Claude "hear" each song: its feel, instruments, speed, and where it builds and ends), from free open-source parts plus a free AI model, about 2 GB inside `.tools`. It's optional: if it won't install (very old Macs), setup still finishes and says so, and Claude picks songs by name instead. `--skip-listen` leaves it out.
- **The voice clean-up** (takes room echo and hiss out of a talking recording, using Resemble Enhance, a free open-source tool). It is NOT part of the normal setup. Add it only when the person asks: `python3 setup.py clean` (about 1.7 GB, inside `.tools/clean`). First tried on one Mac on 2026-12-19; the fresh-Mac install path has not been run yet.
- **The voice and music splitter** (takes the music out of a video's sound so only the voice is left, using Demucs, a free open-source tool). It is NOT part of the normal setup. Add it only when the person asks for it, with `python3 setup.py voice` (about 1.5 GB inside `.tools`). Everything else works without it.
- **Claude Code** (powers the Ask Claude button inside the editor), from Anthropic's official installer.
- **12 free starter songs** (Upbeat, Calm, Heartfelt), public domain from the Internet Archive, so a first video has music. They go in the music folder under Free Starter Songs (about 45 MB). `--skip-music` leaves them out.
- **The town list for maps** (every town with 5,000+ people, from GeoNames, about 6 MB), so maps find places without going online. Optional: without it, each place is looked up online once.
- **A sample video, "Our year (sample)"**, in My Video Projects: 6 free clips and 6 free photos downloaded from Pexels (about 33 MB) and a 30-second video made from them that shows a bit of everything (a title, a map, a circle, snow, sounds). It's made only once; if they delete it, it stays gone. `--skip-sample` leaves it out.
- **settings.json** and the **My Video Projects** folder (in Movies), where their projects will live.
- A short **skill** in ~/.claude/skills/director-mode, so Claude in the Code tab knows the editor exists and where it is, in any session later. (Regular Claude chats outside the Code tab don't read it, so don't promise that.)
- The **Director app** in Applications (its own window and Dock icon).

## Steps
1. **Get the editor folder.** If you don't have it yet, put it at `~/Director Mode` unless they want it somewhere else (`git clone <the link they gave you> ~/Director\ Mode`, or download the zip from that GitHub page and unzip it there). If git asks to install "command line developer tools," see step 4. Work from inside that folder from here on. You don't need to read the editor's code first: setup.py does the work, and this page has what you need.
2. **Tell them what's about to happen** in two or three sentences: you'll download some free helper programs (about 1.5 GB, roughly 5 to 15 minutes depending on their internet), they can keep using the Mac, and you'll tell them when it's done.
3. **Run `python3 setup.py`** in the background and check on it now and then. Pass along the progress in plain words ("The video tools are in, now the speech model..."). It's safe to run again; it only does what's missing.
4. **Handle anything left.** The last lines start with `ALL SET` or `NEEDS ATTENTION`:
   - **A window asks to install "command line developer tools"** (this can pop up the first time python3 or git runs on a new Mac): tell them to click Install, wait for it to finish (5 to 10 minutes), then run setup again.
   - **Claude Code: needs sign-in.** This is the one step only they can do. Ask them to open the Terminal app (press Command and Space, type Terminal, press Return), type `claude`, press Return, and follow the sign-in in the browser with the same Claude account they use now. When they say it's done, run `python3 setup.py check` to confirm.
   - **Director app** didn't build: that needs Apple's command line tools (see above). Until then, double-clicking "Open Director.command" in the editor folder works too.
   - **Anything else:** read the message, fix what you can, and run setup again. Say plainly what went wrong if you can't fix it.
5. **Open it.** `open -a "Director"` (or `open "Open Director.command"`). Suggest they drag the app to their Dock.
6. **Show them how to start**, in a few sentences:
   - Put the photos and videos for a video in one folder.
   - Tell Claude about the video (here in the Claude app's Code tab works best, or with the Talk to Claude button in the editor). Claude asks a few questions, brings the folder in, and makes the first draft.
   - Watch it in the editor and coach Claude. Click spots on the timeline while talking so Claude knows where you mean. Small fixes by hand are fine too.
   - To see what it can do first, open **Our year (sample)** in My Projects and press play. They can change anything in it.
   - Music: 12 free starter songs came with setup, and you'll pick one that fits. They can add their own songs any time with the editor's "Add your own videos, photos or music" button.

## Updating
When they ask to update the editor (or get the newest version), run `python3 setup.py update`. It saves their own changes to the editor first (as "My changes"), brings in the new version, checks that any new helper programs are there, and ends with one of:
- `UPDATED`: tell them in a sentence or two what's new (version.json has it in plain words, under the new version number), and to quit and reopen the Director app. If it also says `YOUR CHANGES`, check each of their own changes still works, as GUIDE.md says under "Changing Director itself".
- `ALL SET`: they already have the newest version.
- `CLASH`: the update and their own changes changed the same lines, so nothing was changed. Fit them together: run `git merge origin/main` in the editor folder, open each file it names, and keep both the update and what their change was for (my-changes.md says what each of their changes is for). If you can't tell what they'd want, ask them in plain words. Then `git add -A && git commit --no-edit` and run `python3 setup.py update` again. If it gets messy, `git merge --abort` puts everything back.
- `NEEDS ATTENTION`: read the message and help.
Their settings, My style notes, their list of changes (my-changes.md), music, projects and videos are never part of an update. `python3 tests/update_test.py` checks this promise in a pretend copy.

## Checking later
`python3 setup.py check` looks at everything and changes nothing. `.tools/setup-status.json` has the last result. To start over, delete the `.tools` folder and run setup again.

## For testing setup (not for the people using it)
`AVE_ONLY_OWN_TOOLS=1` makes the editor and setup ignore helper programs already on the Mac, as if it were a new one. Pair it with a copy of the editor folder and `--apps-folder <somewhere>` (so the real app isn't replaced) and `--skip-skill` (so the real skill isn't replaced).
