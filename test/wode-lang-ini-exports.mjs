import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A module's exports are its surface, and a surface nothing outside can reach is
// dead code that reads as a live feature.
//
// js/wode-lang-ini.mjs is the grammar half of the Ini language: two exports,
// `makeFromParser` and `ini`. `makeFromParser` is reached as
// `WodeLangIni.makeFromParser(parser)` from js/wode-lang.mjs:252, which is where
// the grammar is built and added to `langs`. `ini` is reached by nothing: it is
// a one-line getter for the module-level `lang`, and no `WodeLangIni.ini` exists
// in js/, ext/, bin/ or test/. It is not even called inside its own module --
// `makeFromParser` returns the same `lang` it assigns -- so the function, not
// only the word, is dead.
//
// What makes that a defect rather than a style note is its twin:
// js/wode-lang-patch.mjs exports `patch()`, the identical getter for the
// identical `lang`, and that one *is* called -- ext/code/ui.mjs imports it by
// name and uses it to build the read-only patch editor. So the ini module reads
// as offering the same API when its getter has no caller, and a reader has no
// way to tell which of the two is the live one.
//
// The rule is one sentence -- **every export of js/wode-lang-ini.mjs must be
// named outside the module, by a `WodeLangIni.<name>` use or a named import** --
// and it is the sibling of test/wode-view-exports.mjs's rule for
// js/wode-view.mjs. That module is reached only as `WodeView.<name>`; this one
// is reached both ways in the tree (js/wode-lang.mjs imports it as a namespace
// and ext/code/ui.mjs imports the patch module's getter by name), so the scan
// reads both spellings or it would call a named import dead.
//
// The population is js/, ext/, bin/ *and* test/, for the reason
// test/wode-exports.mjs and test/code-ui-exports.mjs give: a seam exported on
// purpose is read by the suite that drives it, and this rule is about an export
// read by nobody anywhere.
//
// The test reads the tree's source rather than importing the module: importing
// it pulls the vendored CodeMirror language package, and the comparison is the
// one the importer makes anyway, because the tree spells the two uses as a
// literal member name after the dot and a literal name in the import list.

let root, tests, self

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

self = Path.join('js', 'wode-lang-ini.mjs')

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
// `export` line, and an `export { a as b }` block. This module uses the first
// for both its names today, and a block appended to it would be a surface the
// reader missed.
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

// Every way the tree reaches a name this module offers, except from inside the
// module itself: a `WodeLangIni.<name>` member (a dot or an optional dot), a
// `WodeLangIni[ '<name>' ]` index, and a named import from this module's path.
function uses
(texts) {
  let out

  out = new Set()
  Object.entries(texts).forEach(([ file, text ]) => {
                                  if (file == self)
                                    return
                                  for (let m of text.matchAll(/\bWodeLangIni\s*\??\.\s*([A-Za-z_$][\w$]*)/g))
                                    out.add(m[ 1 ])
                                  for (let m of text.matchAll(/\bWodeLangIni\s*\[\s*'([A-Za-z_$][\w$]*)'\s*\]/g))
                                    out.add(m[ 1 ])
                                  for (let m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"][^'"]*wode-lang-ini\.mjs['"]/g))
                                    m[ 1 ].split(',').forEach(part => {
                                                                let bits

                                                                bits = part.trim().split(/\s+as\s+/)
                                                                if (bits[ 0 ].trim().length)
                                                                  out.add(bits[ 0 ].trim())
                                                              })
                                })
  return out
}

function sourceOf
() {
  let texts

  texts = {}
  files().forEach(f => {
                    texts[ f ] = uncommented(Fs.readFileSync(Path.join(root, f), 'utf8'))
                  })
  return texts
}

// The exports nothing outside the module names.
function unused
() {
  let used, texts

  texts = sourceOf()
  used = uses(texts)
  return exportsOf(texts[ self ]).filter(name => used.has(name) == 0).sort()
}

// The scan has to see both sides, or "clean" means nothing: `makeFromParser` is
// reached as a member in the tree, and the two spellings the scan accepts are
// shown on a synthetic tree, so neither can be dropped without a test saying so.
// `ini` is reached by neither spelling.
function scanSeesTheTree
() {
  let used, planted

  equal(exportsOf('export\nfunction a\n() {}\nexport { b as c } from \'./x.mjs\'').sort().join(','),
        'a,c', 'a declaration and a renamed block entry are read')
  used = uses(sourceOf())
  equal(used.has('makeFromParser'), true, 'the member use in js/wode-lang.mjs is read')
  equal(used.has('ini'), false, 'a getter nothing names is not')
  planted = { 'js/elsewhere.mjs': 'WodeLangIni?.a\nWodeLangIni[ \'b\' ]\n' +
                                  'import { c as d } from \'../js/wode-lang-ini.mjs\'\n' }
  used = uses(planted)
  equal(used.has('a'), true, 'an optional-dot member is a use')
  equal(used.has('b'), true, 'a bracket member is a use')
  equal(used.has('c'), true, 'a named import brings the name itself into scope')
}

test('wode lang ini exports', 'the scan reads exports and both spellings of a use', scanSeesTheTree)

// The defect this file was written for. Before the fix `ini` is an export and
// nothing names it; the rule names it and no other, so a later reader can tell
// the finding from a clean module.
function eachExportHasAReader
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of js/wode-lang-ini.mjs is named outside it; these are dead, so nothing can run them: ' +
        bad.join(', '))
}

test('wode lang ini exports', 'every export of js/wode-lang-ini.mjs has a reader outside it', eachExportHasAReader)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let names

  names = exportsOf('export\nfunction makeFromParser\n(parser) {}\nexport\nfunction ini\n() {}\n')
  equal(names.sort().join(','), 'ini,makeFromParser', 'the exports are enumerated')
  equal(names.filter(n => [ 'makeFromParser' ].includes(n) == 0).join(','), 'ini',
        'the getter nothing names is the one the rule catches')
}

test('wode lang ini exports', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
