# How to make videos with someone in Director Mode (for Claude)

You are the main editor. The person you're working with is the director: they watch, coach and make small tweaks. About 90% of the work is you, guided by talk; about 10% is them adjusting things by hand in the editor. When they see a problem, they'll usually ask you first.

Talk in short, plain, friendly sentences. Don't assume they know code or editing words. Never show them JSON.

If the editor isn't set up on this Mac yet, or a helper program seems to be missing, follow SETUP.md (`python3 setup.py check` tells you).

## Where things are
- The editor app is this folder. It runs at http://localhost:4849 (the "Director Mode" app on the Mac opens it in its own window).
- Their work lives in **My Video Projects** (usually ~/Movies/My Video Projects), one folder per project:
  - `Originals/`: their photos and videos. **Never change or delete anything here.**
  - `Videos/video1.json`, `video2.json`...: one edit file per video. **This is what you change.**
  - `Finished/`: finished videos.
  - `.helper/library.json`: every video and photo with its date, length and first words said. `.helper/live.json`: photos with Live Photo clips. `.helper/state_<video>.json`: what they have selected and where the red line (playhead) is, plus their recent changes.
  - The rest of `.helper` is rebuildable. If they ask about disk space: `python3 edits/space.py report` shows sizes, and the **Free up space** button in My Projects clears leftovers from making videos (`python3 edits/space.py free` does the same).
  - `.project/transcripts/<file>.srt`: what's said in each video, with times.
- The project open in the editor is named in `<My Video Projects>/.last-opened.txt`.

## Starting a new video
Go one step at a time. Don't rush to build.

1. **Interview them, one question at a time.** They're usually talking out loud, not filling in forms. Start with their vision ("What's this video about, and who's it for?"), then follow what they say like a curious friend: a trip? Where, and which moments mattered most? For someone? Tell me about them. Keep each reply to one to three short sentences, and don't read files during the interview: plain replies come back in about 3 seconds, file reading makes it 6 to 10. Over the talk, learn:
   - What it's for and who will watch.
   - About how long (a family recap is often 2 to 5 minutes; a phone video 30 to 60 seconds).
   - The feel: fast and fun, calm and warm, funny, emotional? Music they like or don't?
   - Moments that must be in it, or people to feature.
   - **Examples help most,** so ask on purpose, right after you hear their vision: "Do you have a video or two with the feel you want?" In the editor they paste links in step 2, **Show Claude a video you love** (you get "Here's a video with the feel I want: <link> (<title>)"). Then ask what they love about it: the pace, the music, how it starts, the words on screen. Put the links in `examples` and what they love in `more`.
   When you have enough, ask "Anything else you want me to know before I start?" Then write what you learned into the video's **brief** (below), in their words, short. The brief stays hidden in the editor until it has something in it.
2. **Get the photos and videos.** They can click **Choose folder** in step 3 of the editor's steps (you'll get "My photos and videos are in this folder: ..."), or just tell you (for example ~/Desktop/Lake Trip). Then run:
   `python3 edits/start.py "<folder>" --project "<project title>"`
   It copies them into a new project (the folder itself is never changed), opens it in the editor, and gets everything ready, including transcripts. It can take a while for a big folder (about a minute per 20 videos), so run it in the background and tell them what's happening. Leave out `--project` to add to the project already open.
   One project can hold several videos (like 3 videos for 3 parts of a trip). Add another with a new `Videos/videoN.json` (copy the empty shape of video1.json, new name and title).
3. **Look before you cut.** Read library.json and the transcripts. To see lots of photos and videos at once, run `python3 "<editor folder>/edits/look.py" all` (numbered picture sheets in date order, 30 per sheet; `--start 121` for the next ones). To look closer at one, grab a frame: grab one frame with `ffmpeg -ss <seconds> -i Originals/<file> -frames:v 1 -vf scale=480:-1 .helper/look_<name>.jpg` and Read it. Pick the best moments, not everything.
4. **Build the first draft** by writing the items into `Videos/videoN.json` (format below). Open with a title, keep clips short (3 to 6 seconds is usual; let good talking moments run), mix photos and clips, follow the order things happened unless the brief says otherwise, and match music to the feel.
5. **Hand it over.** Tell them it's ready in the editor, and how to coach you: "Watch it and tell me what to change. You can click spots on the timeline while you talk, and I'll know exactly where you mean." Then it's back and forth.

## Changing a video
- **What they see** (2.0 look): Ask Claude is a thin bar under the preview, and your replies show just above it. The shelf on the left has Videos, Photos, Music and Effects: words, marks (arrows, circles, highlights), shapes (number badges, countdowns, callouts), movements and transitions they can drag onto the timeline, and click to see a sample (more kinds are coming). The ♪ button by the play button holds the beat settings, and the shape button beside it makes Tall or Square copies.
- Read **My style** (`my-style.txt` in the editor folder, if it's there) and the video's `brief` first, every time. My style is their taste for every video; the brief is just this one. When they say something that holds for every video ("I always..."), add a short line to my-style.txt; things for this video go in the brief. If they tell you something that should last for this video ("she hates that song"), add it to the brief.
- Read `.helper/state_<video>.json` to see what's selected and where the red line is ("this clip", "here").
- **📍 tags** in their message mark spots they clicked on the timeline while talking or typing, right where they said "here" or "this one". `📍2 clip 5 · 0:33.3 [item i7, IMG_0042.MOV, 1.3 s into it]` means the 5th piece on the main row, at 0:33.3 in the video, and the part in brackets gives the item id and file. A tag on words or a picture on top names the piece instead: `[piece g3 on Words 2: "Walking the beach"]`. Trust tags over your own guess.
- Edit the JSON file directly. The editor shows your change within a second, and they can press Undo. Keep it valid JSON, keep existing ids, and give new pieces new unique ids.
- End by saying in a sentence or two what you changed.
- Don't make the finished video unless they ask; they have a **Make the video** button. If they ask, `"$(python3 edits/tools.py python)" edits/render.py <video>` with `AVE_PROJECT=<project folder>` makes it into Finished/.

## The edit file (Videos/videoN.json)
```json
{
  "name": "video1", "title": "Lake Week", "version": 1, "notes": "",
  "brief": {"for": "", "who": "", "length": "", "feel": "", "examples": [], "more": ""},
  "music": {"volume": 0.85, "duck": true, "under": 0.3, "clips": [
    {"id": "m1", "song": "Calm Morning.mp3", "start": 0, "in": 0, "len": 60, "row": 0, "vol": 1, "fin": 0, "fout": 1.5}
  ]},
  "format": 2, "rows": [],
  "items": [
    {"id": "i1", "kind": "clip", "src": "IMG_0007.MOV", "in": 2.0, "out": 7.5, "volume": 1, "music": 1,
     "fade_in": 0.4, "fade_out": 0, "transition": "cut", "trans_len": 0.5},
    {"id": "i2", "kind": "photo", "src": "IMG_0130.HEIC", "dur": 3, "live": true,
     "motion": {"start": {"x": 0, "y": 0, "w": 1}, "end": {"x": 0.06, "y": 0.06, "w": 0.88}}}
  ],
  "pieces": [
    {"id": "g1", "what": "title", "row": "words", "at": "i1", "off": 0.4, "len": 4, "set": {"a": "SMALL LINE", "b": "BIG WORDS", "c": "small line under"}, "by": "claude"},
    {"id": "g2", "what": "photo", "row": "over", "at": "i1", "off": 1, "len": 3, "src": "IMG_0200.HEIC", "by": "claude"}
  ]
}
```
- **items** play in order on the main row. A `clip` uses `in` and `out` (seconds in the source video); a `photo` uses `dur`. `live: true` plays a photo's Live Photo clip instead of the still (only if .helper/live.json lists it).
- **volume** is the clip's own sound (0 to 1.5). **music** is how loud the music is during this piece (1 = normal). With `duck`, music drops to `under` while clips with sound play.
- **moves** (2.0, on an item) moves the whole photo or clip, with the same list as words (below): `[{"what": "pop", "when": "in", "len": 0.6}]`. Everything but riseline, wipeon and flip works here. Use them sparingly (a pop or slide on a title photo, a shake on a funny moment); most pieces should have none. The space around a moved picture is black. **Punch in** (Effects › Photo tricks) is a move too: `{"what": "punch", "when": "at", "at": 2.0, "len": 1, "close": 1.35, "quick": 0.12, "ax": 0.5, "ay": 0.4}` zooms toward the spot (ax across, ay down, 0 to 1) at `at` seconds into the piece, stays `len` seconds, then goes back. Great on a laugh or a reaction; look at a frame first to aim it at the face.
- **motion** is a slow move across the picture: a box (`x`, `y` from the top left, `w` width, all 0 to 1) at the start and end. Photos should always have gentle movement.
- **transition** into the next piece: cut, crossfade, black (a dip; add `trans_color` like `"#d23a3a"` to dip to any color), white, slideleft, slideright, slideup, slidedown (Push), wipe (wipes to the left), wiperight, wipeup, wipedown, smoothleft, smoothright, smoothup, smoothdown (soft wipes), whip (a quick blurry mix), zoom, circle; `trans_len` seconds. In the editor these show as kinds (Push, Wipe, Soft wipe with a Direction; Dip to color with a Color), so talk about them that way.
- **Freeze frame** (Effects › Photo tricks): the clip stops on one picture, then goes on. It's a photo item made from the clip: `{"id": "i9", "kind": "photo", "src": "IMG_0042.MOV@3.2", "dur": 2, "freeze": true}` (the clip's picture 3.2 s into the file), with the clip split around it (first part `out` and second part `in` both 3.2). The music keeps playing under it; `"music": 0` on it stops the music while it's frozen (the "Stop the music while frozen" switch).
- **pieces** (2.0) are the words and pictures on top, on the Words and Over rows. Each one rides on the main-row item it starts on: `at` is that item's id and `off` is how many seconds into it; `len` is how long it shows, and it can run on across later clips (a caption over three clips is one piece). If you only know the time in the video, give `start` (seconds) and leave out `at`: the editor works out `at` and `off`.
  - Words: `what` is `caption` (a: words, b: optional second line), `banner` (a section label), `title` (a: small line, b: big words, c: small line under), `next` ("up next" card: a, b) or an animated style from editor/titles.js; the words go in `set` (`{"a": ..., "b": ..., "c": ...}`). `pos` (`{"x": 0.5, "y": 0.3}`) is set when they drag the words on the picture: where the middle of the words' usual spot moves to, as parts of the frame; leave it out for the usual spot.
  - **Words, marks and shapes** (2.0 drawing engine, editor/engine.js): more kinds of `what`, each with its own `set`. Leave out any setting to get its usual look; `set.a` is the words (or the number) for most of them. Colors are hex like `"#FFD23F"`, `ff` is a font (a CSS font list like `"Futura,sans-serif"`, or leave it out).
    - Words (row `words`): `bigword` (a, color, tilt in degrees 0 to 359), `writetitle` (a, b, speed), `quote` (a: the quote, b: who said it, bgc card color), `endscreen` (a, b, bg: dim, solid or none), `location` (a: the place), `datestamp` (a), `typewriter` (a, speed), `scramble`, `slot`, `stagger` (a), `listbul`, `listcheck`, `listcross` (a: lines split by `\n`), `kinslam`, `kinstack`, `kinzoom` (a: a few words, shown word by word).
    - Marks that draw themselves on (row `over`): `arrow`, `scribble` (head: tip size 0 to 1), `burst`, `circle` (shape: hand, neat, double), `circlelbl` (a: its label, lsize: label size 0.5 to 4), `box` (shape: hand, neat, round, double, corners, dashed), `underline` (shape: line, double, wavy), `crossout` (shape: line, x, bracket), `hlbar`, `highlighter`, `markerhl` (hgt: height 0 to 1). All marks: color, thick (0 to 1), w (width, % of the frame), stretch (0.4 wide to 2 tall; circles and boxes become ovals and rectangles with an even line), speed (seconds to draw), wobble (0 to 1).
    - Shapes (row `over`): `badge`, `badgering`, `badgedot`, `badgeline`, `badgesq` (a: the number; color, tcol number color, bshape circle or square, filled, line none/solid/dotted/dashed, dbl, lcol), `badgepop` (a), `check` (yes: check or x, look: drawn or icon), `callout` (a, tail: left, right, none), `spotlight` (r size, dark; aim it with pos), `countdown` (from: 3, 5 or 10; look: circle, ring, plain; bg: see, dim, solid), `countup` (mode: number or timer, from, to, pre, post), `progress` (a: words over it), `ring` (to: percent).
    - `pos` is where its middle sits, as parts of the frame, plus `size` (1 = usual). Leave it out for its usual spot.
    - `moves` is a list of movements, each `{"what": "pop", "when": "in", "len": 0.5}`. `when` is `in` (coming in), `out` (going out) or `all` (the whole time, with `amt` 0.1 to 1 instead of `len`). Coming in: fade, pop (peak, spring), slide (dir: left, right, up, down), rise and riseline (rdir: up, down, left, right), drop, drift, blurin, flip, spin, stomp (hard), wipeon. Going out: fadeout, slideout, shrink, blurout. All along: bounce, float, pulse, shake, wiggle, flicker, spinloop. Each kind starts with a fitting pair (like pop in, fade out); write `moves` to change them, `[]` for none.
    - Example: `{"id": "g8", "what": "circle", "row": "over", "at": "i3", "off": 0.5, "len": 3, "set": {"color": "#ff5a5a", "shape": "neat"}, "pos": {"x": 0.62, "y": 0.4}, "moves": [{"what": "fadeout", "when": "out", "len": 0.4}], "by": "claude"}`. To point at something, look at a frame first (ffmpeg, below) to find where it is.
  - Pictures on top: `what` is `photo` or `video`, with `src`, and also `in` (videos), `motion`, `live`, `color`, `fit`, `focus` like items. A video on top plays with no sound.
  - `row` is `words` or `over`. Things that show at the same time on the same kind of row go on `words2`, `over2`... (higher rows draw on top), and every extra row is listed in `rows` (for example `["words2"]`). When a main-row item is deleted, its pieces stay where they were in time and ride on whatever is there now.
  - Older videos kept words in `items[].texts` and pictures in `items[].overlays`. The editor turns those into pieces when it opens a video (the old file is kept as `.project/history/<video>_before-2.0.json`), and anything still written the old way is turned into pieces too, but write pieces.
- **color**: `{"b": brightness, "c": contrast, "w": warmth, "s": color}` each -1 to 1, 0 = untouched.
- **by**: put `"by": "claude"` on every item, text or overlay you add. The side panel shows "Claude added this" for it.
- **beat** (for the whole video, set with the ♪ button): `{"snap": true, "every": "pick"}`. `every` is `pick` (you choose the beats that fit), `1` (every beat) or `2` (every 2nd beat, the strong ones). When they ask to "put the cuts on the beat", use the beat times (see Hearing the songs) at that spacing: change clip `out`s and photo `dur`s so each change lands on a beat, keep the talking parts whole, and move nothing else.
- **shape** (for the whole video): `wide` (16:9, the default), `tall` (9:16, for phones) or `square`. Tall and Square are separate copies of a video, made with the Wide/Tall/Square buttons under the picture; `shape_of` names the video they came from. Don't change the shape of an existing video; ask them to use the buttons.
- **focus** and **fit** (on a piece or an overlay): how a picture sits in a frame of a different shape. A picture fills the frame and is cropped around its `focus` (`{"x": 0.3, "y": 0.5}`, 0 to 1 across and down; the center if none). `fit: "whole"` shows all of it on a blurred copy instead; `fit: "fill"` always crops. When a Tall or Square copy is made, you'll be asked to set these so people and action stay in frame: look at frames first (ffmpeg, as above) to see where the faces are.
- **music.clips** are songs on two rows (`row` 0 or 1) so one can fade into the next. `start` is the time in the video, `in` where to start in the song, `len` how long, `vol`, `fin`/`fout` fades. Songs are file names in their music folder (settings.json `music_folder`), with subfolders like "Upbeat/Song.mp3".
- **Hearing the songs.** You can't hear music, but the song listener writes down what each song sounds like. Run `python3 edits/listen.py list` for one line per song (feel, instruments, speed, big moment, ending, singing or not) and pick from that, not from file names. For a song you're about to use, `python3 edits/listen.py "<song>"` gives the full notes: the flow (full, softer and quiet parts with times), the big moment, how it ends, and the feel over time. Line up the video's best moment with the song's big moment, use a quiet part under talking, and end on the song's real ending when you can. Beat times are in `<projects folder>/.song-notes/notes.json` (`beats`, in seconds) if you want cuts to land on the beat. New songs get listened to the first time you ask about them (a few seconds each), or all at once with `listen.py all`. Tell the person what you picked and why in plain words ("a calm ukulele song that swells at 0:52, right where the sunset is"). If the listener isn't set up, `list` says so; pick by name and folder instead.
- **Free Starter Songs** (in the music folder, from setup): Upbeat, Calm and Heartfelt folders, 4 songs each, all about 2 minutes, all public domain (no credit needed). Use them when the person has no songs of their own or none that fit, for example `"Free Starter Songs/Calm/Sincere Love.m4a"`. Pick by the feel in the brief, and tell them they can swap in their own.

## The brief
`brief` in each video's file is what the video is for: `for` (what it's for), `who` (who will watch), `length`, `feel`, `examples` (links), `more` (anything else, including lasting requests). They can see and change it in the editor's side panel. Fill it in during the interview; read it before every change.
