#!/usr/bin/env node

// `js/main.mjs` dispatches two separate tables: `onAcmd` serves `Tron.acmd` and
// `onCmdCh` serves `Tron.cmd`/`Tron.cmd1`. A call site that names a channel the
// other table owns is not reported by anything, and the failure is silent in two
// different ways:
//
//   ext/code/code.mjs  Tron.acmd('dir.make', [ dir ])
//                      `dir.make` is an onCmdCh channel, so onAcmd answers
//                      `{ err: 'onAcmd: Missing: dir.make' }` -- a resolved
//                      value, not a rejection -- and the `.then(() => code(...))`
//                      after it runs anyway, opening a buffer for a directory
//                      that was never made.
//
//   js/browse.mjs      Tron.cmd('browse.pass', [ id, event ])
//                      `browse.pass` is an onAcmd channel (it needs no reply),
//                      so onCmdCh sends its `bogus cmd` reply and the keyUp
//                      never reaches the page, while the keyDown and char
//                      events before it do.
//
// The rule is one sentence: **a literal `Tron.cmd`/`Tron.cmd1`/`Tron.acmd`
// channel name in `js/` or `ext/` must appear in the table its variant reads**.
// The tables are read from `js/main.mjs` itself, so they cannot drift from the
// dispatcher: `name == 'x'` inside `onAcmd` is an acmd channel, and inside
// `onCmdCh` it is a cmd/cmd1 one.
//
// The rule is deliberately narrow, the way bin/check-dispatch.mjs's is. A name
// built at run time (`Tron.cmd(dir ? 'dir.rm' : 'file.rm', ...)` in
// js/dir-ops.mjs) is not a literal and is skipped, and so is a call in a
// comment. It says nothing about a channel that exists and does the wrong thing.
//
// The file carries a second rule for the other IPC direction, also one
// sentence: **a literal `webContents.send` channel in `js/` or `ext/` must have
// a literal `Tron.on` on it, and a literal `Tron.on` channel must have a
// `webContents.send`**. One half without the other is a message nobody hears or
// a handler that never fires, and neither says so: `js/main.mjs` broadcast
// `devtools` from both devtools handlers for months after the button that heard
// it was deleted, and the renderer has no error for a channel it never
// subscribed to. The per-request channels are built at run time on both sides
// (`e.sender.send(ch, ...)` and `Tron.on(ch, ...)`) and are skipped, as is a
// name in `test/` or `bin/`: a fixture that listens is not the app listening.
//
// This is a `check`, not a `hunt`: its deliverable is "still zero". It files
// nothing when it passes. See doc/Loop-workers.md's "hunt versus check".

import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// `text` with comment bodies blanked to spaces and newlines kept, so every
// offset still means what it did in the original.
export
function commentsOut
(text) {
  let out, i, quote

  out = text.split('')
  i = 0
  quote = ''
  while (i < text.length) {
    let ch, next

    ch = text[ i ]
    next = text[ i + 1 ]
    if (quote) {
      if (ch == '\\')
        i += 1
      else if (ch == quote)
        quote = ''
      i += 1
      continue
    }
    if ((ch == "'") || (ch == '"') || (ch == '`')) {
      quote = ch
      i += 1
      continue
    }
    if ((ch == '/') && (next == '/')) {
      while ((i < text.length) && ((text[ i ] == '\n') == 0)) {
        out[ i ] = ' '
        i += 1
      }
      continue
    }
    if ((ch == '/') && (next == '*')) {
      out[ i ] = ' '
      out[ i + 1 ] = ' '
      i += 2
      while ((i < text.length) && (((text[ i ] == '*') && (text[ i + 1 ] == '/')) == 0)) {
        if ((text[ i ] == '\n') == 0)
          out[ i ] = ' '
        i += 1
      }
      if (i < text.length) {
        out[ i ] = ' '
        out[ i + 1 ] = ' '
      }
      i += 2
      continue
    }
    i += 1
  }
  return out.join('')
}

// The body of the top-level function whose declaration contains `from`, up to
// the `}` in the first column that closes it. `main.mjs` writes its top-level
// functions that way, which is what lets this read a table without a parser.
export
function bodyOf
(text, from) {
  let start, end

  start = text.indexOf(from)
  if (start < 0)
    return ''
  end = /^}/m.exec(text.slice(start))
  return text.slice(start, (end == undefined) ? text.length : start + end.index)
}

// The two dispatch tables, as sets of channel names. An empty set is an error,
// not a clean tree: it means the marker this reads them by has moved, and a
// check that cannot see its own surface must not report success.
export
function tablesOf
(text) {
  let out, body, re, m

  out = { acmd: new Set(), cmd: new Set() }
  body = bodyOf(text, 'async function onAcmd')
  if (body.length == 0) {
    body = bodyOf(text, 'function onAcmd')
    if (body.length == 0)
      throw new Error('bin/check-tron-channels.mjs: cannot find onAcmd in js/main.mjs')
  }
  re = /name\s*==\s*'([^']+)'/g
  while ((m = re.exec(body)))
    out.acmd.add(m[ 1 ])

  body = bodyOf(text, 'function onCmdCh')
  if (body.length == 0)
    throw new Error('bin/check-tron-channels.mjs: cannot find onCmdCh in js/main.mjs')
  re = /name\s*==\s*'([^']+)'/g
  while ((m = re.exec(body)))
    out.cmd.add(m[ 1 ])

  return out
}

// The variant a `Tron.x(...)` call reads, as the table's key: `cmd1` reports
// through `cmd`, so both are `cmd`.
export
function tableOf
(variant) {
  return (variant == 'acmd') ? 'acmd' : 'cmd'
}

// Every literal channel a file calls, as `{ line, variant, channel }`, in source
// order. A name built at run time is skipped: it cannot be judged from the
// source, and filing it would teach the queue to distrust this check.
export
function callsOf
(text) {
  let out, body, re, m

  out = []
  body = commentsOut(text)
  re = /\bTron\s*\.\s*(cmd1|cmd|acmd)\s*\(\s*(['"])/g
  while ((m = re.exec(body))) {
    let rest, name

    // A comment was blanked above, so the match itself is live code.
    rest = body.slice(re.lastIndex)
    name = /^([^'"\\\n]*)/.exec(rest)[ 0 ]
    if (name.length == 0)
      continue
    out.push({ line: body.slice(0, m.index).split('\n').length,
               variant: m[ 1 ],
               channel: name })
  }
  return out
}

// Every channel a file mentions at a `Tron.<variant>(...)` call site: the string
// literals inside the call's own parentheses, not just the first. A name built
// at run time (`Tron.cmd(dir ? 'dir.rm' : 'file.rm', ...)` in js/dir-ops.mjs)
// cannot be judged, and the mismatch rule skips it, but for "does anything name
// this channel" the call site does name both candidates -- reporting them as
// unused would be a false row, and filing those is what teaches the queue to
// distrust a check.
export
function namesOf
(text) {
  let out, body, re

  out = new Set()
  body = commentsOut(text)
  re = /\bTron\s*\.\s*(?:cmd1|cmd|acmd)\s*\(/g
  while ((re.exec(body))) {
    let at, depth, quote, start

    at = re.lastIndex
    depth = 1
    quote = ''
    start = 0
    while ((at < body.length) && (depth > 0)) {
      let ch

      ch = body[ at ]
      if (quote) {
        if (ch == '\\')
          at += 1
        else if (ch == quote) {
          out.add(body.slice(start, at))
          quote = ''
        }
      }
      else if ((ch == "'") || (ch == '"')) {
        quote = ch
        start = at + 1
      }
      else if (ch == '(')
        depth += 1
      else if (ch == ')')
        depth -= 1
      at += 1
    }
  }
  return out
}

// The calls in one file whose channel its own table does not dispatch.
export
function scanText
(text, tables) {
  let out

  out = []
  callsOf(text).forEach(call => {
                          let key

                          key = tableOf(call.variant)
                          if (tables[ key ].has(call.channel))
                            return
                          out.push({ line: call.line,
                                     variant: call.variant,
                                     channel: call.channel,
                                     table: (key == 'acmd') ? 'onAcmd' : 'onCmdCh' })
                        })
  return out
}

// Every literal channel a file broadcasts to a renderer, as
// `{ line, channel }`, in source order. `webContents.send` is the only sender:
// the reply channels `main-*.mjs` opens per request are built at run time
// (`e.sender.send(ch, ...)`) and cannot be judged from the source.
export
function broadcastsOf
(text) {
  let out, body, re, m

  out = []
  body = commentsOut(text)
  re = /\.webContents\s*\.\s*send\s*\(\s*(['"])/g
  while ((m = re.exec(body))) {
    let name

    name = /^([^'"\\\n]*)/.exec(body.slice(re.lastIndex))[ 0 ]
    if (name.length == 0)
      continue
    out.push({ line: body.slice(0, m.index).split('\n').length, channel: name })
  }
  return out
}

// Every literal channel a file listens for with `Tron.on('<channel>'`, in
// source order. A per-request channel (`Tron.on(ch, ...)`) is skipped for the
// same reason as on the sending side.
export
function listenersOf
(text) {
  let out, body, re

  out = []
  body = commentsOut(text)
  re = /\bTron\s*\.\s*on\s*\(\s*(['"])/g
  while (re.exec(body)) {
    let name

    name = /^([^'"\\\n]*)/.exec(body.slice(re.lastIndex))[ 0 ]
    if (name.length)
      out.push(name)
  }
  return out
}

function walk
(dir, out, skip) {
  let names, name

  if (Fs.existsSync(dir) == 0)
    return
  names = Fs.readdirSync(dir)
  for (name of names) {
    let path

    path = Path.join(dir, name)
    if (Fs.lstatSync(path).isDirectory()) {
      if (skip.includes(name) || name.startsWith('.'))
        continue
      walk(path, out, skip)
      continue
    }
    if ([ '.mjs', '.js' ].some(e => name.endsWith(e)))
      out.push(path)
  }
}

// Every file the rule reads, relative to `root`.
export
function collect
(root) {
  let files

  files = []
  walk(Path.join(root, 'js'), files, [ 'lib', 'node_modules', 'init' ])
  walk(Path.join(root, 'ext'), files, [ 'lib', 'node_modules', 'init' ])
  return files.map(f => Path.relative(root, f))
}

// The offending calls, as one line each, naming the file, the line, the variant,
// the channel and the table it is missing from, plus the channels no call site
// names at all, and the broadcast pairs with one half missing.
export
function check
(root) {
  let tables, errors, named, sent, heard

  tables = tablesOf(Fs.readFileSync(Path.join(root, 'js', 'main.mjs'), 'utf8'))
  errors = []
  named = new Set()
  sent = new Map()
  heard = new Set()
  for (let file of collect(root)) {
    let text

    text = Fs.readFileSync(Path.join(root, file), 'utf8')
    // The dispatcher names the channels; it does not call them. It is the
    // sender for the broadcast rule, so it is read by that half.
    if ((file == 'js/main.mjs') == 0) {
      for (let hit of scanText(text, tables))
        errors.push(file + ':' + hit.line + ': Tron.' + hit.variant + "('" + hit.channel +
                    "') but '" + hit.channel + "' is not a channel " + hit.table +
                    ' dispatches (js/main.mjs)')
      namesOf(text).forEach(channel => named.add(channel))
    }
    for (let hit of broadcastsOf(text)) {
      let where

      where = sent.get(hit.channel) || []
      where.push(file + ':' + hit.line)
      sent.set(hit.channel, where)
    }
    listenersOf(text).forEach(channel => heard.add(channel))
  }
  // The other half of the rule. A channel in the table that nothing names is a
  // branch no user and no test can reach, and the failure is silent: it looks
  // like a feature and the code behind it looks live. `net.fingerprint` is the
  // shape this was written for -- `NetWatch.fingerprint()` has a test of its
  // own in test/main-net.mjs, so a scan that counted `test/` would call the
  // channel live while the renderer only ever learns about the network over
  // `net.change`, which the watcher sends. Only `js/` and `ext/` are call sites.
  for (let table of [ 'acmd', 'cmd' ])
    for (let channel of tables[ table ])
      if (named.has(channel) == 0)
        errors.push("'" + channel + "' is a channel " +
                    ((table == 'acmd') ? 'onAcmd' : 'onCmdCh') +
                    ' dispatches, but no call site in js/ or ext/ names it (js/main.mjs)')
  // The broadcast half: a send with no listener is a message nobody hears, and
  // a listener with no send is a handler that never fires. Both are silent --
  // the renderer has no error for a channel it never subscribed to.
  for (let [ channel, where ] of sent)
    if (heard.has(channel) == 0)
      errors.push("'" + channel + "' is broadcast to the renderer at " + where.join(', ') +
                  ' but no Tron.on in js/ or ext/ listens for it')
  for (let channel of heard)
    if (sent.has(channel) == 0)
      errors.push("'" + channel + "' is listened for with Tron.on but nothing in js/ or ext/ " +
                  'broadcasts it with webContents.send')
  return errors
}

function main
() {
  let errors, root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  try {
    errors = check(root)
  }
  catch (e) {
    console.error('tron-channels: ' + e.message)
    return 1
  }
  if (errors.length == 0)
    return 0
  errors.forEach(e => console.error('tron-channels: ' + e))
  return 1
}

if (process.argv[1] && (Path.resolve(process.argv[1]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
