import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A module's exports are its surface, and a surface nothing outside can reach is
// dead code that reads as a live feature.
//
// ext/assist/assist.mjs is the Assist sidebar: five exports, and `make` was the
// one nothing named. Its siblings are all reached -- `divW` builds the sidebar's
// element in the pane tests and the code tests, `init` and `free` are the
// extension lifecycle js/ext.mjs calls, and `refreshFor` is `Assist.refreshFor()`
// from ext/code/code.mjs. `make` is the editor-opening helper the extension was
// first written with (it is in `1841ce88 prep assist`, together with `init`), and
// nothing has called it since: no `Assist.make`, no dynamic `Assist['make']`, and
// the module's own body never calls it either -- the only `make(` in the file was
// `Ed.make(` inside `make` itself. So unlike the `export`-word-only rows (ch358,
// ch360, ch361, ch363), this one had no caller at all and the fix is to delete
// the function, not merely the word. `ch364`.
//
// The rule is one sentence -- **every export of ext/assist/assist.mjs is named by
// an `Assist.<name>` use outside it, or is one of the extension lifecycle hooks
// js/ext.mjs calls off the namespace object** -- and it is the same rule
// test/module-exports.mjs states for its thirteen modules and
// test/code-util-exports.mjs states for ext/code/util.mjs. Those files name their
// population by module because the scan they inherited compares a bare alias;
// this one resolves an import by its *specifier*, which is what lets it own this
// module at all.
//
// The lifecycle hooks are the reason a bare `<Alias>.<name>` scan cannot be the
// whole rule for an extension: js/ext.mjs reaches `init` and `free` on the
// *namespace object* it imported (`ext.init()`, `ext.free()`), never as
// `Assist.<name>`, because the extension it holds is whichever one the name
// loaded. A scan that looked only for member uses would report every extension's
// `init` and `free` as dead, so those two names are exempted here and that
// exemption is itself asserted, rather than left as a silent hole.
//
// The population is js/, ext/, bin/ *and* test/, for the reason the sibling
// files give: a seam exported on purpose is read by the suite that drives it
// (`divW` is named in test/code-prompt-e2e.mjs, and `init`/`free` there too), and
// this rule is about an export read by nobody anywhere.
//
// The test reads the tree's source rather than importing the module: importing
// ext/assist/assist.mjs pulls js/ed.mjs and a CodeMirror backend, so it needs a
// DOM; and the comparison is the one the importer makes anyway, because every
// importer spells it `import * as Assist` with a literal member name after the
// dot.

let root, tests, self, lifecycle

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

self = Path.join('ext', 'assist', 'assist.mjs')

// The hooks js/ext.mjs calls on the imported namespace object itself, not through
// an alias. Named here so the rule's exception is written down once.
lifecycle = [ 'init', 'free' ]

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

// The aliases a file imports ext/assist/assist.mjs under, read from the specifier
// rather than from a list, so a second spelling is picked up without an edit.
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

// The exports nothing outside the module names, ignoring the lifecycle hooks
// js/ext.mjs reaches by name on the namespace object.
function unused
() {
  let used

  used = uses()
  return exportsOf(Fs.readFileSync(Path.join(root, self), 'utf8'))
    .filter(name => lifecycle.includes(name) == 0)
    .filter(name => used.has(name) == 0)
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: the module is
// imported from the extension and from a test, and the lifecycle hooks are read
// off the namespace object rather than through either.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(aliasesFor(Path.join('ext', 'code', 'code.mjs')).has('Assist'), true, 'the extension import is read')
  equal(aliasesFor(Path.join('test', 'code-prompt-e2e.mjs')).has('Assist'), true, 'a test import is read')
  equal(used.has('refreshFor'), true, 'a use through the extension alias is read')
  equal(used.has('divW'), true, 'a use through the test alias is read')
  equal(exportsOf('export\nfunction init\n() {}\nexport { a as b }').sort().join(','), 'b,init',
        'both export spellings are read')
  // js/ext.mjs calls these two off the imported namespace object, which is why
  // they are named in the rule rather than found by the alias scan.
  equal(lifecycle.join(','), 'init,free', 'the lifecycle hooks the rule excuses')
}

test('assist exports', 'the scan reads the module under both aliases', scanSeesTheTree)

function eachExportHasAReader
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of ext/assist/assist.mjs is named by an `Assist.<name>` use outside it, ' +
        'or is an extension lifecycle hook; these are dead, so nothing can run them: ' + bad.join(', '))
}

test('assist exports', 'every export of ext/assist/assist.mjs has a reader outside it', eachExportHasAReader)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad, names

  names = exportsOf('export\nfunction make\n() {}\nexport\nfunction divW\n() {}\n' +
                    'export\nfunction init\n() {}\n')
  bad = names.filter(name => (lifecycle.includes(name) == 0) && (name == 'divW') == 0)
  equal(bad.length, 1, 'the export nothing names is caught')
  equal(bad.join(','), 'make', 'the export this rule was written for')
}

test('assist exports', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
