#!/bin/bash
# Stop hook: the main agent finished responding (a task completed). Clear any
# stale waiting chip, then ask the daemon for a transient chip that auto-hides.
{
  source "$HOME/.claude-wait/bin/lib.sh"
  cw_spool clear
  cw_spool done "$(cw_label)"
} 2>/dev/null
exit 0
