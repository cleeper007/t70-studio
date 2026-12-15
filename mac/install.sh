#!/bin/bash
# Builds T70 Studio.app from this repo, replaces the installed copy, and pins it in the Dock.
# Usage: mac/install.sh            (installs to ~/Applications/T70 Studio.app)
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${T70_APP_DIR:-$HOME/Applications}/T70 Studio.app"
VERSION="$(node -p "require('$REPO/package.json').version")"
BUILD="$(date +%Y%m%d.%H%M)"
COMMIT="$(git -C "$REPO" rev-parse --short HEAD 2>/dev/null || echo none)"
DIRTY="$(git -C "$REPO" status --porcelain 2>/dev/null | grep -q . && echo "+local changes" || true)"

STAGE="$(mktemp -d)/T70 Studio.app"
mkdir -p "$STAGE/Contents/MacOS" "$STAGE/Contents/Resources/web"
for item in index.html manifest.webmanifest sw.js css js icons; do cp -R "$REPO/$item" "$STAGE/Contents/Resources/web/"; done
cp "$REPO/mac/AppIcon.icns" "$STAGE/Contents/Resources/AppIcon.icns"
cp "$REPO/mac/launcher.sh" "$STAGE/Contents/MacOS/T70 Studio"
chmod +x "$STAGE/Contents/MacOS/T70 Studio"
cat > "$STAGE/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>T70 Studio</string>
  <key>CFBundleDisplayName</key><string>T70 Studio</string>
  <key>CFBundleIdentifier</key><string>com.cleeper007.t70studio</string>
  <key>CFBundleVersion</key><string>$BUILD</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>T70 Studio</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>T70SourceCommit</key><string>$COMMIT$DIRTY</string>
</dict>
</plist>
PLIST

# Old copy goes to the Trash (recoverable), not rm. The app's history lives in Chrome and the
# chosen folder, not in the bundle, so nothing is lost; the path stays the same either way.
if [ -e "$DEST" ]; then
  osascript -e "tell application \"Finder\" to delete POSIX file \"$DEST\"" >/dev/null 2>&1 \
    || mv "$DEST" "$HOME/.Trash/T70 Studio $(date +%H%M%S).app"
  echo "Old app moved to Trash"
fi
mkdir -p "$(dirname "$DEST")"
mv "$STAGE" "$DEST"
touch "$DEST"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST" >/dev/null 2>&1 || true
python3 "$REPO/mac/dock.py" "$DEST"
echo "Installed $DEST  (v$VERSION build $BUILD, $COMMIT$DIRTY)"
