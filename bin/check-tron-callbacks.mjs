#!/usr/bin/env node

// A `Tron.cmd`/`Tron.cmd1` callback receives `(err, data)` on success but
// `(err)` alone on failure, because the reject path in `js/tron.mjs` does
// `cb(err)`. So a callback that branches on its payload before it has looked at
// `err` dereferences `undefined` on exactly the path that was written to report
// the failure, and the report is a TypeError instead:
//
//   js/bred.mjs  Tron.cmd('init.load', [], (err, data) => {
//                  if (data.exist == 0)   <- TypeError on a failed load
//                  ...
//                  else if (err)
//                    Mess.yell('Error loading init: ' + err.message)
//
// `Tron.on` is not this rule's: it always calls `cb(d.err, d)`, so its payload is
// present on the failure path and a listener may test it first.
//
// The rule is deliberately narrow, the way bin/check-dispatch.mjs's is: **a
// `Tron.cmd` callback must test `err` before it tests a member of its payload**.
// It reads the `if`/`while` conditions in the callback, in source order, and
// reports the first that mentions the payload rather than err. `data?.exist` is
// guarded and is not reported. A payload read in a plain statement is not
// reported either: that is the same shape of crash, but it is not a branch on
// the payload, and a check that called every read a test would file the debug
// `d({ data })` calls the tree keeps on purpose. (One live instance of that
// shape is js/dir-ops.mjs's `file.ln` callback.)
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

// `text` with string contents blanked to spaces, quotes and newlines kept, so a
// message that happens to name a parameter is not a reference to it and offsets
// still match the original.
export
function stringsOut
(text) {
  let out, i, quote

  out = text.split('')
  i = 0
  quote = ''
  while (i < text.length) {
    let ch

    ch = text[ i ]
    if (quote) {
      if (ch == '\\') {
        if ((text[ i + 1 ] == '\n') == 0)
          out[ i + 1 ] = ' '
        i += 2
        continue
      }
      if (ch == quote) {
        quote = ''
        i += 1
        continue
      }
      if ((ch == '\n') == 0)
        out[ i ] = ' '
      i += 1
      continue
    }
    if ((ch == "'") || (ch == '"') || (ch == '`')) {
      quote = ch
      i += 1
      continue
    }
    i += 1
  }
  return out.join('')
}

// The text the scan reads: comments and string contents blanked, same length.
export
function scanTextOf
(text) {
  return stringsOut(commentsOut(text))
}

// The end index (exclusive) of the bracket group that starts at `open`. `-1`
// when it never closes.
export
function closeOf
(text, open) {
  let i, depth, quote

  i = open
  depth = 0
  quote = ''
  while (i < text.length) {
    let ch

    ch = text[ i ]
    if (quote) {
      if (ch == '\\')
        i += 1
      else if (ch == quote)
        quote = ''
    }
    else if ((ch == "'") || (ch == '"') || (ch == '`'))
      quote = ch
    else if ('([{'.includes(ch))
      depth += 1
    else if (')]}'.includes(ch)) {
      depth -= 1
      if (depth == 0)
        return i + 1
    }
    i += 1
  }
  return -1
}

// The top-level arguments of the list that starts at `open`, as index spans.
export
function argsOf
(text, open) {
  let out, i, end, depth, quote, start

  out = []
  end = closeOf(text, open)
  if (end < 0)
    return out
  i = open + 1
  depth = 0
  quote = ''
  start = i
  while (i < (end - 1)) {
    let ch

    ch = text[ i ]
    if (quote) {
      if (ch == '\\')
        i += 1
      else if (ch == quote)
        quote = ''
    }
    else if ((ch == "'") || (ch == '"') || (ch == '`'))
      quote = ch
    else if ('([{'.includes(ch))
      depth += 1
    else if (')]}'.includes(ch))
      depth -= 1
    else if ((ch == ',') && (depth == 0)) {
      out.push({ start, end: i })
      start = i + 1
    }
    i += 1
  }
  out.push({ start, end: end - 1 })
  return out.filter(a => text.slice(a.start, a.end).trim().length > 0)
}

// The callback of a `Tron.cmd`/`Tron.cmd1` call, when it names both err and a
// payload: `{ name, command, err, payload, start, end }`, with `start`/`end`
// spanning the callback body and `command` the first argument's source.
function callbackOf
(text, body, m) {
  let open, args, cb, last, lead, head

  open = m.index + m[ 0 ].length - 1
  args = argsOf(body, open)
  if (args.length < 2)
    return
  last = args[ args.length - 1 ]
  cb = body.slice(last.start, last.end)
  lead = cb.length - cb.trimStart().length
  head = cb.slice(lead).match(/^\(\s*([A-Za-z_$][\w$]*)\s*,\s*([A-Za-z_$][\w$]*)\s*\)\s*=>/)
  if (head == undefined)
    return
  return { name: 'Tron.' + m[ 1 ],
           command: text.slice(args[ 0 ].start, args[ 0 ].end).trim(),
           err: head[ 1 ],
           payload: head[ 2 ],
           start: last.start + lead + head[ 0 ].length,
           end: last.end }
}

// Every `Tron.cmd`/`Tron.cmd1` call in `text` whose callback names both err and
// a payload, in source order.
export
function callbacksOf
(text) {
  let out, body, re, m

  out = []
  body = scanTextOf(text)
  re = /\bTron\s*\.\s*(cmd1?)\s*\(/g
  while ((m = re.exec(body))) {
    let cb

    cb = callbackOf(text, body, m)
    if (cb)
      out.push(cb)
  }
  return out
}

// Is `name` dereferenced at `i` in `text`? `name.x` and `name[ i ]` are reads
// that throw; `name?.x` is guarded and `{ name }`/`f(name)` pass it along.
function readAt
(text, i, name) {
  let rest

  rest = text.slice(i + name.length)
  if (/^\s*\?\./.test(rest))
    return 0
  return (/^\s*(\.|\[)/.test(rest)) ? 1 : 0
}

// The `if (...)`/`while (...)` conditions in `text`, as `{ start, end, cond }`.
export
function conditionsOf
(text) {
  let out, re, m

  out = []
  re = /\b(if|while)\s*\(/g
  while ((m = re.exec(text))) {
    let open, end

    open = m.index + m[ 0 ].length - 1
    end = closeOf(text, open)
    if (end < 0)
      continue
    out.push({ start: m.index, end, cond: text.slice(open + 1, end - 1) })
  }
  return out
}

// The spans of `Tron.*` calls nested in a callback, so a condition inside
// another callback is not read against this one's parameters.
function nestedSpans
(text, from, to) {
  let out, re, m

  out = []
  re = /\bTron\s*\.\s*(cmd1?|on)\s*\(/g
  while ((m = re.exec(text))) {
    let open, end

    if ((m.index <= from) || (m.index >= to))
      continue
    open = m.index + m[ 0 ].length - 1
    end = closeOf(text, open)
    out.push({ start: m.index, end: (end < 0) ? to : end })
  }
  return out
}

// Where a condition first mentions `name`, or `-1`.
function mentionAt
(cond, name) {
  return cond.search(new RegExp('(?<![\\w$.])' + name + '\\b'))
}

// Where a condition first dereferences `name`, or `-1`.
function payloadAt
(cond, name) {
  let pm, hit

  pm = new RegExp('(?<![\\w$?.])' + name + '\\b', 'g')
  while ((hit = pm.exec(cond)))
    if (readAt(cond, hit.index, name))
      return hit.index

  return -1
}

// The first condition in the callback that tests its payload rather than err,
// or `undefined`. The first condition that mentions either decides: a later
// payload test is guarded by an earlier `if (err)`, whether that branch returns
// or falls through to an explicitly guarded `data &&`. A check that read each
// condition on its own would file every `if (err) ... else if (data.x)` in the
// tree.
export
function offending
(text, cb) {
  let body, spans, conds, k

  body = scanTextOf(text)
  spans = nestedSpans(text, cb.start, cb.end)
  conds = conditionsOf(body).filter(c => ((c.start >= cb.start) && (c.start < cb.end) &&
                                          spans.every(s => (c.start < s.start) || (c.start >= s.end))))
  for (k = 0; k < conds.length; k += 1) {
    let payAt, errAt

    payAt = payloadAt(conds[ k ].cond, cb.payload)
    errAt = mentionAt(conds[ k ].cond, cb.err)
    if ((payAt < 0) && (errAt < 0))
      continue
    if (errAt >= 0)
      return undefined
    return conds[ k ]
  }
  return undefined
}

// The offending callbacks in `text`, as `{ line, name, command, condition }`,
// where `line` is the line of the payload test itself: that is where a reader
// has to look, not the call's first line.
export
function scanText
(text) {
  let out, body

  out = []
  body = scanTextOf(text)
  for (let cb of callbacksOf(text)) {
    let cond

    cond = offending(text, cb)
    if (cond == undefined)
      continue
    out.push({ line: body.slice(0, cond.start).split('\n').length,
               name: cb.name,
               command: cb.command,
               condition: cond.cond.replace(/\s+/g, ' ').trim() })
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

// The offending callbacks, as one line each, naming the file, the line, the
// command and the condition, so a reader can see what was dereferenced.
export
function check
(root) {
  let errors

  errors = []
  for (let file of collect(root))
    for (let hit of scanText(Fs.readFileSync(Path.join(root, file), 'utf8')))
      errors.push(file + ':' + hit.line + ': ' + hit.name + ' callback for ' + hit.command +
                  ' reads its payload before it tests err: ' + hit.condition)

  return errors
}

function main
() {
  let errors, root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  errors = check(root)
  if (errors.length == 0)
    return 0
  errors.forEach(e => console.error('tron-callbacks: ' + e))
  return 1
}

if (process.argv[1] && (Path.resolve(process.argv[1]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
