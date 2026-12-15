#!/bin/bash
# Opens T70 Studio in its own Chrome app window (Chrome is what talks to the watch over Bluetooth).
APP="$(cd "$(dirname "$0")/../.." && pwd)"
WEB="$APP/Contents/Resources/web/index.html"
URL="file://${WEB// /%20}"

if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="$URL" --window-size=1360,880
else
  osascript -e 'display dialog "T70 Studio needs Google Chrome to talk to your watch over Bluetooth." buttons {"OK"} default button 1 with title "T70 Studio"'
fi
