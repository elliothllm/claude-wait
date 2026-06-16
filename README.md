# claude-wait

Cursor-side notifications for Claude Code, for when you juggle several sessions
at once. Built entirely on Claude Code hooks + macOS-native bits (no external
dependencies, no Python/Node packages to install).

- **Waiting for you** — when a session needs your input (a permission prompt, or
  the prompt has sat idle for ~60s), a small **amber chip** appears near your
  mouse: `⏳ <project> · waiting for input`. It **stays** until you respond.
- **Task finished** — when a session finishes a turn, a **green chip** appears
  near your mouse: `✅ <project> · finished`, and **auto-dismisses** after 5s.

Each chip is labelled with the project folder, so with multiple sessions you can
tell *which* one needs you.

## Install

```sh
./install.sh
```

Then restart any already-running Claude Code sessions so they pick up the hooks.

Uninstall any time:

```sh
./uninstall.sh
```

## How it works

```
Claude Code hook  ──drops──>  ~/.claude-wait/spool/cmd.*   ──read by──>  daemon (launchd)
   (instant, fail-silent)        (one line: verb\tsession\tlabel)        draws the chip
```

- **Hooks** (`src/bin/*.sh`) are tiny and fail-silent: they only write a one-line
  command file and `exit 0`. They never draw anything and can never block or
  crash your session.
  - `Notification` → `notify-waiting.sh` → `wait`
  - `UserPromptSubmit` + `PreToolUse` → `clear-waiting.sh` → `clear`
  - `Stop` → `notify-done.sh` → `clear` + `done`
- **Daemon** (`src/daemon.js`, JavaScript for Automation) is a single long-lived
  process managed by a launchd **LaunchAgent**
  (`~/Library/LaunchAgents/com.claude-wait.daemon.plist`). It polls the spool
  ~5×/sec and owns every overlay window. launchd keeps it running and restarts
  it if it ever dies.

Why a daemon instead of letting hooks draw directly? A hook-spawned process is
not guaranteed to outlive the hook — Claude Code may reap it when the hook
returns. The "waiting" chip has to persist for as long as the session waits, so
its lifetime is owned by the launchd daemon, not by any hook invocation.

### Why these hooks

| Hook | Fires when | What it does |
|------|------------|--------------|
| `Notification` | needs permission, or prompt idle ~60s | show persistent waiting chip |
| `UserPromptSubmit` | you submit a prompt | clear the waiting chip |
| `PreToolUse` | a tool is about to run (e.g. after you grant permission) | clear the waiting chip |
| `Stop` | the turn finishes | clear waiting chip + show transient "finished" chip |

## Files

```
install.sh / uninstall.sh     installer / uninstaller
src/daemon.js                 the overlay daemon (JXA/AppKit)
src/merge-settings.js         idempotent settings.json hook merge (JXA)
src/bin/lib.sh                shared helpers (parse hook JSON, write spool)
src/bin/notify-waiting.sh     Notification hook
src/bin/clear-waiting.sh      UserPromptSubmit + PreToolUse hook
src/bin/notify-done.sh        Stop hook
```

## Troubleshooting

- **No chips appear.** Check the daemon is running: `pgrep -f claude-wait/daemon.js`.
  Inspect `~/.claude-wait/run/daemon.log` (commands it processed) and
  `~/.claude-wait/run/daemon.err`. Make sure you restarted Claude Code after
  installing.
- **Force a restart of the daemon:**
  `launchctl kickstart -k gui/$(id -u)/com.claude-wait.daemon`
- **Chips never clear.** A stale waiting chip is replaced on the next event for
  that session; submitting a prompt or finishing a turn clears it.

## Requirements

macOS only. Uses `osascript` (JXA/AppKit), `perl`, and `launchctl` — all ship
with macOS.

## License

[MIT](LICENSE) — free for anyone to use, modify, and distribute.

## Notes / limitations

- Chips render near the cursor *at the moment the event fires*; they don't follow
  the mouse afterwards.
- The `Stop` hook doesn't fire on user-initiated interrupts, and (a known Claude
  Code limitation) may not fire if a turn ends silently right after a tool call.
- macOS positions chips on the screen that contains the main menu bar's display;
  multi-monitor placement is clamped to the main screen.
