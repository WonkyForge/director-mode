"""Make sure a working copy of a video has normal (SDR) colors.

Apple's converter turns iPhone HDR into normal colors, but it passes some files through still marked HDR
(for example an H.264 file that was already converted once). Words and pictures drawn on top are in normal
colors, so a finished video marked HDR shows them wrong (yellow turns orange). This converts such a copy.
"""
import pathlib, subprocess

HDR = {"arib-std-b67", "smpte2084"}  # HLG and PQ, the two HDR kinds


def is_hdr(p):
    r = subprocess.run(["ffprobe", "-v", "quiet", "-select_streams", "v:0", "-show_entries", "stream=color_transfer",
                        "-of", "csv=p=0", str(p)], capture_output=True, text=True)
    return r.stdout.strip().strip(",") in HDR


def fix(p, crf="16"):
    """Convert p to normal colors in place if it's still marked HDR. Returns True if it changed it."""
    p = pathlib.Path(p)
    if not p.exists() or not is_hdr(p):
        return False
    tmp = p.with_name(p.stem + ".sdr" + p.suffix)
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(p), "-map", "0:v:0", "-map", "0:a:0?",
                        "-vf", "colorspace=all=bt709:iall=bt2020:itrc=bt2020-10:fast=1,format=yuv420p",
                        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
                        "-c:v", "libx264", "-crf", crf, "-preset", "medium", "-c:a", "copy",
                        "-movflags", "+faststart", str(tmp)], capture_output=True)
    if r.returncode != 0 or not tmp.exists():
        tmp.unlink(missing_ok=True)
        return False
    tmp.replace(p)
    return True
