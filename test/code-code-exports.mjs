import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A module's exports are its surface, and a surface nothing outside can reach is
// dead code that reads as a live feature.
//
// ext/code/code.mjs is the code buffer's main extension: eleven exports, and
// `laneTab` is the one nothing outside named. It is the handler the module's own
// `init` registers as the 'code lane tab' command -- declared at 2245, wrapped in
// the `Cmd.add('code lane tab', (u, we) => laneTab(u, we))` at 3824, and named
// again in the `Cmd.remove` at 3927 -- so the fix is the `export` word, not the
// function. No caller reaches in and runs it on its own. `ch363`.
//
// The rule is one sentence -- **every export of ext/code/code.mjs must be named
// by a use outside the module** -- and it is the same rule test/code-util-exports.mjs
// states for ext/code/util.mjs and test/code-ui-exports.mjs states for
// ext/code/ui.mjs. This module needs the specifier-resolution that util's file
// already uses, for a reason the others do not have: `Code` is not this module's
// alias alone. js/main.mjs imports js/main-code.mjs as `Code` too, so a bare-alias
// scan would read js/main-code.mjs's exports as uses of this module's, and an
// alias-only reader that got the alias wrong would call every seam dead. This
// file resolves each import to the file it names, so only uses through an
// importer of *this* module count.
//
// The extension lifecycle hooks are the exception the rule has to state, and it is
// the same one test/code-util-exports.mjs gives: `init` and `free` are named on
// the *namespace object* js/ext.mjs gets from `import(loc.path)` (`ext.init`,
// `ext.free`), never as `<Alias>.<name>`, so a scan that looked only for member
// uses through a static import would report them dead. They are live through the
// extension loader.
//
// The population is js/, ext/, bin/ *and* test/, for the reason the sibling files
// give: a seam exported on purpose is read by the suite that drives it
// (`updateCredits`, `permissionReplied`, `questionReplied`, `startupStep`,
// `startupClosedText`, `formAnswer`, `onNetworkChange` and `removeFromMessage` are
// all named as `Code.<name>` in the four tests that import the module by path),
// and this rule is about an export read by nobody anywhere.
//
// The test reads the tree's source rather than importing the module: importing
// ext/code/code.mjs pulls a CodeMirror backend and a DOM, and the comparison is
// the one the importer makes anyway, because the importers spell it
// `import * as Code` with a literal member name after the dot.

let root, tests, self

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

self = Path.join('ext', 'code', 'code.mjs')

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

// The aliases a file imports ext/code/code.mjs under, read from the specifier
// rather than from a list, so a spelling nobody wrote down is picked up without
// an edit. Resolving the specifier is what makes this rule sound here: `Code` is
// also the alias js/main.mjs gives js/main-code.mjs, and a bare-alias scan cannot
// tell the two apart.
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

// The extension loader names these on the namespace object it imports at run
// time (`import(loc.path)` in js/ext.mjs), so they are live without a
// `<Alias>.<name>` use. Everything else must have one.
function lifecycle
(name) {
  return [ 'init', 'free' ].includes(name)
}

// The exports nothing outside the module names.
function unused
() {
  let used

  used = uses()
  return exportsOf(Fs.readFileSync(Path.join(root, self), 'utf8'))
    .filter(name => (used.has(name) == 0) && (lifecycle(name) == 0))
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: `updateCredits` is
// reached by a test that imports the module by path, `init` by the extension
// loader, and `laneTab` by neither. A reader that skipped the specifier would call
// everything clean, because `Code` names another module's exports too.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(aliasesFor(Path.join('test', 'code-events.mjs')).has('Code'), true,
        'a test that imports the module by path is read')
  equal(aliasesFor(Path.join('js', 'main.mjs')).has('Code'), false,
        'the other `Code` alias, for js/main-code.mjs, is not read as this module')
  equal(used.has('updateCredits'), true, 'a seam its unit test names is read')
  equal(used.has('onNetworkChange'), true, 'a use through the test alias is read')
  equal(exportsOf('export\nfunction init\n() {}\nexport { a as b }').sort().join(','), 'b,init',
        'both export spellings are read')
}

test('code exports', 'the scan reads the module, and not its namesake alias', scanSeesTheTree)

function eachExportHasAReader
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of ext/code/code.mjs is named by a use outside it, or is an ' +
        'extension lifecycle hook; these are dead, so nothing can run them: ' + bad.join(', '))
}

test('code exports', 'every export of ext/code/code.mjs has a reader outside it', eachExportHasAReader)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad, names

  names = exportsOf('export\nfunction init\n() {}\nexport\nfunction onNetworkChange\n() {}\n' +
                    'export\nfunction laneTab\n() {}\n')
  bad = names.filter(name => [ 'init', 'onNetworkChange' ].includes(name) == 0)
  equal(bad.length, 1, 'the export nothing names is caught')
  equal(bad.join(','), 'laneTab', 'the export this rule was written for')
}

test('code exports', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
