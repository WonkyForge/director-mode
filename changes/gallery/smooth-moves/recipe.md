# Smooth moves (ease in and out)

What it does: a move on a clip or photo (like a face sliding over to make room for words) starts gently, speeds up in the middle, and settles gently at the end, instead of moving at one even pace. An even pace starts and stops with a jerk and feels robotic.

How to build it:
1. Let a `motion` take `"ease": "smooth"`. Without it, nothing changes, so older videos come out the same.
2. In the finished video (edits/render.py), wherever a move's progress goes from 0 to 1 over its frames, run it through a soft S curve when ease is smooth: p*p*p*(p*(6*p-15)+10). It has no speed and no push at either end.
3. In the editor's preview (editor/app.js, where a clip or photo's motion is drawn), use the same curve, so the preview matches the finished video.
4. Give short moves a little time: about 1.5 to 2 seconds for a slide.

How to check it: make a clip slide from one box to another with ease smooth. Step through the frames: the picture should barely move on the first and last few frames and move most in the middle.
