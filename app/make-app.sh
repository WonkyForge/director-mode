#!/bin/zsh
# Builds "Director Mode.app" (its own window and Dock icon) and puts it in Applications.
# Run again after changing app/DirectorMode.swift or app/icon.svg. Needs Apple's command line tools (swiftc).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
EDITOR_DIR="$(dirname "$HERE")"
# Applications is shared by everyone on the Mac. Use it only if it's free there or the app there is this one;
# if another person (or another copy) already has the app there, this one goes in your own ~/Applications.
same_editor() { [ -f "$1/Contents/Resources/editor-folder.txt" ] && [ "$(cd "$(cat "$1/Contents/Resources/editor-folder.txt")" 2>/dev/null && pwd -P)" = "$(cd "$EDITOR_DIR" && pwd -P)" ]; }
if [ -n "${1:-}" ]; then
  DEST="$1"
elif [ -w /Applications ] && { [ ! -e "/Applications/Director Mode.app" ] || same_editor "/Applications/Director Mode.app"; }; then
  DEST=/Applications
else
  DEST="$HOME/Applications"
fi
mkdir -p "$DEST"
APP="$DEST/Director Mode.app"
TMP="$(mktemp -d)"

# 1. The icon: app/AppIcon.icns is kept in the folder. Remake it only if icon.svg is newer.
if [ ! -f "$HERE/AppIcon.icns" ] || [ "$HERE/icon.svg" -nt "$HERE/AppIcon.icns" ]; then
  echo "Making the icon..."
  PY="$(python3 "$EDITOR_DIR/edits/tools.py" python)"
  "$PY" - "$HERE/icon.svg" "$TMP/icon-1024.png" <<'PYEOF'
import sys, pathlib
from playwright.sync_api import sync_playwright
svg = pathlib.Path(sys.argv[1]).read_text()
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 1024, "height": 1024})
    pg.set_content(f'<body style="margin:0;background:transparent">{svg}</body>')
    pg.screenshot(path=sys.argv[2], omit_background=True, clip={"x":0,"y":0,"width":1024,"height":1024}); b.close()
PYEOF
  SET="$TMP/AppIcon.iconset"; mkdir -p "$SET"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$TMP/icon-1024.png" --out "$SET/icon_${s}x${s}.png" >/dev/null
    d=$((s*2)); sips -z $d $d "$TMP/icon-1024.png" --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$SET" -o "$HERE/AppIcon.icns"
fi

# 2. The program.
echo "Building the app..."
swiftc -O -o "$TMP/DirectorMode" "$HERE/DirectorMode.swift" -framework Cocoa -framework WebKit

# 3. Put the app together. The old copy goes to the Trash.
if [ -d "$APP" ]; then
  mv "$APP" "$HOME/.Trash/Director Mode (old, replaced $(date +%F) $(date +%H%M%S)).app"
fi
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$TMP/DirectorMode" "$APP/Contents/MacOS/DirectorMode"
cp "$HERE/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
print -r -- "$EDITOR_DIR" > "$APP/Contents/Resources/editor-folder.txt"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Director Mode</string>
  <key>CFBundleDisplayName</key><string>Director Mode</string>
  <key>CFBundleIdentifier</key><string>local.director-mode</string>
  <key>CFBundleExecutable</key><string>DirectorMode</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>So you can talk to Claude about your video.</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
codesign --force --sign - "$APP" >/dev/null 2>&1 || true
touch "$APP"
rm -rf "$TMP"
echo "Done: $APP"
