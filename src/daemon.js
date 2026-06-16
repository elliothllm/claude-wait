#!/usr/bin/osascript -l JavaScript
//
// claude-wait daemon (JavaScript for Automation / AppKit).
//
// A single long-lived process — managed by a launchd LaunchAgent — that owns
// every overlay window. Claude Code hooks do not draw anything themselves;
// they drop one-line command files into the spool directory and exit. This
// daemon polls the spool and renders chips near the mouse cursor:
//
//   wait\t<session>\t<label>   show a persistent "waiting for input" chip
//   clear\t<session>           remove that session's waiting chip
//   done\t<session>\t<label>   show a transient "finished" chip (auto-hide)
//
// Decoupling the window lifetime from the hook process is deliberate: a hook
// that spawned a long-lived child could have that child reaped when the hook
// returns. launchd keeps this daemon (and therefore the chips) alive instead.
//
// Everything is wrapped so a failure never takes the daemon down — launchd
// would restart it anyway, but we prefer it to just keep running.

ObjC.import('Cocoa');

var HOME = ObjC.unwrap($.NSHomeDirectory());
var BASE = HOME + '/.claude-wait';
var SPOOL = BASE + '/spool';
var LOG = BASE + '/run/daemon.log';
var fm = $.NSFileManager.defaultManager;

var WAIT_ACCENT = [0.90, 0.64, 0.24];   // amber
var DONE_ACCENT = [0.30, 0.69, 0.31];   // green
var DONE_SECONDS = 5;

function nowSec() {
  try { return ObjC.unwrap($.NSDate.date.timeIntervalSince1970); } catch (e) { return 0; }
}

function readFile(p) {
  try {
    var s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
    return s.isNil() ? null : ObjC.unwrap(s);
  } catch (e) { return null; }
}

function logln(s) {
  // Best-effort append; never throws into the loop.
  try {
    var prev = readFile(LOG) || '';
    if (prev.length > 20000) prev = prev.slice(-10000); // keep the log small
    $(prev + s + '\n').writeToFileAtomicallyEncodingError(LOG, true, $.NSUTF8StringEncoding, null);
  } catch (e) {}
}

function spoolFiles() {
  // Command files named "cmd.*", oldest first (so events apply in order).
  try {
    var arr = fm.contentsOfDirectoryAtPathError(SPOOL, null);
    if (!arr || arr.isNil()) return [];
    var out = [];
    for (var i = 0; i < arr.count; i++) {
      var name = ObjC.unwrap(arr.objectAtIndex(i)); // unwrap each NSString to a JS string
      if (typeof name !== 'string' || name.indexOf('cmd.') !== 0) continue;
      var path = SPOOL + '/' + name;
      var attrs = fm.attributesOfItemAtPathError(path, null);
      var mtime = 0;
      try { mtime = ObjC.unwrap(attrs.objectForKey($.NSFileModificationDate).timeIntervalSince1970); } catch (e) {}
      out.push({ path: path, mtime: mtime });
    }
    out.sort(function (a, b) { return a.mtime - b.mtime; });
    return out;
  } catch (e) { return []; }
}

// Build a chip window. Returns { win, W, H }; positioning is handled every
// tick by reposition() so the chip follows the cursor.
function makeChip(message, rgb) {
  var tf = $.NSTextField.alloc.initWithFrame($.NSMakeRect(0, 0, 10, 10));
  tf.setStringValue(message);
  tf.setBezeled(false);
  tf.setDrawsBackground(false);
  tf.setEditable(false);
  tf.setSelectable(false);
  tf.setTextColor($.NSColor.colorWithCalibratedRedGreenBlueAlpha(0.96, 0.96, 0.97, 1.0));
  tf.setFont($.NSFont.systemFontOfSize(13));
  tf.sizeToFit;
  var ts = tf.frame.size;

  var barW = 4, gap = 11, padX = 15, padY = 11;
  var W = barW + gap + ts.width + padX;
  var H = Math.max(40, ts.height + padY * 2);

  var win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(
    $.NSMakeRect(-10000, -10000, W, H), 0, 2, false); // offscreen until first reposition
  win.setLevel(25);
  win.setOpaque(false);
  win.setBackgroundColor($.NSColor.clearColor);
  win.setIgnoresMouseEvents(true);
  win.setHasShadow(true);
  win.setReleasedWhenClosed(false);
  win.setCollectionBehavior((1 << 0) | (1 << 4)); // CanJoinAllSpaces | Stationary

  var cv = win.contentView;
  cv.setWantsLayer(true);
  cv.layer.setCornerRadius(10);
  cv.layer.setMasksToBounds(true);
  cv.layer.setBackgroundColor($.NSColor.colorWithCalibratedRedGreenBlueAlpha(0.12, 0.12, 0.14, 0.97).CGColor);

  var bar = $.NSView.alloc.initWithFrame($.NSMakeRect(0, 0, barW, H));
  bar.setWantsLayer(true);
  bar.layer.setBackgroundColor($.NSColor.colorWithCalibratedRedGreenBlueAlpha(rgb[0], rgb[1], rgb[2], 1.0).CGColor);
  cv.addSubview(bar);

  tf.setFrame($.NSMakeRect(barW + gap, (H - ts.height) / 2, ts.width + 2, ts.height));
  cv.addSubview(tf);

  win.orderFrontRegardless;
  return { win: win, W: W, H: H };
}

function closeWin(chip) {
  try { chip.win.orderOut(null); chip.win.close; } catch (e) {}
}

// Move every visible chip to track the cursor, stacked vertically so they
// don't overlap. Called on every loop tick.
function reposition(chips) {
  if (!chips.length) return;
  var mouse = $.NSEvent.mouseLocation;
  var vf = $.NSScreen.mainScreen.frame;
  var offset = 0;
  for (var i = 0; i < chips.length; i++) {
    var c = chips[i];
    var x = mouse.x + 14;
    if (x + c.W > vf.origin.x + vf.size.width) x = mouse.x - c.W - 14;
    if (x < vf.origin.x) x = vf.origin.x + 6;
    var y = mouse.y - 14 - offset - c.H;
    if (y < vf.origin.y) y = vf.origin.y + 6;
    if (y + c.H > vf.origin.y + vf.size.height) y = vf.origin.y + vf.size.height - c.H - 6;
    c.win.setFrameOrigin($.NSMakePoint(x, y));
    offset += c.H + 8;
  }
}

function run() {
  try {
    var app = $.NSApplication.sharedApplication;
    app.setActivationPolicy($.NSApplicationActivationPolicyAccessory); // no Dock icon, never steals focus
    logln('[daemon] started');

    // Ordered list of visible chips. Each: { win, W, H, kind, session, expire }.
    // kind 'wait' = persistent (one per session); kind 'done' = auto-dismiss.
    var chips = [];

    function removeWait(session) {
      for (var k = chips.length - 1; k >= 0; k--) {
        if (chips[k].kind === 'wait' && chips[k].session === session) {
          closeWin(chips[k]);
          chips.splice(k, 1);
        }
      }
    }

    var tick = 0;
    while (true) {
      try {
        // Poll the spool a few times per second (not every tick).
        if (tick % 6 === 0) {
          var files = spoolFiles();
          for (var i = 0; i < files.length; i++) {
            var content = readFile(files[i].path);
            fm.removeItemAtPathError(files[i].path, null); // consume regardless of parse result
            if (content == null) continue;

            var parts = content.split('\n')[0].split('\t');
            var verb = parts[0] || '';
            var session = parts[1] || 'default';
            var label = parts[2] || '';
            var prefix = label ? (label + ' · ') : '';

            logln('[cmd] ' + verb + ' session=' + session + ' label=' + label);
            if (verb === 'wait') {
              removeWait(session); // never stack duplicates for one session
              var wc = makeChip('⏳ ' + prefix + 'waiting for input', WAIT_ACCENT);
              wc.kind = 'wait'; wc.session = session;
              chips.push(wc);
            } else if (verb === 'clear') {
              removeWait(session);
            } else if (verb === 'done') {
              var dc = makeChip('✅ ' + prefix + 'finished', DONE_ACCENT);
              dc.kind = 'done'; dc.expire = nowSec() + DONE_SECONDS;
              chips.push(dc);
            }
          }

          // Expire finished chips.
          var t = nowSec();
          for (var j = chips.length - 1; j >= 0; j--) {
            if (chips[j].kind === 'done' && t >= chips[j].expire) {
              closeWin(chips[j]);
              chips.splice(j, 1);
            }
          }
        }

        reposition(chips); // every tick: follow the cursor
      } catch (loopErr) { /* keep the daemon alive no matter what */ }

      tick++;
      // ~25 fps: smooth cursor following while staying light.
      $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.04));
    }
  } catch (e) { /* fatal: launchd will relaunch us */ }
}
