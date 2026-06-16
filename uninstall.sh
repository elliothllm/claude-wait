#!/bin/bash
#
# claude-wait uninstaller. Stops & removes the daemon, removes the hooks from
# settings.json, and deletes the installed payload. Leaves the settings backup.
#
set -u

BASE="$HOME/.claude-wait"
SETTINGS="$HOME/.claude/settings.json"
LABEL="com.claude-wait.daemon"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"

say() { printf '%s\n' "$*"; }

say "Stopping the daemon ..."
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || launchctl unload "$PLIST" 2>/dev/null || true
rm -f "$PLIST"
pkill -f "$BASE/daemon.js" 2>/dev/null || true

if [ -f "$SETTINGS" ] && [ -f "$BASE/merge-settings.js" ]; then
  say "Removing hooks from $SETTINGS ..."
  /usr/bin/osascript -l JavaScript "$BASE/merge-settings.js" uninstall "$SETTINGS" "$BASE" >/dev/null 2>&1 \
    || say "Could not edit $SETTINGS automatically — remove the claude-wait hook entries by hand."
fi

if [ -d "$BASE" ]; then
  say "Deleting $BASE ..."
  rm -rf "$BASE"
fi

say ""
say "✅ claude-wait uninstalled. Restart running Claude Code sessions to drop the hooks."
