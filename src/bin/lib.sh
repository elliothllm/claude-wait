#!/bin/bash
# claude-wait shared helpers. Sourced by every hook script.
# Hooks only drop a one-line command into the spool dir for the daemon to read.
# Everything here is best-effort and must fail silently.

CW_BASE="$HOME/.claude-wait"
CW_SPOOL="$CW_BASE/spool"

mkdir -p "$CW_SPOOL" 2>/dev/null || true

# Read the hook payload (JSON on stdin) once into CW_INPUT.
CW_INPUT="$(cat 2>/dev/null)"

# cw_field <name> — extract a top-level JSON string field from CW_INPUT.
cw_field() {
  printf '%s' "$CW_INPUT" | /usr/bin/perl -0777 -ne \
    'if (/"'"$1"'"\s*:\s*"((?:[^"\\]|\\.)*)"/s) { my $v=$1; $v=~s/\\(["\\\/])/$1/g; print $v }' \
    2>/dev/null
}

# Session id, sanitised to safe filename characters.
CW_SESSION="$(cw_field session_id | tr -cd 'A-Za-z0-9._-')"
[ -z "$CW_SESSION" ] && CW_SESSION="default"

# Short human label for which session this is (the project folder name).
cw_label() {
  local cwd
  cwd="$(cw_field cwd)"
  [ -n "$cwd" ] && basename "$cwd" 2>/dev/null
}

# cw_spool <verb> [label] — atomically drop a command file for the daemon.
# Writes to a hidden temp name first, then renames into place so the daemon
# never reads a half-written file.
cw_spool() {
  local verb="$1" label="$2" tmp final
  tmp="$(mktemp "$CW_SPOOL/.wip.XXXXXXXX" 2>/dev/null)" || return 0
  printf '%s\t%s\t%s\n' "$verb" "$CW_SESSION" "$label" > "$tmp" 2>/dev/null || { rm -f "$tmp"; return 0; }
  final="$(mktemp -u "$CW_SPOOL/cmd.XXXXXXXX" 2>/dev/null)" || { rm -f "$tmp"; return 0; }
  mv -f "$tmp" "$final" 2>/dev/null || rm -f "$tmp"
}
