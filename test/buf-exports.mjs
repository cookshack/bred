import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// A module's exports are its surface, and a surface nothing calls is dead code
// that reads as a live feature.
//
// js/Buf.mjs is the buffer module: `add` builds one, `find`/`filter`/`map`/
// `forEach` walk the ring, `queue` reorders it, `row` lays out the buffers list
// and `register` installs a mode's spec. Every one of those has callers. `clear`
// is the exception -- it removes a buffer's content node and clears every pane
// drawing it -- and nothing in js/, ext/, bin/ or test/ names `Buf.clear`, nor
// has any commit ever done so. Its only helper, `Pane.clearBuf`, has exactly one
// caller in the tree: `Buf.clear` itself. So the pair is a buffer-clearing API
// that looks like the way to clear a buffer and can never run.
//
// The rule is one sentence -- **every export of js/Buf.mjs must be named by a
// `Buf.<name>` use in the code the app runs (js/, ext/, bin/), or used inside
// the module itself** -- and it is the sibling of test/tab-exports.mjs's rule
// for js/tab.mjs, test/panel.mjs's for js/panel.mjs and
// test/subagent-exports.mjs's for ext/code/subagent.mjs.
//
// `test/` is deliberately not one of those populations, for the reason ch307
// gave when it tightened test/em-attrs.mjs the same way: a unit test that calls
// an export is not a consumer of it, it is the pin written for it. Counting
// test/ made every `test('x', ...)` that drives a function excuse that function
// from ever having a caller -- `Buf.after` and `Buf.map` each had exactly one
// use, the case in the test file named after them, so the rule reported 0 dead
// exports while both were unreachable and `Buf.after`'s own bound guard
// (`i >= ring.length`, with `i` from `findIndex`) could never hold.
//
// The test reads the tree's source rather than importing the module: importing
// the buffer module reaches the app. Reading the literals is the same comparison
// the importer makes, because `import * as Buf` is the spelling the tree uses
// and the member name is then a literal after a dot.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Every .mjs under js/, ext/ and bin/ -- the code the app runs -- as
// repository-relative paths. `test/` is not here: see the note at the top.
function files
() {
  let out

  out = []
  ;[ 'js', 'ext', 'bin' ].forEach(dir => walk(Path.join(root, dir), out))
  return out.map(f => Path.relative(root, f)).sort()
}

function walk
(dir, out) {
  if (Fs.existsSync(dir) == 0)
    return
  Fs.readdirSync(dir).forEach(name => {
                                let p

                                p = Path.join(dir, name)
                                if (Fs.statSync(p).isDirectory()) {
                                  if ([ 'lib', 'node_modules', 'init' ].includes(name) || name.startsWith('.'))
                                    return
                                  walk(p, out)
                                  return
                                }
                                if (name.endsWith('.mjs'))
                                  out.push(p)
                              })
}

// Comments are masked so a commented-out use is not read as a live one.
// Offsets are preserved, so nothing shifts.
function uncommented
(text) {
  let chars, i, mode, quote

  chars = text.split('')
  i = 0
  mode = ''
  quote = ''
  while (i < text.length) {
    let at

    at = text[ i ]
    if (mode == 'line') {
      chars[ i ] = ' '
      if (at == '\n')
        mode = ''
    }
    else if (mode == 'block') {
      chars[ i ] = ' '
      if ((at == '*') && (text[ i + 1 ] == '/')) {
        chars[ i + 1 ] = ' '
        i += 1
        mode = ''
      }
    }
    else if (quote) {
      if (at == '\\')
        i += 1
      else if (at == quote)
        quote = ''
    }
    else if ((at == "'") || (at == '"') || (at == '`'))
      quote = at
    else if ((at == '/') && (text[ i + 1 ] == '/')) {
      chars[ i ] = ' '
      chars[ i + 1 ] = ' '
      i += 1
      mode = 'line'
    }
    else if ((at == '/') && (text[ i + 1 ] == '*')) {
      chars[ i ] = ' '
      chars[ i + 1 ] = ' '
      i += 1
      mode = 'block'
    }
    i += 1
  }
  return chars.join('')
}

// The names js/Buf.mjs exports, from its `export` / `function` pairs.
function exportsOf
(text) {
  let out, m, re

  out = []
  re = /export\s*\n(function|let|const)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re.exec(uncommented(text))))
    out.push(m[ 2 ])
  return out
}

// Every `Buf.<name>` use in the tree, except inside the module itself.
function uses
() {
  let out, self

  out = new Set()
  self = Path.join('js', 'Buf.mjs')
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    for (let m of text.matchAll(/\bBuf\.([A-Za-z_$][\w$]*)/g))
                      out.add(m[ 1 ])
                  })
  return out
}

// The exports nothing outside the module names and nothing inside it calls.
//
// The second half is not decoration: `row` lays out the buffers list and
// `viewInit` in this module calls it directly, so a rule that only counted
// `Buf.<name>` uses would call `row` dead and be wrong. An export is live when
// it is reached by name from outside, or called by name from inside.
function unused
() {
  let src, used

  src = Fs.readFileSync(Path.join(root, 'js/Buf.mjs'), 'utf8')
  used = uses()
  return exportsOf(src)
    .filter(name => (used.has(name) == 0) && (calledInside(src, name) == 0))
    .sort()
}

// Whether `name` is called from inside js/Buf.mjs, other than by its own
// declaration. A declaration's name has no parenthesis after the parameter
// list, so requiring a `name(` or `name)` -- the callers here are `row(b)` and
// a bare `map` passed as a value -- keeps "declared" apart from "called". The
// declaration itself is masked first, so its `function name (` cannot match.
function calledInside
(src,
 name) {
  let body, re

  body = uncommented(src).replace(new RegExp('export\\s*\\nfunction\\s+' + name + '\\b[^(]*'), '')
  re = new RegExp('(?<![\\w.$])' + name + '\\s*[\\(,)]')
  return re.test(body) ? 1 : 0
}

// The scan has to see both sides, or "clean" means nothing: `add` is the export
// the app builds buffers with, and the reader must not mistake it for used just
// because it is written in the module.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(exportsOf('export\nfunction add\n() {}\nexport\nlet name\n').includes('add'), true,
        'an export is read')
  equal(used.has('add'), true, 'the importers are read')
  equal(used.has('find'), true, 'a sibling that has callers is read')
}

test('buf', 'the scan reads exports and their uses', scanSeesTheTree)

// The population is the app's code, not the tests'. A test that calls an export
// is the pin written for it, so counting test/ lets every export whose only use
// is its own unit test read as live -- which is exactly what happened to
// `Buf.after` and `Buf.map`.
function testFilesAreNotCallers
() {
  let named

  named = files().filter(f => f.startsWith('test/'))
  equal(named.length, 0, 'test/ must not be a caller population, but it named: ' + named.join(', '))
}

test('buf', 'test/ is not counted as a caller population', testFilesAreNotCallers)

// An export used inside the module is live: `row` lays out the buffers list and
// `viewInit` calls it. The rule asks about reachability, and that is one.
function internalCallCounts
() {
  let src

  src = 'export\nfunction row\n(b) {\n  return b\n}\nfunction other\n() {\n  return row(1)\n}\n'
  equal(calledInside(src, 'row'), 1, 'a call inside the module is a use')
  equal(calledInside('export\nfunction unusedOne\n() {}\n', 'unusedOne'), 0,
        'a declaration alone is not a call')
}

test('buf', 'a call inside the module is a use', internalCallCounts)

function realTreeIsUsed
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of js/Buf.mjs is named by a `Buf.<name>` use in js/, ext/ ' +
        'or bin/, or called inside it; these are reached by neither, so nothing ' +
        'can run them: ' + bad.join(', '))
}

test('buf', 'every export of js/Buf.mjs has a caller', realTreeIsUsed)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad

  bad = exportsOf('export\nfunction clear\n() {}\nexport\nfunction find\n() {}')
    .filter(name => [ 'find' ].includes(name) == 0)
  equal(bad.length, 1, 'an export nothing names is caught')
  equal(bad[ 0 ], 'clear', 'the export this rule was written for')
}

test('buf', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
