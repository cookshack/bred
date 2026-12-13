import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A module's exports are its surface, and a surface nothing calls is dead code
// that reads as a live feature.
//
// js/main-code-search.mjs is the session-store reads behind the Code Sessions
// buffer: `maxMatches` caps a scan, `sessionTable` picks the v2 or v1 table,
// `searchSessions` runs the LIKE, `search` opens the store and answers, and
// `listSessions` opens the same store for the list itself (`maxSessions` is its
// cap). Six names are exported and all are read by somebody outside the file --
// `search` and `listSessions` from js/main-code.mjs, and `maxMatches`,
// `maxSessions`, `sessionTable` and `searchSessions` from
// test/main-code-search.mjs, which drives a temporary DB through them.
//
// `openStore` is not exported. It resolves a directory to the `opencode.db`
// under its code-data tree and returns null when there is no store, and its
// callers are `search` and `listSessions` in the same file. Nothing in js/,
// ext/, bin/ or test/ names it: no `Search.openStore`, no named import of it,
// and no `Search[ 'openStore' ]`. A caller that reached in and opened a store on
// its own does not exist -- the same shape ch336, ch340, ch342, ch344, ch346,
// ch347, ch348 and ch350 found in their modules.
//
// The rule is one sentence -- **every export of js/main-code-search.mjs must be
// named by a `Search.<name>` use outside the module** -- and it is the sibling of
// test/module-exports.mjs's rule for js/vc.mjs, js/ed.mjs, js/shell.mjs,
// js/about.mjs, js/bred.mjs, js/dir-ops.mjs, js/man-char.mjs and js/opt-util.mjs,
// and test/wode-exports.mjs's for js/wode.mjs.
//
// The population is js/, ext/, bin/ *and* test/. That is deliberately looser than
// the rule ch331 gave test/buf-exports.mjs and ch333 gave test/opt-exports.mjs,
// which drop test/ so that a test naming an export cannot excuse that export from
// ever having a caller: `sessionTable` and `searchSessions` are real testing seams
// here (the suite builds a temporary store to drive them), and this rule is about
// an export read by nobody on either side.
//
// A pin lives in its own file rather than in test/module-exports.mjs's `modules`
// list because the row that names it owns this file, and ch350's export row owns
// test/module-exports.mjs in the same run -- one lane, one worktree, so the two
// must not want the same file.
//
// The test reads the tree's source rather than importing the module: importing
// js/main-code-search.mjs pulls better-sqlite3, and the comparison is the one the
// importer makes anyway, because `import * as Search` is the spelling the tree
// uses and the member name is then a literal after the dot.

let root, self, alias, tests

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

self = Path.join('js', 'main-code-search.mjs')

// js/main-code.mjs is the module's one importer, and it imports it as `Search`.
// A second alias is where a new one would have to be added.
alias = 'Search'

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

// The names a module exports, from both spellings the tree uses: an `export`
// line above a declaration, and an `export { ... }` list. js/main-code-search.mjs
// writes the first form today, and the second is read anyway so the next export
// block this module grows is not invisible.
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

// Every `<alias>.<name>`, `<alias>?.<name>` and `<alias>[ 'name' ]` use in the
// tree, except inside the module itself. The `\b` before the alias is what keeps
// `CMSearch.SearchQuery` in js/wode-find.mjs from counting as a `Search` use.
function uses
() {
  let out, dot, bracket

  out = new Set()
  dot = '\\b' + alias + '\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)'
  bracket = '\\b' + alias + '\\s*\\[\\s*\'([A-Za-z_$][\\w$]*)\'\\s*\\]'
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    for (let m of text.matchAll(new RegExp(dot, 'g')))
                      out.add(m[ 1 ])
                    for (let m of text.matchAll(new RegExp(bracket, 'g')))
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

// The scan has to see both sides, or "clean" means nothing: `search` is reached
// from js/main-code.mjs, and `searchSessions` from its own suite, and the reader
// must not mistake an export for used just because it is written in the module.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(exportsOf('export\nfunction init\n() {}\nexport { a as b } from \'./x.mjs\'')
    .sort().join(','), 'b,init', 'an export line and an export block are read')
  equal(used.has('search'), true, 'the app caller in js/main-code.mjs is read')
  equal(used.has('searchSessions'), true, 'the seam its suite names is read')
}

test('main code search exports', 'the scan reads exports and their uses', scanSeesTheTree)

// The `\b` in the alias pattern is load-bearing: js/wode-find.mjs imports the
// CodeMirror search library as a name that ends in this module's alias, and a
// scan without the boundary would read its `.SearchQuery` member as a use of
// this module. The probe is built from pieces so this file does not contain the
// spelling it is testing -- a member name in an assertion message is a string,
// which the reader keeps, and it would excuse the very export under test.
function anotherAliasEndingInTheNameIsNotAUse
() {
  let probe

  probe = 'CM' + alias + '?.' + 'SearchQuery'
  equal(new RegExp('\\b' + alias + '\\s*\\??\\.', 'g').test(probe), false,
        'a longer alias is not read as `' + alias + '`')
  equal(new RegExp('\\b' + 'CMSearch' + '\\s*\\??\\.', 'g').test(probe), true,
        'the same member after the longer alias is read as its own use')
}

test('main code search exports', 'CMSearch is not read as Search', anotherAliasEndingInTheNameIsNotAUse)

function eachExportHasAReader
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of js/main-code-search.mjs is named by a `Search.<name>` use ' +
        'outside it; these are dead, so nothing can run them: ' + bad.join(', '))
}

test('main code search exports', 'every export of js/main-code-search.mjs has a reader outside it',
     eachExportHasAReader)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad, names

  names = exportsOf('export\nfunction search\n() {}\nexport\nfunction openStore\n() {}\n' +
                    'export { findDataDir } from \'./main-oc-data.mjs\'')
  bad = names.filter(name => [ 'search', 'findDataDir' ].includes(name) == 0)
  equal(bad.length, 1, 'the export nothing names is caught')
  equal(bad.join(','), 'openStore', 'the export this rule was written for')
}

test('main code search exports', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
