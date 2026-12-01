#!/usr/bin/env node

// A `Tron.acmd` call returns a promise, and a `profile.*` command rejects when
// its handler throws or when the profile db cannot be written. A call whose
// promise nobody handles reaches the window as an unhandled rejection: nothing
// is said, and the thing the caller asked for -- a saved prompt, a saved search,
// a suggestion list -- is silently missing.
//
// That shape has been fixed one call site at a time: ch82 for the prompt save
// (js/hist.mjs), ch84 for the Recent dir (js/recent.mjs), and th28 for
// ext/query's search history save and suggest read. Nothing saw the class, so
// the next one was silent too. This is the check that sees it.
//
// The rule, in one sentence: **a `Tron.acmd` call on a `profile.*` channel is
// either awaited or returned at the call site, or the expression carries a
// rejection handler** -- a `.catch(...)`, or a two-argument `.then(...)`.
//
// The scope is `profile.` and not every `Tron.acmd` call, deliberately. The
// other callers fire and forget on purpose and have no rejection to report:
// `hover.on`/`hover.off`/`browse.pass` drive the pointer and the page (a stale
// keystroke losing its promise is the point), `code.close`/`log` are teardown
// and diagnostics, and `js/tron.mjs`'s `acmd` is the bridge itself. A rule that
// flagged those would be turned off on its first run; this one names the
// channel whose failure a reader needs to hear about.
//
// This is a `check`, not a `hunt`: its deliverable is "still zero". It files
// nothing when it passes. See doc/Loop-workers.md's "hunt versus check".

import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

import { argsOf, closeOf, collect, scanTextOf } from './check-tron-callbacks.mjs'

// The call-site scan, the bracket helpers and the file walk are the same ones
// bin/check-tron-callbacks.mjs uses; a second copy would drift.
export { collect } from './check-tron-callbacks.mjs'

let scope

scope = 'profile.'

// The name inside a quoted string literal, or '' when the argument is not one
// (a channel built at run time cannot be scoped from the source).
function literal
(src) {
  let m

  m = /^'([^']*)'$/.exec(src)
  if (m)
    return m[1]
  m = /^"([^"]*)"$/.exec(src)
  if (m)
    return m[1]
  return ''
}

// The `.name(...)` links applied to the call at `start`, in chain order, as
// `{ name, open }` where `open` is the index of the link's `(`. A link that is
// nested inside a callback is skipped because the walk jumps the whole call.
function linksAt
(body, start) {
  let out, open, close

  out = []
  open = body.indexOf('(', start)
  if (open < 0)
    return out
  close = closeOf(body, open)
  if (close < 0)
    return out

  while (1) {
    let m

    m = /^\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(body.slice(close))
    if (m == undefined)
      return out
    open = close + m[ 0 ].length - 1
    out.push({ name: m[ 1 ], open })
    close = closeOf(body, open)
    if (close < 0)
      return out
  }
}

// Whether the call is awaited or returned where it is made. A promise assigned
// to a name and awaited later is outside this rule: the check reads the call's
// own expression, which is the place a reader looking at the call sees.
function awaitedAt
(body, start) {
  return /(?:^|[^\w$.])(?:await|return)\s*$/.test(body.slice(0, start)) ? 1 : 0
}

function handled
(body, start) {
  let links

  if (awaitedAt(body, start))
    return 1
  links = linksAt(body, start)
  return links.some(l => (l.name == 'catch') ||
                         ((l.name == 'then') && (argsOf(body, l.open).length >= 2))) ? 1 : 0
}

// The unhandled profile promises in `text`, as `{ line, channel }` in source
// order, where `line` is the line of the call itself.
export
function scanText
(text) {
  let out, body, re, m

  out = []
  body = scanTextOf(text)
  re = /\bTron\s*\.\s*acmd\s*\(/g
  while ((m = re.exec(body))) {
    let args, channel

    args = argsOf(text, m.index + m[ 0 ].length - 1)
    if (args.length == 0)
      continue
    channel = literal(text.slice(args[ 0 ].start, args[ 0 ].end).trim())
    if (channel.startsWith(scope) == 0)
      continue
    if (handled(body, m.index))
      continue
    out.push({ line: body.slice(0, m.index).split('\n').length,
               channel })
  }
  return out
}

// The unhandled calls, as one line each, naming the file, the line and the
// channel.
export
function check
(root) {
  let errors

  errors = []
  for (let file of collect(root))
    for (let hit of scanText(Fs.readFileSync(Path.join(root, file), 'utf8')))
      errors.push(file + ':' + hit.line + ': Tron.acmd(' + hit.channel +
                 ') drops its rejection; await it or handle it with .catch or a second .then argument')

  return errors
}

function main
() {
  let errors, root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  errors = check(root)
  if (errors.length == 0)
    return 0
  errors.forEach(e => console.error('tron-promises: ' + e))
  return 1
}

if (process.argv[ 1 ] && (Path.resolve(process.argv[ 1 ]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
