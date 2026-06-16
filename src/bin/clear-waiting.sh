#!/bin/bash
# UserPromptSubmit + PreToolUse hooks: the user responded (submitted a prompt)
# or work resumed (a tool is about to run, e.g. after granting permission).
# Tell the daemon to dismiss this session's persistent "waiting" chip.
{
  source "$HOME/.claude-wait/bin/lib.sh"
  cw_spool clear
} 2>/dev/null
exit 0
