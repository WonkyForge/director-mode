#!/bin/zsh
# Builds "Director.app" (its own window and Dock icon) and puts it in Applications.
# Run again after changing app/DirectorMode.swift or app/icon.png. Needs Apple's command line tools (swiftc).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
EDITOR_DIR="$(dirname "$HERE")"
# Applications is shared by everyone on the Mac. Use it only if it's free there or the app there is this one;
# if another person (or another copy) already has the app there, this one goes in your own ~/Applications.
same_editor() { [ -f "$1/Contents/Resources/editor-folder.txt" ] && [ "$(cd "$(cat "$1/Contents/Resources/editor-folder.txt")" 2>/dev/null && pwd -P)" = "$(cd "$EDITOR_DIR" && pwd -P)" ]; }
if [ -n "${1:-}" ]; then
  DEST="$1"
elif [ -w /Applications ] && { [ ! -e "/Applications/Director.app" ] || same_editor "/Applications/Director.app"; }; then
  DEST=/Applications
else
  DEST="$HOME/Applications"
fi
mkdir -p "$DEST"
APP="$DEST/Director.app"
TMP="$(mktemp -d)"

# 1. The icon: app/AppIcon.icns is kept in the folder. Remake it only if icon.png (1024 x 1024) is newer.
if [ ! -f "$HERE/AppIcon.icns" ] || [ "$HERE/icon.png" -nt "$HERE/AppIcon.icns" ]; then
  echo "Making the icon..."
  SET="$TMP/AppIcon.iconset"; mkdir -p "$SET"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$HERE/icon.png" --out "$SET/icon_${s}x${s}.png" >/dev/null
    d=$((s*2)); sips -z $d $d "$HERE/icon.png" --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$SET" -o "$HERE/AppIcon.icns"
fi

# 2. The program.
echo "Building the app..."
swiftc -O -o "$TMP/DirectorMode" "$HERE/DirectorMode.swift" -framework Cocoa -framework WebKit

# 3. Put the app together. The old copy goes to the Trash, and so does this editor's app from when it was called "Director Mode".
for OLD in "/Applications/Director Mode.app" "$HOME/Applications/Director Mode.app"; do
  if same_editor "$OLD"; then mv "$OLD" "$HOME/.Trash/Director Mode (old, replaced $(date +%F) $(date +%H%M%S)).app"; fi
done
if [ -d "$APP" ]; then
  mv "$APP" "$HOME/.Trash/Director (old, replaced $(date +%F) $(date +%H%M%S)).app"
fi
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$TMP/DirectorMode" "$APP/Contents/MacOS/DirectorMode"
cp "$HERE/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
print -r -- "$EDITOR_DIR" > "$APP/Contents/Resources/editor-folder.txt"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Director</string>
  <key>CFBundleDisplayName</key><string>Director</string>
  <key>CFBundleIdentifier</key><string>local.studio.director</string>
  <key>CFBundleExecutable</key><string>DirectorMode</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>So you can talk to Claude about your video.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>So you can talk to Claude about your video.</string>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
codesign --force --sign - "$APP" >/dev/null 2>&1 || true
touch "$APP"
rm -rf "$TMP"
echo "Done: $APP"
