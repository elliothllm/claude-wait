#!/usr/bin/osascript -l JavaScript
//
// Idempotently add or remove claude-wait's hooks in ~/.claude/settings.json.
// Uses only AppKit/Foundation (ships with macOS) — no jq/python required.
//
//   osascript -l JavaScript merge-settings.js <install|uninstall> <settingsPath> <baseDir>
//
ObjC.import('Foundation');

function readFile(p) {
  var s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
  return s.isNil() ? null : ObjC.unwrap(s);
}
function writeFile(p, str) {
  $(str).writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null);
}

function run(argv) {
  var mode = argv[0];                 // 'install' | 'uninstall'
  var settingsPath = argv[1];
  var base = argv[2];
  var MARK = base + '/bin/';          // marks entries owned by claude-wait

  var notify = '"' + base + '/bin/notify-waiting.sh"';
  var clear = '"' + base + '/bin/clear-waiting.sh"';
  var done = '"' + base + '/bin/notify-done.sh"';

  // Event -> entry we want present after an install.
  var wanted = {
    Notification:     { hooks: [{ type: 'command', command: notify }] },
    UserPromptSubmit: { hooks: [{ type: 'command', command: clear }] },
    PreToolUse:       { matcher: '*', hooks: [{ type: 'command', command: clear }] },
    Stop:             { hooks: [{ type: 'command', command: done }] }
  };

  var obj = {};
  var raw = readFile(settingsPath);
  if (raw) { try { obj = JSON.parse(raw); } catch (e) { obj = {}; } }
  if (!obj.hooks || typeof obj.hooks !== 'object') obj.hooks = {};

  // Does an entry reference one of our scripts?
  function isOurs(entry) {
    try {
      return (entry.hooks || []).some(function (h) {
        return typeof h.command === 'string' && h.command.indexOf(MARK) !== -1;
      });
    } catch (e) { return false; }
  }

  Object.keys(wanted).forEach(function (evt) {
    var arr = Array.isArray(obj.hooks[evt]) ? obj.hooks[evt] : [];
    // Always strip our previous entries first (clean re-install / uninstall).
    arr = arr.filter(function (entry) { return !isOurs(entry); });
    if (mode === 'install') arr.push(wanted[evt]);
    if (arr.length) obj.hooks[evt] = arr; else delete obj.hooks[evt];
  });

  if (Object.keys(obj.hooks).length === 0) delete obj.hooks;

  writeFile(settingsPath, JSON.stringify(obj, null, 2) + '\n');
  return 'ok';
}
