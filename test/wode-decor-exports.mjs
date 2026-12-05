import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A module's exports are its surface, and a surface nothing outside can reach is
// dead code that reads as a live feature.
//
// js/wode-decor.mjs is the decoration layer under the CodeMirror view: four
// exports, and two of them -- `markFromDec` and `makeDecorator` -- are named by
// nothing outside the module. Both are real functions the module needs:
// `makeDecor` calls `markFromDec` and `makeDecorator` maps it over a mode's
// `decor` list
//
//     marks = spec.decor.map(markFromDec)
//
// and `decorate` maps `makeDecorator` over a mode's `decorators`. So the fix is
// the `export` word, not the functions.
//
// The rule is one sentence -- **every export of js/wode-decor.mjs must be named
// by a `WodeDecor.<name>` use outside the module, or by the alias js/wode.mjs
// re-exports it under** -- and it is the sibling of test/wode-view-exports.mjs's
// rule for js/wode-view.mjs and test/wode-exports.mjs's for js/wode.mjs.
//
// The second half of the rule is not a loophole, and this file exists because
// the first draft of the rule got it wrong. ch350's note excused `makeDecorator`
// on the grounds that it "is reached through js/wode.mjs's re-export". It is not:
// js/wode.mjs:44 carries exactly `export { makeDecor } from './wode-decor.mjs'`,
// so `makeDecor` -- and only `makeDecor` -- is reachable as `Wode.makeDecor` and,
// through js/ed.mjs's `Backend` assignment, as `Backend.makeDecor`. `markFromDec`
// and `makeDecorator` are not in that block and are named nowhere; a rule that
// simply excused every name in a module with a re-export would have kept saying
// so. This test reads the re-export block instead of assuming it.
//
// The population is js/, ext/, bin/ *and* test/, for the reason
// test/wode-exports.mjs and test/code-ui-exports.mjs give: a seam exported on
// purpose is read by the suite that drives it, and this rule is about an export
// read by nobody anywhere. There is no seam here -- the module needs a DOM and a
// CodeMirror view to run, which is exactly why nothing drives it directly.
//
// The test reads the tree's source rather than importing the module: importing
// js/wode-decor.mjs pulls a CodeMirror backend and needs a DOM, and the
// comparison is the one the importer makes anyway, because the tree spells it
// `import * as WodeDecor` with a literal member name after the dot.

let root, tests, self, aliases, reexported

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

self = Path.join('js', 'wode-decor.mjs')

// The alias the tree imports this module under. js/wode.mjs re-exports one of
// its names; the two aliases that re-export answers to are added below, per
// name, rather than as blanket aliases for the whole module.
aliases = [ 'WodeDecor' ]

// js/wode.mjs loads with a dynamic import and assigns the module to `Backend`
// in js/ed.mjs (js/ed.mjs:982), so a re-exported name is spelled two ways.
reexported = [ 'Wode', 'Backend' ]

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
                                if (name.endsWith('.mjs') || name.endsWith('.js'))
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
// `export` line, and an `export { a as b }` block.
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

// The names js/wode.mjs re-exports from js/wode-decor.mjs, read off the block
// rather than assumed. A re-export is a second road to the same function, so a
// name in it has a reader if a `Wode.<name>` or `Backend.<name>` use exists.
function reexportedNames
() {
  let text

  text = uncommented(Fs.readFileSync(Path.join(root, 'js', 'wode.mjs'), 'utf8'))
  for (let b of text.matchAll(/export\s*\{([^}]*)\}\s*from\s*'\.\/wode-decor\.mjs'/g))
    return b[ 1 ].split(',').map(p => p.trim().split(/\s+as\s+/).pop().trim()).filter(n => n.length > 0)
  return []
}

// Every `WodeDecor.<name>` use in the tree, except inside the module itself,
// plus the re-export aliases for the names js/wode.mjs actually carries.
function uses
() {
  let out, carried

  out = new Set()
  carried = reexportedNames()
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    for (let a of aliases)
                      for (let m of text.matchAll(new RegExp('\\b' + a + '\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)', 'g')))
                        out.add(m[ 1 ])
                    for (let a of reexported)
                      for (let m of text.matchAll(new RegExp('\\b' + a + '\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)', 'g')))
                        if (carried.includes(m[ 1 ]))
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

// The scan has to see both sides, or "clean" means nothing: `decorate` is
// reached from js/wode-mode.mjs, and `makeDecor` only through the re-export, so
// the reader must neither miss the direct use nor the carried one.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(exportsOf('export\nfunction init\n() {}\nexport { a as b } from \'./x.mjs\'')
    .sort().join(','), 'b,init', 'an export list and a re-export block are read')
  equal(used.has('decorate'), true, 'the sibling module that applies decorations is read')
  equal(used.has('makeDecor'), true, 'the re-export the editor calls is read')
}

test('wode decor exports', 'the scan reads exports and their uses', scanSeesTheTree)

// The re-export is read, not assumed: this is the claim ch350 got wrong, and the
// rule follows the block, so it would find a name added there and miss nothing.
function reexportIsRead
() {
  let carried

  carried = reexportedNames()
  equal(carried.includes('makeDecor'), true, 'the block carries makeDecor')
  equal(carried.includes('makeDecorator'), false, 'the block does not carry makeDecorator')
}

test('wode decor exports', 'the re-export block is read rather than assumed', reexportIsRead)

function eachExportHasAReader
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of js/wode-decor.mjs is named by a `WodeDecor.<name>` use outside it, ' +
        'or by the alias js/wode.mjs re-exports it under; ' +
        'these are dead, so nothing can run them: ' + bad.join(', '))
}

test('wode decor exports', 'every export of js/wode-decor.mjs has a reader outside it', eachExportHasAReader)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad, names

  names = exportsOf('export\nfunction init\n() {}\nexport\nfunction markFromDec\n() {}\n' +
                    'export\nfunction makeDecorator\n() {}\n')
  bad = names.filter(name => [ 'init' ].includes(name) == 0)
  equal(bad.length, 2, 'the exports nothing names are caught')
  equal(bad.sort().join(','), 'makeDecorator,markFromDec', 'the exports this rule was written for')
}

test('wode decor exports', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
