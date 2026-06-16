#!/bin/bash
#
# claude-wait installer (macOS).
#
# Installs cursor-side notifications driven by Claude Code hooks:
#   • a session waiting for input  -> persistent chip near the mouse
#   • a task that just finished     -> transient chip that auto-dismisses
#
# Architecture: hooks drop tiny command files into a spool dir; a launchd
# LaunchAgent daemon owns and renders the overlay windows. Re-running is safe.
#
set -u

SRC_DIR="$(cd "$(dirname "$0")" && pwd)/src"
BASE="$HOME/.claude-wait"
BIN="$BASE/bin"
SETTINGS_DIR="$HOME/.claude"
SETTINGS="$SETTINGS_DIR/settings.json"
AGENTS_DIR="$HOME/Library/LaunchAgents"
LABEL="com.claude-wait.daemon"
PLIST="$AGENTS_DIR/$LABEL.plist"
DOMAIN="gui/$(id -u)"

say() { printf '%s\n' "$*"; }

[ "$(uname)" = "Darwin" ] || { say "claude-wait only supports macOS (this is $(uname)). Aborting."; exit 1; }
[ -x /usr/bin/osascript ] || { say "osascript not found. Aborting."; exit 1; }
[ -d "$SRC_DIR" ] || { say "Payload not found at $SRC_DIR. Run this from the claude-wait repo root."; exit 1; }

say "Installing claude-wait into $BASE ..."
mkdir -p "$BIN" "$BASE/run" "$BASE/spool" "$SETTINGS_DIR" "$AGENTS_DIR"
cp "$SRC_DIR/daemon.js"          "$BASE/daemon.js"
cp "$SRC_DIR/merge-settings.js"  "$BASE/merge-settings.js"
cp "$SRC_DIR/bin/lib.sh"             "$BIN/lib.sh"
cp "$SRC_DIR/bin/notify-waiting.sh"  "$BIN/notify-waiting.sh"
cp "$SRC_DIR/bin/clear-waiting.sh"   "$BIN/clear-waiting.sh"
cp "$SRC_DIR/bin/notify-done.sh"     "$BIN/notify-done.sh"
chmod +x "$BIN"/*.sh "$BASE/daemon.js" 2>/dev/null || true

# --- launchd LaunchAgent that keeps the overlay daemon running ---
say "Writing LaunchAgent $PLIST ..."
cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$LABEL</string>
    <key>ProgramArguments</key>
    <array>
        <string>/usr/bin/osascript</string>
        <string>-l</string>
        <string>JavaScript</string>
        <string>$BASE/daemon.js</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>ProcessType</key>
    <string>Interactive</string>
    <key>ThrottleInterval</key>
    <integer>5</integer>
    <key>StandardOutPath</key>
    <string>$BASE/run/daemon.out</string>
    <key>StandardErrorPath</key>
    <string>$BASE/run/daemon.err</string>
</dict>
</plist>
PLISTEOF

say "Loading the daemon ..."
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl bootstrap "$DOMAIN" "$PLIST" 2>/dev/null || launchctl load -w "$PLIST" 2>/dev/null || true
launchctl enable "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl kickstart -k "$DOMAIN/$LABEL" 2>/dev/null || true

# --- register hooks ---
if [ -f "$SETTINGS" ]; then
  cp "$SETTINGS" "$SETTINGS.claude-wait.bak"
  say "Backed up existing settings to $SETTINGS.claude-wait.bak"
fi
say "Registering hooks in $SETTINGS ..."
if /usr/bin/osascript -l JavaScript "$BASE/merge-settings.js" install "$SETTINGS" "$BASE" >/dev/null 2>&1; then
  say ""
  if pgrep -f "$BASE/daemon.js" >/dev/null 2>&1; then
    say "✅ claude-wait installed and the overlay daemon is running."
  else
    say "✅ claude-wait installed. (Daemon will start on next login if it isn't up yet.)"
  fi
  say "   Restart any running Claude Code sessions so the new hooks load."
  say "   Uninstall any time with: ./uninstall.sh"
else
  say "Failed to update $SETTINGS. Hooks were not registered."
  exit 1
fi
