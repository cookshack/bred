import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A module's exports are its surface, and a surface nothing calls is dead code
// that reads as a live feature.
//
// js/wode.mjs is the CodeMirror backend: 124 exported functions, the layer
// js/ed.mjs drives through a variable it calls `Backend`. Three of those names
// are reached by nothing at all -- `version`, `bepVisible` and the
// `themeExtensionPart` re-export -- and they are the shapes the rule catches:
//
//   version      returns `Vode.version`, the vendored lib/@codemirror/version.json.
//                The About page reads that JSON directly (js/about.mjs:65,
//                `ver('CodeMirror', Vode.version)`), so nothing ever asks the
//                backend for its version and the function is a second road to a
//                string the caller already has. `Bred.version` is the one the app
//                calls (js/about.mjs:50, js/welcome.mjs:169) and it stays.
//
//   bepVisible   asks whether a position's line is fully in the scroller's
//                viewport, and `vsetBep` in this file calls it twice for the
//                `reveal: 1` and `reveal: 3` cases. `ensurePointVisible`, right
//                beside it, is the one js/bred.mjs calls. The `export` said a
//                caller may ask the question; no caller does, and the function is
//                still needed inside the module, so only the word goes.
//
//   themeExtensionPart
//                is re-exported from js/wode-theme.mjs and was the third the scan
//                found. It is a `Compartment` that `handleCustomTags` reconfigures
//                and that `Wode.register` hands to Ed, both inside js/wode-theme.mjs
//                -- so the module's own copy stays exported for its own sake and
//                only this re-export, which offered it a second time, goes.
//
// The rule is one sentence -- **every export of js/wode.mjs must be named by a
// `Wode.<name>` or a `Backend.<name>` use outside the module** -- and it is the
// sibling of test/module-exports.mjs's rule for js/vc.mjs, js/ed.mjs,
// js/shell.mjs and js/about.mjs (ch342, ch347). The population is js/, ext/,
// bin/ *and* test/, for the reason test/code-ui-exports.mjs and
// test/module-exports.mjs give: a seam exported on purpose is read by the suite
// that drives it, and this rule is about an export read by nobody anywhere.
//
// Two spellings make this file different from that one, and both are why a
// single-alias scan of js/wode.mjs reports 49 dead names instead of two:
//
//   1. Two aliases. The wode-*.mjs modules and their tests import it as `Wode`,
//      and js/ed.mjs loads it with a dynamic `import()` and then assigns it to
//      `Backend` (js/ed.mjs:982 `Backend = m`), so every call site in the editor
//      and in js/bred.mjs is spelled `Backend.<name>`. A scan that knew only
//      `Wode` called 49 live functions dead.
//
//   2. The optional-chaining and bracket spellings. js/bred.mjs guards its
//      search callbacks with `spec.Backend?.setDecorMatch(...)`, and a scan that
//      required a bare dot called that dead too. There are no `Mod[ 'name' ]`
//      uses in the tree, and the test asserts that, so a future one is reported
//      rather than silently excused.
//
// The test reads the tree's source rather than importing the module: js/wode.mjs
// imports a CodeMirror backend and reaches the app, and the comparison is the
// one the importer makes anyway, because the only spellings the tree uses are
// `import * as Wode` and the `Backend` assignment, with a literal member name
// after the dot.

let root, tests, aliases, self

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

self = Path.join('js', 'wode.mjs')

// Every spelling the tree reaches js/wode.mjs through. A second alias is where
// a new one would have to be added.
aliases = [ 'Wode', 'Backend' ]

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The code the app runs, plus test/. test/ is in here for the reason the header
// gives: a seam exported on purpose is read by the suite that drives it, and this
// rule is about an export read by nobody anywhere.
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

// The names a module exports. js/wode.mjs writes `export` on its own line above
// a `function` declaration for most of its surface and an `export { ... }` block
// for the re-exports from the wode-*.mjs modules, so both spellings are read.
export
function exportsOf
(text) {
  let out, m, re

  out = []
  text = uncommented(text)
  re = /export\s+(?:async\s+)?(function|let|const|var|class)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re.exec(text)))
    out.push(m[ 2 ])
  for (let b of text.matchAll(/export\s*\{([^}]*)\}/g))
    for (let part of b[ 1 ].split(','))
      if (part.trim().length > 0)
        out.push(part.trim().split(/\s+as\s+/).pop().trim())
  return out.filter(n => /^[A-Za-z_$][\w$]*$/.test(n))
}

// Every `<alias>.<name>`, `<alias>?.<name>` and `<alias>[ 'name' ]` use in the
// tree, except inside the module itself.
export
function uses
(aliasList) {
  let out

  out = new Set()
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    aliasList.forEach(alias => {
                                        let dot, bracket

                                        dot = '\\b' + alias + '\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)'
                                        bracket = '\\b' + alias + '\\s*\\[\\s*\'([A-Za-z_$][\\w$]*)\'\\s*\\]'
                                        for (let m of text.matchAll(new RegExp(dot, 'g')))
                                          out.add(m[ 1 ])
                                        for (let m of text.matchAll(new RegExp(bracket, 'g')))
                                          out.add(m[ 1 ])
                                      })
                  })
  return out
}

// The exports nothing outside the module names.
export
function unused
(aliasList) {
  let used

  used = uses(aliasList)
  return exportsOf(Fs.readFileSync(Path.join(root, self), 'utf8'))
    .filter(name => used.has(name) == 0)
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: `vsetBep` is reached
// from js/bred.mjs as `Backend.vsetBep`, and `vregion` from test/wode.mjs as
// `Wode.vregion`, and the reader must not mistake an export for used just
// because it is written in the module.
function scanSeesTheTree
() {
  let used

  used = uses(aliases)
  equal(exportsOf('export\nfunction init\n() {}\nexport { a as b } from \'./x.mjs\'')
    .sort().join(','), 'b,init', 'an export list and a re-export block are read')
  equal(used.has('vsetBep'), true, 'the Backend spelling in js/bred.mjs is read')
  equal(used.has('vregion'), true, 'the Wode spelling in test/wode.mjs is read')
}

test('wode exports', 'the scan reads exports and both aliases', scanSeesTheTree)

// The two aliases are the point of this file. A reader that knew only one
// reported 49 dead names, so a third spelling has to be added here rather than
// discovered as a false positive.
function bothAliasesAreRead
() {
  let used, one

  used = uses(aliases)
  one = uses([ 'Wode' ])
  equal(used.has('ensurePointVisible'), true, 'Backend.ensurePointVisible is read')
  equal(used.has('vregion'), true, 'Wode.vregion is read')
  equal(one.has('ensurePointVisible'), false,
        'a Wode-only scan misses the Backend spelling, which is why both are listed')
}

test('wode exports', 'a Wode-only scan misses the Backend spelling', bothAliasesAreRead)

// A dynamic member access is a use too: `Backend[ 'vsetBep' ]` would reach an
// export without a dot, so a scan that saw only `Backend.name` would call that
// spelling dead while it runs. The tree has none today, and this says so.
function noDynamicAccess
() {
  let found

  found = []
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    aliases.forEach(alias => {
                                      let re

                                      re = new RegExp('\\b' + alias + '\\s*\\[', 'g')
                                      if (re.test(text))
                                        found.push(file + ': ' + alias + '[')
                                    })
                  })
  equal(found.join(', '), '', 'js/wode.mjs is reached only by a literal member name: ' + found.join(', '))
}

test('wode exports', 'no dynamic member access reaches js/wode.mjs', noDynamicAccess)

function eachExportHasAReader
() {
  let bad

  bad = unused(aliases)
  equal(bad.length, 0,
        'every export of js/wode.mjs is named by a `Wode.<name>` or `Backend.<name>` use ' +
        'outside it; these are dead, so nothing can run them: ' + bad.join(', '))
}

test('wode exports', 'every export of js/wode.mjs has a reader outside it', eachExportHasAReader)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad, names

  names = exportsOf('export\nfunction vsetBep\n() {}\nexport\nfunction version\n() {}\n' +
                    'export { vregion } from \'./wode-range.mjs\'')
  bad = names.filter(name => [ 'vsetBep', 'vregion' ].includes(name) == 0)
  equal(bad.length, 1, 'the export nothing names is caught')
  equal(bad.join(','), 'version', 'the export this rule was written for')
}

test('wode exports', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
