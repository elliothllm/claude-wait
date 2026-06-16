#!/bin/bash
# Notification hook: this session is waiting for the user (idle 60s prompt or a
# permission request). Ask the daemon to show a persistent chip near the cursor
# that stays until the user acts (cleared by clear-waiting.sh / notify-done.sh).
{
  source "$HOME/.claude-wait/bin/lib.sh"
  cw_spool wait "$(cw_label)"
} 2>/dev/null
exit 0
