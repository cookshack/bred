import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A module's exports are its surface, and a surface nothing outside can reach is
// dead code that reads as a live feature.
//
// js/wode-view.mjs is the CodeMirror view layer: ten exports, and two of them --
// `vonFocus` and `voffFocus` -- are named by nothing outside the module. Both
// are real functions the module needs: `_viewInit`'s handler block registers the
// focus callback and takes the previous one back out
//
//     if (view.ev_onFocus)
//       voffFocus(view, view.ev_onFocus)
//     view.ev_onFocus = vonFocus(view, onFocus)
//
// so the fix is the `export` word, not the functions. That is the shape
// test/module-exports.mjs's header already recorded for this module, in the
// paragraph explaining why it left js/wode-view.mjs out of its list: the reason
// it gives is that `voffFocus` is live through the module's own `init`, which is
// true of the function and not of the export. This file is that rule applied
// properly, so the next one is caught rather than measured by hand.
//
// The rule is one sentence -- **every export of js/wode-view.mjs must be named
// by a `WodeView.<name>` use outside the module** -- and it is the sibling of
// test/wode-exports.mjs's rule for js/wode.mjs. js/wode.mjs needed two aliases
// (`Wode` and the `Backend` assignment in js/ed.mjs); this module has one.
// `js/wode.mjs` re-exports four of its ten names (`viewInit`, `viewCopy`,
// `viewReopen`, `revertV`), and that block is a second road into the same
// functions rather than a use of them, so it is deliberately not evidence: the
// re-exported functions are reached as `WodeView.<name>` in the pane tests and
// in js/wode.mjs's own `viewInit` wiring, and the four dead-or-not question is
// settled on those.
//
// The population is js/, ext/, bin/ *and* test/, for the reason
// test/wode-exports.mjs and test/code-ui-exports.mjs give: a seam exported on
// purpose is read by the suite that drives it (`WodeView.init`, `loadContent`
// and `copy` are named in test/wode-view.mjs and test/wode-view-e2e.mjs), and
// this rule is about an export read by nobody anywhere.
//
// The test reads the tree's source rather than importing the module: importing
// js/wode-view.mjs pulls a CodeMirror backend and needs a DOM, and the
// comparison is the one the importer makes anyway, because the tree spells it
// `import * as WodeView` with a literal member name after the dot.

let root, tests, self

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

self = Path.join('js', 'wode-view.mjs')

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The code the app runs, plus test/.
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

// The names a module exports, from both spellings: a declaration under an
// `export` line, and an `export { a as b }` block. js/wode-view.mjs uses the
// first for all ten today, but a block appended to it would be a surface the
// reader missed, so both are read.
function exportsOf
(text) {
  let out, m, re

  out = []
  text = uncommented(text)
  re = /export\s*\n(async\s+)?(function|let|const|var|class)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re.exec(text)))
    out.push(m[ 3 ])
  for (let b of text.matchAll(/export\s*\{([^}]*)\}/g))
    for (let part of b[ 1 ].split(','))
      if (part.trim().length > 0)
        out.push(part.trim().split(/\s+as\s+/).pop().trim())
  return out.filter(n => /^[A-Za-z_$][\w$]*$/.test(n))
}

// Every `WodeView.<name>`, `WodeView?.<name>` and `WodeView[ 'name' ]` use in
// the tree, except inside the module itself.
function uses
() {
  let out

  out = new Set()
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    for (let m of text.matchAll(/\bWodeView\s*\??\.\s*([A-Za-z_$][\w$]*)/g))
                      out.add(m[ 1 ])
                    for (let m of text.matchAll(/\bWodeView\s*\[\s*'([A-Za-z_$][\w$]*)'\s*\]/g))
                      out.add(m[ 1 ])
                  })
  return out
}

// The exports nothing outside the module names.
function unused
() {
  let used

  used = uses()
  return exportsOf(Fs.readFileSync(Path.join(root, self), 'utf8'))
    .filter(name => used.has(name) == 0)
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: `revertV` is reached
// from test/wode-view-e2e.mjs, and `decorate` is not an export of this module at
// all, so the reader must neither miss a use nor invent one.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(exportsOf('export\nfunction init\n() {}\nexport { a as b } from \'./x.mjs\'')
    .sort().join(','), 'b,init', 'an export list and a re-export block are read')
  equal(used.has('revertV'), true, 'the test that drives revertV is read')
  equal(used.has('vonChange'), true, 'the sibling callback the module registers is read')
}

test('wode view exports', 'the scan reads exports and their uses', scanSeesTheTree)

// A dynamic member access is a use too: `WodeView[ 'init' ]` would reach an
// export without a dot. The tree has none today, and this says so.
function noDynamicAccess
() {
  let found

  found = []
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    if (/\bWodeView\s*\[/.test(text))
                      found.push(file)
                  })
  equal(found.join(', '), '', 'js/wode-view.mjs is reached only by a literal member name: ' + found.join(', '))
}

test('wode view exports', 'no dynamic member access reaches js/wode-view.mjs', noDynamicAccess)

function eachExportHasAReader
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of js/wode-view.mjs is named by a `WodeView.<name>` use outside it; ' +
        'these are dead, so nothing can run them: ' + bad.join(', '))
}

test('wode view exports', 'every export of js/wode-view.mjs has a reader outside it', eachExportHasAReader)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad, names

  names = exportsOf('export\nfunction init\n() {}\nexport\nfunction vonFocus\n() {}\n' +
                    'export\nfunction voffFocus\n() {}\n')
  bad = names.filter(name => [ 'init' ].includes(name) == 0)
  equal(bad.length, 2, 'the exports nothing names are caught')
  equal(bad.sort().join(','), 'voffFocus,vonFocus', 'the exports this rule was written for')
}

test('wode view exports', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
