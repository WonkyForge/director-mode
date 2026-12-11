#!/bin/zsh
# Turn every real video (not Live Photo clips) in a project into a text transcript with timestamps.
# Run:  ./transcribe.sh [project folder]   (no folder: the project open in the editor)
# Output: <project>/.project/transcripts/<video name>.srt  (skips ones already done)
set -u
cd "${0:A:h}"
PROJ="${1:-$(python3 -c 'import sys; sys.path.insert(0, "edits"); import paths; print(paths.current().root)')}"
MEDIA="$PROJ/Originals"
OUTDIR="$PROJ/.project/transcripts"
mkdir -p "$OUTDIR"
export PATH="$(python3 edits/tools.py path)"
MODEL="$(python3 edits/tools.py model)"
[ -n "$MODEL" ] || { echo "The speech-to-words model isn't set up yet. Run the setup helper."; exit 1; }
TMP=$(mktemp -d)
for f in "$MEDIA"/*.MOV(N) "$MEDIA"/*.mov(N) "$MEDIA"/*.mp4(N) "$MEDIA"/*.MP4(N); do
  name="${f:t}"; base="${name:r}"
  if [[ "$name" == *.MP4 ]] && { [ -e "$MEDIA/$base.HEIC" ] || [ -e "$MEDIA/$base.JPG" ] || [ -e "$MEDIA/$base.jpg" ]; }; then continue; fi
  out="$OUTDIR/$name"
  [ -e "$out.srt" ] && continue
  if ! ffmpeg -v quiet -y -i "$f" -vn -ac 1 -ar 16000 "$TMP/a.wav"; then echo "no audio: $name"; continue; fi
  # the .srt has what's said; the .words.json has the time of every word (for captions that follow the voice)
  whisper-cli -m "$MODEL" -f "$TMP/a.wav" -osrt -ojf -of "$out" -np >/dev/null 2>&1 && echo "done: $name"
  [ -e "$out.json" ] && { python3 edits/words.py --from-json "$out.json" "$out.words.json"; rm -f "$out.json"; }
done
echo "ALL DONE"
