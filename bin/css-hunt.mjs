// A hunt, not a check: its deliverable is queue rows, not a guard. The rule it
// implements is the one the plan's CSS hunt needs, because without a rule the
// first scan reported 231 "dead" classes of which most were text labels,
// element names and querySelector hooks.
//
// A class is DEAD when all of these hold:
//   1. it is written -- as the class argument of a DOM helper (not a text
//      label), or by Css.add/remove/toggle, or by classList.add/remove/toggle,
//   2. no stylesheet in css/ or ext/*/*.css defines a rule for it,
//   3. nothing reads it back as a hook (querySelector, closest, matches,
//      Css.has, classList.contains, or a dot-prefixed selector string) -- in
//      the code or in test/, which asserts on the markup a helper builds.
//
// Rule 3 is what makes `bred-surface` fine: it has no rule by design and is only
// a querySelector hook. Rule 1 is what makes the count honest: a naive scan
// counted `divCl('Buffer', …)`'s content argument too.
//
// A writer is not a reader, which is why Css.add/remove/toggle and
// classList.add/remove/toggle are in rule 1 and only Css.has/classList.contains
// are in rule 3. Counting `Css.add(el, 'x')` as a hook left two dead classes
// unreported: `search` on `#mini` (js/about.mjs adds and removes it around the
// describe-key search) and `bred-blur` on the editor cursors (js/wode-view.mjs
// removes it on focus, and nothing adds it back). Neither has a rule anywhere,
// so both do nothing.
//
// Run it with `node bin/css-hunt.mjs`. Findings are printed one per line as a
// queue-row shape; it files nothing.

import { execFileSync } from 'node:child_process'
import Fs from 'node:fs'
import Path from 'node:path'
import { fileURLToPath } from 'node:url'

let root

root = Path.join(Path.dirname(fileURLToPath(import.meta.url)), '..')

// The class argument's position per helper, from js/dom.mjs. Kept here rather
// than inferred, because inferring it is how the first scan went wrong.
let positions

positions = { div: 2,
              span: 2,
              divCl: 1,
              divIdCl: 2,
              divId: 3,
              img: 3,
              button: 2,
              create: 3 }

function files
(pattern) {
  return execFileSync('git', [ 'ls-files', pattern ], { cwd: root, encoding: 'utf8' })
    .split('\n').filter(f => f.length > 0)
}

function read
(file) {
  return Fs.readFileSync(Path.join(root, file), 'utf8')
}

// Split the top-level arguments of the call whose "(" is at `open`. A hand
// scanner rather than a regex, because a class argument can contain a nested
// call (`div(pad(b, 2))`) and a regex cannot balance it.
function argsOf
(src, open) {
  let depth, cur, out, quote, i

  depth = 0
  cur = ''
  out = []
  quote = 0
  i = open

  while (i < src.length) {
    let ch

    ch = src[ i ]
    if (quote) {
      cur += ch
      if ((ch == quote) && ((src[ i - 1 ] == '\\') == 0))
        quote = 0
      i += 1
      continue
    }
    if ((ch == "'") || (ch == '"') || (ch == '`')) {
      quote = ch
      cur += ch
      i += 1
      continue
    }
    if ('([{'.includes(ch)) {
      depth += 1
      if (depth == 1) {
        i += 1
        continue
      }
    }
    if (')]}'.includes(ch)) {
      depth -= 1
      if (depth == 0) {
        out.push(cur)
        return out
      }
    }
    if ((ch == ',') && (depth == 1)) {
      out.push(cur)
      cur = ''
      i += 1
      continue
    }
    cur += ch
    i += 1
  }

  return out
}

function classesDefined
() {
  let sels

  sels = new Set()
  files('css/*.css').concat(files('ext/*/*.css')).forEach(f => {
                                                            for (let m of read(f).matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g))
                                                              sels.add(m[ 1 ])
                                                          })
  return sels
}

// Classes the code reads back: those are hooks, not styles. A class the code
// only writes is written, not read -- `Css.add`/`classList.add` and their
// remove/toggle siblings belong to `classesWritten`, or a class nobody styles
// and nobody queries is called live by the very call that creates it.
//
// `test/` counts. A suite asserts on the markup a helper builds -- `querySelector
// ('.manpage-msg')`, `('.man-unknown')`, `('.assist-subagent-name')` -- so a scan
// of js/ and ext/ alone reports those as rows, and a filed row costs a worker a
// turn to learn the class is read. The rule is "nothing reads it back", and a
// test is something.
//
// A selector is also often held in an argument: ch98's `repaint` helper is
// called with `'.bred-welcome-recent-files'` and queries with a variable, so the
// literal `querySelector` call is one function away and the scan for it cannot
// see the class. A dot-prefixed string literal is a selector wherever it
// appears, so it names a class the code reads back. Left out, the hunt reported
// that class -- read by `repaint` at three call sites -- as dead, which is the
// false-row shape rule 3 exists for.
function classesHooked
(srcs) {
  let hooks

  hooks = new Set()
  srcs.forEach(src => {
                 for (let m of src.matchAll(/(?:querySelector(?:All)?|closest|matches)\(\s*['"`]([^'"`]+)/g))
                   for (let c of m[ 1 ].matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g))
                     hooks.add(c[ 1 ])
                 for (let m of src.matchAll(/classList\.contains\(\s*'([a-zA-Z][a-zA-Z0-9_-]*)'/g))
                   hooks.add(m[ 1 ])
                 for (let m of src.matchAll(/Css\.has\([^,]+,\s*'([a-zA-Z][a-zA-Z0-9_ -]*)'/g))
                   m[ 1 ].split(/\s+/).filter(Boolean).forEach(c => hooks.add(c))
                 for (let m of src.matchAll(/(['"`])(\.[a-zA-Z][^'"`\n]*)\1/g))
                   for (let c of m[ 2 ].matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g))
                     hooks.add(c[ 1 ])
               })
  return hooks
}

function classesWritten
(srcs) {
  let written

  written = new Map()
  srcs.forEach(src => {
                 for (let m of src.matchAll(/\b(divCl|divIdCl|divId|div|span|img|button|create)\(/g)) {
                   let args, arg, lit

                   args = argsOf(src, m.index + m[ 1 ].length)
                   arg = (args[ positions[ m[ 1 ] ] - 1 ] || '').trim()
                   // Only a plain string literal is a class list; anything else
                   // is computed and cannot be judged from the source.
                   lit = arg.match(/^['"]([a-zA-Z][a-zA-Z0-9_ -]*)['"]$/)
                   if (lit)
                     lit[ 1 ].split(/\s+/).filter(Boolean).forEach(c => written.set(c, (written.get(c) || 0) + 1))
                 }
                 // The literal must be the whole argument: `Css.add(el, 'bred-' + severity)`
                 // is computed, and reporting its prefix as a class is a false row.
                 for (let m of src.matchAll(/classList\.(?:add|remove|toggle)\(\s*'([a-zA-Z][a-zA-Z0-9_-]*)'\s*[,)]/g))
                   written.set(m[ 1 ], (written.get(m[ 1 ]) || 0) + 1)
                 for (let m of src.matchAll(/Css\.(?:add|remove|toggle)\(.*?,\s*'([a-zA-Z][a-zA-Z0-9_ -]*)'\s*[,)]/g))
                   m[ 1 ].split(/\s+/).filter(Boolean).forEach(c => written.set(c, (written.get(c) || 0) + 1))
               })
  return written
}

// A DOM sentinel: a class with no rule and no selector, whose only reader is a
// DOM relationship (`el.nextElementSibling`, or `frame.startMarker` used as an
// object key). It must stay, so a hunt that reports it files a false row. Named
// rather than detected: the usage is not a selector, so nothing mechanical
// distinguishes it from a class nobody reads.
let sentinels

sentinels = new Set([ 'startMarker' ])

// The rule, as a function so the test can pin it on a planted case.
// `opts.selectors` lets a test supply the stylesheet set instead of reading the
// tree, and `opts.tests` supplies what test/ reads back, so a planted case need
// not touch the filesystem.
export
function deadClasses
(srcs, opts) {
  let hooks, def, written

  def = (opts && opts.selectors) || classesDefined()
  hooks = classesHooked(srcs.concat((opts && opts.tests) || []))
  written = classesWritten(srcs)
  return [ ...written.keys() ].filter(c => (def.has(c) == 0) && (hooks.has(c) == 0) && (sentinels.has(c) == 0))
}

function hunt
() {
  let def, srcs, tests, written, dead

  srcs = files('js/*.mjs').concat(files('ext/*/*.mjs')).map(read)
  // The suite is a reader too: it asserts on the markup a helper builds, so a
  // class whose only reader is a test is read, not dead. Left out, the hunt
  // reported man-unknown, manpage-msg and assist-subagent-name, each of which
  // test/man-render.mjs, test/man-viewer.mjs or test/code-events.mjs queries.
  tests = files('test/*.mjs').map(read)
  def = classesDefined()
  written = classesWritten(srcs)
  // One path to the verdict: a scan that re-implements the rule is a scan that
  // can disagree with the test that pins it.
  dead = deadClasses(srcs, { selectors: def, tests })

  console.log('stylesheets  ' + files('css/*.css').concat(files('ext/*/*.css')).length)
  console.log('selectors    ' + def.size)
  console.log('written      ' + written.size)
  console.log('dead         ' + dead.length)
  console.log('')
  dead.forEach(c => console.log('row  ' + c + '  ' + written.get(c) + ' site(s)'))

  return dead.length
}

// Only when run as a script: the test imports `deadClasses` and must not trigger
// a scan of the whole tree.
if ((process.argv[ 1 ] || '').endsWith('css-hunt.mjs'))
  process.exit(hunt() > 0 ? 0 : 0)
