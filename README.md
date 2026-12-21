# Director

**You direct. AI edits.**

Director is a video editor you and Claude use together. You bring the photos and videos and say what you want. Claude makes the first cut. You watch, coach Claude in plain words, and make small fixes by hand. You both see the same edit at the same time.

You're the director and Claude is the editor. Most of the work is talking. The rest is a quick trim or delete when that's faster than explaining.

## What you need
- A Mac with macOS 13 (Ventura) or newer, and about 3 GB of free space (plus room for your videos).
- A paid Claude account (Pro or higher), so Claude Code works.
- The [Claude desktop app](https://claude.ai/download). Its **Code** tab is where your Claude can work with files on your Mac.
- About 15 to 30 minutes for setup, most of it waiting on downloads.

You don't need to know how to code. Your Claude does the setup for you.

## Set it up
The easy way: go to [director.wonkyforge.com](https://director.wonkyforge.com), click **Get it free**, and drop the file it downloads into the Claude app's **Code** tab. Or do it by hand:

1. Open the Claude desktop app and click the **Code** tab.
2. Start a new session in your home folder (the one with your name).
3. Paste this and send it:

   > Set up Director from https://github.com/wonkyforge/director-mode. Put it in a folder called "Director Mode" in my home folder, then follow its SETUP.md.

4. Claude downloads the editor and the free helper programs it needs (about 1.5 GB). It tells you how it's going. You can keep using your Mac. Claude asks before it runs each step on your Mac; click **Allow** (or **Always allow**) when it does.
5. Claude will ask you to do one thing yourself: sign in to Claude Code once, in the Terminal app. Claude walks you through it. This lets the editor's own **Talk to Claude** button work.
6. If a window pops up asking to install "command line developer tools," click **Install** and wait for it to finish. This is from Apple and is normal on a new Mac.

When it's done you'll have a **Director** app in your Applications folder. Drag it to your Dock if you like.

## Make your first video
1. Put the photos and videos for one video in a folder (for example, a folder on your Desktop called "Lake Trip").
2. Tell Claude about it. The Code tab works best, or click **Talk to Claude** in the editor. Claude asks a few questions, one at a time: what the video is for, who will watch it, how long, and the feel you want. If you have a video you love the look of, share the link.
3. Point Claude at your folder. Claude copies the files in (your folder is never changed) and builds a first draft. A few minutes is normal.
4. Watch it in the editor and tell Claude what to change. While you talk or type to Claude, click a spot on the timeline and Claude knows exactly where you mean ("cut this clip here").
**Stuck waiting on something?** Anything that takes a while (cleaning the sound, making the video, Claude working) has a ✕ in its corner. Click it to stop. Nothing is lost: your clips stay as they were, and anything Claude already changed can be taken back with Undo.

**Echoey voice, or music under the talking?** Click a clip and open 🎙 Voice in the panel on the right. Remove echo cleans up a voice recorded in an echoey room; Strip music from clip takes out music that was playing when you filmed, so it won't clash with the music you add. Both work on the whole recording, so every clip cut from it changes together. Hear the difference lets you compare, and turning the switch off puts the original sound back. These are free extras: if one isn't on your Mac yet, its switch is grayed out with an Add it button that sets it up (it says how much space and time it takes).

**Can I edit while Claude works?** You can watch, but not change things. While Claude is working, the timeline glows yellow and a note says "Claude is working on your video." You can still play the video, move the red line, scroll, and ask Claude for more changes: each one waits its turn and remembers where the red line was when you asked. Editing comes back on its own when Claude is done, with a note that Claude finished. This keeps your changes and Claude's from writing over each other.
5. When you like it, click **Make the video**. You can also make smaller copies for email or texting.

**Music:** setup downloads 12 free starter songs (upbeat, calm and heartfelt), all public domain, so they're free to use in any video with no credit needed. Add your own with the **Add your own videos, photos or music** button. Songs go in your music folder, so every project can use them.

## Where your files live
Your work stays on your Mac, in **Movies > My Video Projects**, one folder per project:
- **Originals**: your photos and videos. The editor never changes them.
- **Videos**: a small edit file for each video.
- **Finished**: your finished videos.
- Two hidden folders hold previews and notes. The preview one can always be deleted safely; the editor rebuilds it.

The editor's own folder (where you set it up) holds only the app. You can move a project folder, even to an external drive, and it keeps working.

The editor cleans up old pieces from making videos by itself after each finished video, and **Free up space** (at the bottom of My Projects) clears the rest any time. Your photos, edits and finished videos are never touched.

When you're done with a project, **Done with this project** (in My Projects) shrinks it down to what your videos use. You can reopen it later; it takes a few minutes to get ready again.

## Your settings
Click the gear at the top of the editor for:
- **My style**: your taste for every video, one line each ("Each photo on screen for about 3 seconds"). Claude follows it and adds to it when you say things like "I always want..."
- Your name, your music folder, and whether finished videos also go to your Downloads folder.

## Change the editor itself
It's your copy. Ask your Claude for a new button, a different look, or a feature you wish it had. Claude reads the notes in the editor folder first so it knows how things fit together, and it writes each change into your own list (my-changes.md) in your words.

Love something you added? Tell Claude "share this change." It makes a short clip of it working and a file you can send. Changes people share show up on the **Shared changes** page (the gear, then Shared changes).

## Getting updates
Tell Claude "update my video editor." It brings in the newest version and keeps any changes you or your Claude made to the editor. **Updates never erase your changes:** after every update, Claude checks each one on your list still works and puts back any that need it. Your projects, music, settings and style notes are never touched.

## If something isn't working
Ask your Claude: "Check Director setup." It runs a check that looks at everything and changes nothing, then fixes what it can and tells you plainly about anything it can't.

Found a bug, or have an idea? [Open an issue on GitHub](https://github.com/wonkyforge/director-mode/issues) (a free GitHub account is needed). Your Claude can write it up for you.

To remove the editor, delete its folder and the **Director** app from Applications. Your projects in Movies > My Video Projects stay unless you delete them too.

## License
Free to use, change and share, under the MIT License (see LICENSE). It comes with no promises: use it at your own risk.

## Notes for Claude
- **SETUP.md**: how to set the editor up for someone.
- **GUIDE.md**: how to make and change videos with them.
- **AGENTS.md**: rules for changing the editor's code.
