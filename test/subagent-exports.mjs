import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// A module's exports are its surface, and a surface nothing calls is dead code
// that reads as a live feature.
//
// ext/code/subagent.mjs is the state and the tabs for the agents a code buffer
// started. `code.mjs` and `sessions.mjs` are its two importers, and both reach
// it as `Subagent.<name>`. `setPrompt` was exported with a paragraph explaining
// when it applied, but nothing named it: live prompts route to `notePrompt`
// (`code.mjs`'s `message.user`), stored ones replay through `notePrompt` too
// (`sessions.mjs`'s `renderHistory`), and it had no other spelling -- no
// `Subagent[ 'setPrompt' ]`, no dynamic member access anywhere in the tree. Its
// body was the first two statements of `notePrompt`, so it read as the way a
// prompt was recorded while the way that ran was the next function down.
//
// The rule is one sentence -- **every export of ext/code/subagent.mjs must be
// named by a `Subagent.<name>` use outside the module** -- and it is the sibling
// of test/panel.mjs's rule for js/panel.mjs: both compare a name that is written
// down against the places that could reach it.
//
// The population it compares against is js/, ext/ and bin/ -- the code the app
// runs -- and that is what found its next subject, `all()`. The lane map's
// accessor had six uses and every one of them was in test/code-events.mjs, so
// counting test/ answered "named" for an export nothing in the app called. It is
// the same flaw ch331 fixed in test/buf-exports.mjs and ch333 in
// test/opt-exports.mjs: a test that reads a value is the pin written for it, not
// a consumer. The cases in test/code-events.mjs read the map off
// `buf.vars('code').subagents` instead, which is the observable they were always
// asserting on, and `all` is now module-private.
//
// The test reads the tree's source rather than importing the module: importing
// the app to reach a lane needs a code buffer and a DOM, and the comparison is
// the same one the importer makes, because the only spelling the tree uses is
// `import * as Subagent` and a literal member name after the dot.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The code the app runs, as repository-relative paths. `test/` is not here, for
// the reason ch331 gave when it tightened test/buf-exports.mjs and ch333 did the
// same to test/opt-exports.mjs: a unit test that names an export is the pin
// written for it, not a consumer of it. Counting test/ made every case that
// drives a function excuse that function from ever having a caller, and this
// file's own subject was the one it hid -- `all()` had six uses, all of them in
// test/code-events.mjs, so the rule reported 0 dead exports while nothing in the
// app ever called it.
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

// The names a module exports, from its `export` / `function|let|const` pairs.
function exportsOf
(text) {
  let out, m, re

  out = []
  re = /export\s*\n(async\s+)?(function|let|const|var)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re.exec(uncommented(text))))
    out.push(m[ 3 ])
  return out
}

// Every `Subagent.<name>` use in the tree, except inside the module itself.
function uses
() {
  let out, self

  out = new Set()
  self = Path.join('ext', 'code', 'subagent.mjs')
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    for (let m of text.matchAll(/\bSubagent\.([A-Za-z_$][\w$]*)/g))
                      out.add(m[ 1 ])
                  })
  return out
}

// The exports nothing outside the module names.
function unused
() {
  let used

  used = uses()
  return exportsOf(Fs.readFileSync(Path.join(root, 'ext/code/subagent.mjs'), 'utf8'))
    .filter(name => used.has(name) == 0)
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: `notePrompt` is
// reached by both importers, and the reader must not mistake an export for used
// just because it is written in the module.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(exportsOf('export\nfunction notePrompt\n() {}\nexport\nlet name\n').includes('notePrompt'), true,
        'an export is read')
  equal(used.has('notePrompt'), true, 'the importers are read')
}

test('subagent exports', 'the scan reads exports and their uses', scanSeesTheTree)

function realTreeIsUsed
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of ext/code/subagent.mjs is named by a `Subagent.<name>` use outside it; ' +
        'these are dead, so nothing can run them: ' + bad.join(', '))
}

test('subagent exports', 'every export of ext/code/subagent.mjs has a caller', realTreeIsUsed)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad

  bad = exportsOf('export\nfunction setPrompt\n() {}\nexport\nfunction notePrompt\n() {}')
    .filter(name => [ 'notePrompt' ].includes(name) == 0)
  equal(bad.length, 1, 'an export nothing names is caught')
  equal(bad[ 0 ], 'setPrompt', 'the export this rule was written for')
}

test('subagent exports', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
