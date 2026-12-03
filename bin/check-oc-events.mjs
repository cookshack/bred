#!/usr/bin/env node

// Every `session.*` event type the vendored v2 client can send is either
// translated by ext/code/event.mjs or named in its ignored table.
//
// The rule is one sentence, and it exists because the module's own comment says a
// decided drop has to be named "so a decided drop stays distinguishable from an
// unhandled one" while nothing enforced it: `translate` answers an empty list for
// a type it does not know, bin/oc-conformance.mjs counts that as `dropped`, and a
// client upgrade that adds a session event changes nothing anybody runs. The
// event-union hunt that found c10-c12 compared the union against the cases by
// hand, in a note; this is that comparison as a guard, so the next one fails at
// the gate and names the type.
//
// Only `session.*` is judged. The union also carries pty, shell, tui, config and
// provider events, and those have no session for this UI to draw: naming them
// would grow the table without a decision behind each line. A session event is
// what the Code buffer exists to draw, so an undecided one is the row.
//
// This is a `check`, not a `hunt`: its deliverable is "still zero". It files
// nothing when it passes. See doc/Loop-workers.md's "hunt versus check".

import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A declaration whose body has `id: EventID` is an event, and the first `type:`
// in it is the discriminant. The order matters: an event's data can carry a
// `type` of its own (a form field does), and it comes after the envelope.
export
function eventTypes
(typesText) {
  let types

  types = []
  typesText.split('\nexport type ').forEach(chunk => {
                                              let m

                                              if (chunk.includes('id: EventID') == 0)
                                                return
                                              m = chunk.match(/type: "([a-z0-9.\-]+)";/)
                                              if (m)
                                                types.push(m[ 1 ])
                                            })
  return types
}

// The `case 'x':` labels of translate's switch, which is the only switch in the
// file. Line comments are stripped first, so a case quoted in prose is not read
// as handled -- the file discusses the types it drops in its comments.
export
function handledTypes
(eventText) {
  let names

  names = new Set()
  eventText.replace(/^\s*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .match(/case '([a-z0-9.\-]+)':/g)
    ?.forEach(c => names.add(c.slice(6, -2)))
  return names
}

// The names the ignored table explains. Read from the text rather than by
// importing `ignoredReason`, because the check has to answer for the tree it is
// pointed at (a test plants a scratch one), not for the module this process
// loaded. A value is a sentence, so the table ends at the first `}` outside a
// string; a reason has no quote in it and therefore no brace that can hide.
export
function ignoredTypes
(eventText) {
  let names, open, i, quote, end, block

  names = new Set()
  open = eventText.indexOf('ignored = {')
  if (open < 0)
    return names
  i = open + 'ignored = {'.length
  quote = 0
  end = eventText.length
  while (i < eventText.length) {
    let ch

    ch = eventText[ i ]
    if (quote) {
      if (ch == quote)
        quote = 0
    }
    else if ((ch == "'") || (ch == '"'))
      quote = ch
    else if (ch == '}') {
      end = i
      break
    }
    i += 1
  }
  block = eventText.slice(open + 'ignored = {'.length, end)
  Array.from(block.matchAll(/'([a-z][a-z0-9.\-]*)':/g)).forEach(m => names.add(m[ 1 ]))
  return names
}

function readText
(path) {
  try {
    return Fs.readFileSync(path, 'utf8')
  }
  catch {
    return undefined
  }
}

// A tree without the vendored client has nothing to compare: bin/postinstall
// copies it, and the check is not the thing that should report its absence. It
// is clean rather than loud so a checkout mid-install does not fail the build.
export
function check
(root) {
  let typesText, eventText, handled, ignored, out

  typesText = readText(Path.join(root, 'ext/code/lib/opencode/promise/generated/types.d.ts'))
  if (typesText == undefined)
    return []
  eventText = readText(Path.join(root, 'ext/code/event.mjs'))
  if (eventText == undefined)
    return [ 'ext/code/event.mjs: missing, so no session event can be translated' ]
  handled = handledTypes(eventText)
  ignored = ignoredTypes(eventText)
  out = []
  eventTypes(typesText).forEach(type => {
                                  if (type.startsWith('session.') == 0)
                                    return
                                  if (handled.has(type) || ignored.has(type))
                                    return
                                  out.push(type + ': ext/code/event.mjs neither translates it (a case in translate) nor names it in the ignored table')
                                })
  return out
}

function main
() {
  let errors, root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  errors = check(root)
  if (errors.length == 0)
    return 0
  errors.forEach(e => console.error('oc-events: ' + e))
  return 1
}

if (process.argv[1] && (Path.resolve(process.argv[1]) == Url.fileURLToPath(import.meta.url)))
  process.exit(main())
