#!/bin/bash
# Store HQ collector for Mac: installs into ~/.store-hq-collector and runs every 10 minutes while the computer is on.
#   install:  curl -fsSL <site>/collector/install.sh | bash -s -- <site> <code>
#   remove:   curl -fsSL <site>/collector/install.sh | bash -s -- remove
set -euo pipefail
DIR="$HOME/.store-hq-collector"
LABEL="com.storehq.collector"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

if [ "${1:-}" = "remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  rm -rf "$DIR"
  echo "האוסף הוסר מהמחשב."
  exit 0
fi

SITE="${1:?missing site}"; CODE="${2:?missing code}"
[ "$(uname)" = "Darwin" ] || { echo "ההתקנה הזו מיועדת ל-Mac."; exit 1; }
[ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ] || { echo "חסר Google Chrome: https://www.google.com/chrome"; exit 1; }
NODE="$(command -v node || true)"
for n in /opt/homebrew/bin/node /usr/local/bin/node; do [ -z "$NODE" ] && [ -x "$n" ] && NODE="$n"; done
if [ -z "$NODE" ] || [ "$("$NODE" -p 'Number(process.versions.node.split(".")[0])')" -lt 22 ]; then
  echo "חסר Node.js 22 ומעלה. להתקין מ-https://nodejs.org ואז להריץ שוב את אותה פקודה."
  exit 1
fi

mkdir -p "$DIR" "$HOME/Library/LaunchAgents"
chmod 700 "$DIR"
curl -fsSL "$SITE/collector/collector.mjs" -o "$DIR/collector.mjs"
"$NODE" "$DIR/collector.mjs" claim "$SITE" "$CODE"
cat > "$PLIST" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/collector.mjs</string></array>
  <key>StartInterval</key><integer>600</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$DIR/log.txt</string>
  <key>StandardErrorPath</key><string>$DIR/log.txt</string>
</dict></plist>
P
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "האוסף מחובר. הוא בודק כל 10 דקות אם יש מה לאסוף, כל עוד המחשב דלוק."
