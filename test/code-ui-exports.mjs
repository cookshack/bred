import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// A module's exports are its surface, and a surface nothing calls is dead code
// that reads as a live feature.
//
// ext/code/ui.mjs is the code buffer's transcript renderer. `code.mjs`,
// `sessions.mjs`, `event.mjs`, `comm.mjs` and `subagent.mjs` are its importers,
// and every one of them reaches it as `Ui.<name>`. Five names were exported and
// named by nothing at all: `appendOut` (nine calls, every one inside ui.mjs),
// `laneModelText` (twice, both in the same function), `subagentFilter` (once),
// `chunkThink` (twice) and `finalizeText` (three times). Each is a piece of the
// renderer the rest of that file calls, and the `export` said a caller may reach
// in and run one on its own, which no caller does.
//
// The rule is one sentence -- **every export of ext/code/ui.mjs must be named by
// a `Ui.<name>` use outside the module** -- and it is the sibling of
// test/subagent-exports.mjs's rule for ext/code/subagent.mjs: both compare a name
// that is written down against the places that could reach it.
//
// The population it compares against is js/, ext/, bin/ *and* test/. That is
// deliberately looser than the rule ch331 gave test/buf-exports.mjs and ch333 gave
// test/opt-exports.mjs, which drop test/ so that a test naming an export cannot
// excuse that export from ever having a caller. It has to be, here, and the
// first draft of this file is the evidence: run against the app alone the rule
// named eight, and three of them -- `appendX`, `flushThink` and `flushText` --
// are real testing seams that test/code-prompt-e2e.mjs drives (`Ui.appendX(w,
// later)`, `Ui.flushThink(buf)`, `Ui.flushText(buf)`). They are exported on
// purpose for the same reason js/scrollbar.mjs's `thumbFor` is: the code path
// needs a started buffer and a DOM. Dropping test/ would make this file demand
// three seams be deleted, which is not the defect it is looking for.
//
// What it still catches is what the five have: a name written as an export and
// then named *nowhere at all* outside its own file -- not in the app, and not in
// any test. That is a surface with no reader on either side.
//
// The test reads the tree's source rather than importing the module: importing
// ext/code/ui.mjs pulls a CodeMirror backend and a DOM, and the comparison is the
// same one the importer makes, because the only spelling the tree uses is
// `import * as Ui` and a literal member name after the dot.

let root, tests

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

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
// line and an `export { ... }` list. ui.mjs has one of each (`export { atEnd }`
// re-exports the scroll helper), and a reader that only knew the first form would
// call a name clean by not seeing it.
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

// Every `Ui.<name>` use in the tree the app runs, except inside the module
// itself.
function uses
() {
  let out, self

  out = new Set()
  self = Path.join('ext', 'code', 'ui.mjs')
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    for (let m of text.matchAll(/\bUi\.([A-Za-z_$][\w$]*)/g))
                      out.add(m[ 1 ])
                  })
  return out
}

// The exports nothing outside the module names.
function unused
() {
  let used

  used = uses()
  return exportsOf(Fs.readFileSync(Path.join(root, 'ext/code/ui.mjs'), 'utf8'))
    .filter(name => used.has(name) == 0)
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: `divW` is reached by
// code.mjs and `updateUsage` by its unit test, and the reader must not mistake an
// export for used just because it is written in the module. The block spelling is
// checked too, because `atEnd` is read through it and a reader that skipped the
// block would report a live re-export as dead.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(exportsOf('export\nfunction divW\n() {}\nexport\nlet name\n').includes('divW'), true,
        'an export is read')
  equal(exportsOf('export { atEnd }\n').includes('atEnd'), true, 'a block export is read')
  equal(used.has('divW'), true, 'the importers are read')
}

test('code ui exports', 'the scan reads exports and their uses', scanSeesTheTree)

function realTreeIsUsed
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of ext/code/ui.mjs is named by a `Ui.<name>` use outside it; ' +
        'these are dead, so nothing can run them: ' + bad.join(', '))
}

test('code ui exports', 'every export of ext/code/ui.mjs has a caller', realTreeIsUsed)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad

  bad = exportsOf('export\nfunction appendOut\n() {}\nexport\nfunction divW\n() {}')
    .filter(name => [ 'divW' ].includes(name) == 0)
  equal(bad.length, 1, 'an export nothing names is caught')
  equal(bad[ 0 ], 'appendOut', 'the export this rule was written for')
}

test('code ui exports', 'a planted unused export is caught', plantedIsCaught)

// The block spelling hides a name from an `export`-line-only reader, which is the
// shape ch340 found in js/ed.mjs. A doomed re-export is caught whichever way it
// is written.
function plantedBlockIsCaught
() {
  let bad, names

  names = exportsOf('function local\n() {}\nexport { local as offered, other }\nexport { init }')
  bad = names.filter(name => [ 'init' ].includes(name) == 0)
  equal(names.includes('offered'), true, 'a renamed block entry is read under its exported name')
  equal(bad.sort().join(','), 'offered,other', 'the block entries nothing names are caught')
}

test('code ui exports', 'a planted block export is caught', plantedBlockIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
