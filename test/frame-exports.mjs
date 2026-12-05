import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// A module's exports are its surface, and a surface nothing calls is dead code
// that reads as a live feature.
//
// js/frame.mjs builds and tracks a frame: its tab, its separator and its panes.
// `init`, `add`, `current`, `find` and `updateSepVisibility` are all called from
// elsewhere in the tree. `forEach` was not, and it is the sibling of `find`: the
// same walk of `Tab.current().frames` with a callback instead of a predicate, so
// a reader reaches for it when they want every frame.
//
// It is not a long-standing vacancy that a caller might still arrive for. It was
// reached by exactly one place, `Pane.clearBuf`, whose body was
// `Frame.forEach(frame => frame.panes.forEach(...))`; ch310 (10915d8c) deleted
// `Pane.clearBuf` together with `Buf.clear`, leaving the export with no caller at
// all. Compare `Tab.forEach`, the same walk one level up, which has eight call
// sites.
//
// The rule is one sentence -- **every export of js/frame.mjs must be named by a
// `Frame.<name>` use outside the module** -- and it is the sibling of
// test/tab-exports.mjs's rule for js/tab.mjs, test/buf-exports.mjs's for
// js/Buf.mjs, test/panel.mjs's for js/panel.mjs and test/subagent-exports.mjs's
// for ext/code/subagent.mjs.
//
// The test reads the tree's source rather than importing the module: importing a
// frame needs the app. Reading the literals is the same comparison the importer
// makes, because `import * as Frame` is the spelling the tree uses and the member
// name is then a literal after a dot.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(new URL(import.meta.url).pathname), '..')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Every .mjs under js/, ext/, bin/ and test/, as repository-relative paths.
function files
() {
  let out

  out = []
  ;[ 'js', 'ext', 'bin', 'test' ].forEach(dir => walk(Path.join(root, dir), out))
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

// The names js/frame.mjs exports, from its `export` / `function` pairs.
function exportsOf
(text) {
  let out, m, re

  out = []
  re = /export\s*\n(function|let|const)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re.exec(uncommented(text))))
    out.push(m[ 2 ])
  return out
}

// Every `Frame.<name>` use in the tree, except inside the module itself.
function uses
() {
  let out, self

  out = new Set()
  self = Path.join('js', 'frame.mjs')
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    for (let m of text.matchAll(/\bFrame\.([A-Za-z_$][\w$]*)/g))
                      out.add(m[ 1 ])
                  })
  return out
}

// The exports nothing outside the module names.
function unused
() {
  let used

  used = uses()
  return exportsOf(Fs.readFileSync(Path.join(root, 'js/frame.mjs'), 'utf8'))
    .filter(name => used.has(name) == 0)
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: `add` is the export
// every importer of the module names, and the reader must not mistake it for used
// just because it is written in the module.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(exportsOf('export\nfunction add\n() {}\nexport\nlet name\n').includes('add'), true,
        'an export is read')
  equal(used.has('add'), true, 'the importers are read')
  equal(used.has('current'), true, 'the sibling that has callers is read')
}

test('frame', 'the scan reads exports and their uses', scanSeesTheTree)

function realTreeIsUsed
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of js/frame.mjs is named by a `Frame.<name>` use outside it; ' +
        'these are dead, so nothing can run them: ' + bad.join(', '))
}

test('frame', 'every export of js/frame.mjs has a caller', realTreeIsUsed)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad

  bad = exportsOf('export\nfunction forEach\n() {}\nexport\nfunction current\n() {}')
    .filter(name => [ 'current' ].includes(name) == 0)
  equal(bad.length, 1, 'an export nothing names is caught')
  equal(bad[ 0 ], 'forEach', 'the export this rule was written for')
}

test('frame', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
