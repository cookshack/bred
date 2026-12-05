import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A module's exports are its surface, and a surface nothing outside can reach is
// dead code that reads as a live feature.
//
// ext/code/util.mjs is the code buffer's shared helper module: forty-eight
// exports, and `outBox` was the one nothing outside named. It is the other half
// of `eachOut` three lines below it -- `eachOut` walks the views and calls it to
// answer "where does this session's output go" -- so the fix is the `export`
// word, not the function. `ch361`.
//
// The rule is one sentence -- **every export of ext/code/util.mjs must be named
// by a `Util.<name>` or `CodeUtil.<name>` use outside the module** -- and it is
// the same rule test/module-exports.mjs states for its thirteen modules and
// test/code-ui-exports.mjs states for ext/code/ui.mjs. Those files name their
// population by module because the scan they inherited compares a bare alias.
// This one resolves an import by its *specifier* instead, which is why it can
// own the module at all: six files import ext/code/util.mjs as `Util` and two
// tests import it as `CodeUtil`, and a scan that knew only one alias would call
// every seam the other reads dead.
//
// A bare-alias scan is also how the sibling rules would be wrong here: the
// extension lifecycle hooks (`init`, `free`) are named on the *namespace object*
// by js/ext.mjs, never as `<Alias>.<name>`, so a scan that looked only for member
// uses would report all twenty extensions' `init`/`free` as dead. Those hooks are
// live through `ext.init` / `ext.free`, and that is why this rule is applied to a
// module whose importers are known by specifier.
//
// The population is js/, ext/, bin/ *and* test/, for the reason the sibling
// files give: a seam exported on purpose is read by the suite that drives it
// (`modelName`, `iconAgent` and `laneKind` are named in test/code-util.mjs and
// test/code-events.mjs), and this rule is about an export read by nobody
// anywhere.
//
// The test reads the tree's source rather than importing the module: importing
// ext/code/util.mjs pulls js/opt.mjs and a DOM, and the comparison is the one the
// importer makes anyway, because every importer spells it `import * as Util` or
// `import * as CodeUtil` with a literal member name after the dot.

let root, tests, self

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

self = Path.join('ext', 'code', 'util.mjs')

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

// The names a module exports, from both spellings the tree uses: a declaration
// under an `export` line, and an `export { a, b as c }` list.
function exportsOf
(text) {
  let out, m, re

  out = []
  text = uncommented(text)
  re = /export\s*\n(async\s+)?(function|let|const|var|class)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re.exec(text)))
    out.push(m[ 3 ])
  re = /export\s*\{([^}]*)\}/g
  while ((m = re.exec(text)))
    m[ 1 ].split(',').forEach(part => {
                                let bits

                                bits = part.trim().split(/\s+as\s+/)
                                if (bits[ 0 ].trim().length)
                                  out.push(bits[ bits.length - 1 ].trim())
                              })
  return out.filter(n => /^[A-Za-z_$][\w$]*$/.test(n))
}

// The aliases a file imports ext/code/util.mjs under, read from the specifier
// rather than from a list, so a third spelling is picked up without an edit.
function aliasesFor
(file) {
  let out, dir, src, re, m

  out = new Set()
  dir = Path.dirname(file)
  src = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
  re = /import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"]/g
  while ((m = re.exec(src))) {
    let abs

    if (m[ 2 ].startsWith('.') == 0)
      continue
    abs = Path.relative(root, Path.resolve(dir, m[ 2 ]))
    if (abs == self)
      out.add(m[ 1 ])
  }
  return out
}

// The names one alias reaches in one file.
function addUses
(out, src, alias) {
  let dot, bracket, m

  dot = new RegExp('\\b' + alias + '\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)', 'g')
  bracket = new RegExp('\\b' + alias + '\\s*\\[\\s*\'([A-Za-z_$][\\w$]*)\'\\s*\\]', 'g')
  while ((m = dot.exec(src)))
    out.add(m[ 1 ])
  while ((m = bracket.exec(src)))
    out.add(m[ 1 ])
}

// Every `<alias>.<name>`, `<alias>?.<name>` and `<alias>[ 'name' ]` use in the
// tree, except inside the module itself.
function uses
() {
  let out

  out = new Set()
  files().forEach(file => {
                    let found, src

                    if (file == self)
                      return
                    found = aliasesFor(file)
                    if (found.size == 0)
                      return
                    src = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    found.forEach(alias => addUses(out, src, alias))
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

// The scan has to see both sides, or "clean" means nothing: the module is
// imported under two aliases, and the rule must read both or it reports the
// seams one of them reads as dead.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(aliasesFor(Path.join('ext', 'code', 'ui.mjs')).has('Util'), true, 'an extension import is read')
  equal(aliasesFor(Path.join('test', 'code-util.mjs')).has('CodeUtil'), true, 'a test import is read')
  equal(used.has('eachOut'), true, 'a use through the extension alias is read')
  equal(used.has('iconAgent'), true, 'a use through the test alias is read')
  equal(exportsOf('export\nfunction init\n() {}\nexport { a as b }').sort().join(','), 'b,init',
        'both export spellings are read')
}

test('code util exports', 'the scan reads the module under both aliases', scanSeesTheTree)

function eachExportHasAReader
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of ext/code/util.mjs is named by a `Util.<name>` or `CodeUtil.<name>` use ' +
        'outside it; these are dead, so nothing can run them: ' + bad.join(', '))
}

test('code util exports', 'every export of ext/code/util.mjs has a reader outside it', eachExportHasAReader)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad, names

  names = exportsOf('export\nfunction eachOut\n() {}\nexport\nfunction outBox\n() {}\n')
  bad = names.filter(name => [ 'eachOut' ].includes(name) == 0)
  equal(bad.length, 1, 'the export nothing names is caught')
  equal(bad.join(','), 'outBox', 'the export this rule was written for')
}

test('code util exports', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
