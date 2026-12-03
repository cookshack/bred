import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// A module's exports are its surface, and a surface nothing calls is dead code
// that reads as a live feature.
//
// js/opt.mjs is the option store: `declare` registers a name and a type, `get`
// and `set` move values, `onSet`/`onSetBuf` register reactions, and `load`,
// `sort`, `map` and `forEach` are the store's own readers. Two names sit beside
// them with no caller and no meaning:
//
//     export let inherit, missing
//
//     // using undefined instead of these
//     inherit = {}
//     missing = {}
//
// The comment is the whole explanation, and it names no convention anywhere in
// the tree: nothing passes `Opt.inherit`, nothing compares against
// `Opt.missing`, and no dynamic member access (`Opt[ 'inherit' ]`) reaches them
// either. `undefined` is how a missing value is spelled everywhere else in this
// module -- `declare` starts from `undefined`, `OptUtil.clean` hands it back --
// so the pair reads as a second vocabulary for "absent" that no caller adopted.
//
// The rule is one sentence -- **every export of js/opt.mjs must be named by an
// `Opt.<name>` use outside the module** -- and it is the sibling of
// test/panel.mjs and test/subagent-exports.mjs, which ask the same question of
// one module each. It is a test rather than a `bin/` check because the answer is
// about this tree's exports, not a surface a hunt would enumerate.
//
// The test reads the tree's source rather than importing the module: importing
// `js/opt.mjs` reaches `js/tron.mjs`, which needs Electron. Reading the literals
// is the same comparison the importer makes, because `import * as Opt` is the
// only spelling the tree uses and the member name is then a literal after a dot.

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
                                  if ([ 'lib', 'node_modules' ].includes(name) || name.startsWith('.'))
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

// The names a module exports: `export function|let|const|var name`, and every
// name in an `export { a, b }` list. A re-export (`export { buf } from ...`) is
// a name the module answers too, so it belongs to the surface the same way.
//
// The brace after `export` is not always a newline and not always one name, and
// both spellings are in this module: `export let inherit, missing` declares two
// on one line. A scan that required `export\n` and read a single identifier
// answered "clean" while the defect sat on the line it could not see -- which is
// what the planted test below is for.
export
function exportsOf
(text) {
  let out, m, re

  out = []
  text = uncommented(text)
  re = /export\s+(?:async\s+)?(function|let|const|var)\s+([^;\n]+)/g
  while ((m = re.exec(text)))
    for (let part of m[ 2 ].split(','))
      out.push(part.trim().split(/[=]/)[ 0 ].trim())
  for (let b of text.matchAll(/export\s*\{([^}]*)\}/g))
    for (let part of b[ 1 ].split(','))
      if (part.trim().length > 0)
        out.push(part.trim().split(/\s+as\s+/).pop().trim())
  return out.filter(n => /^[A-Za-z_$][\w$]*$/.test(n))
}

// Every `Opt.<name>` use in the tree, except inside the module itself.
function uses
() {
  let out, self

  out = new Set()
  self = Path.join('js', 'opt.mjs')
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    for (let m of text.matchAll(/\bOpt\.([A-Za-z_$][\w$]*)/g))
                      out.add(m[ 1 ])
                  })
  return out
}

// A dynamic member access is a use too, and the tree has none: `Opt[ 'get' ]`
// would reach an export without a dot, so a scan that saw only `Opt.name` would
// call that spelling dead while it runs.
function dynamic
() {
  let out

  out = new Set()
  files().forEach(file => {
                    let text

                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    for (let m of text.matchAll(/\bOpt\[\s*'([A-Za-z_$][\w$]*)'\s*\]/g))
                      out.add(m[ 1 ])
                  })
  return out
}

// The exports nothing outside the module names.
export
function unused
() {
  let used

  used = uses()
  dynamic().forEach(n => used.add(n))
  return exportsOf(Fs.readFileSync(Path.join(root, 'js/opt.mjs'), 'utf8'))
    .filter(name => used.has(name) == 0)
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: `declare` is the
// busiest export there is, and the reader must not mistake an export for used
// just because it is written in the module.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(exportsOf('export\nfunction declare\n() {}\nexport\nlet name\n').includes('declare'), true,
        'an export is read')
  equal(used.has('declare'), true, 'the importers are read')
  equal(used.has('inherit'), false, 'the module itself is not a use of its own export')
}

test('opt exports', 'the scan reads exports and their uses', scanSeesTheTree)

function realTreeIsUsed
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of js/opt.mjs is named by an `Opt.<name>` use outside it; ' +
        'these are dead, so nothing can reach them: ' + bad.join(', '))
}

test('opt exports', 'every export of js/opt.mjs has a caller', realTreeIsUsed)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad

  bad = exportsOf('export let inherit, missing\n' +
                  'export\nfunction declare\n() {}\n' +
                  'export\nfunction get\n() {}\n' +
                  'export { buf } from \'./opt-buf.mjs\'')
    .filter(name => [ 'declare', 'get', 'buf' ].includes(name) == 0)
  equal(bad.length, 2, 'the exports nothing names are caught: ' + bad.join(', '))
  equal(bad.includes('inherit'), true, 'the `export let` list is read')
  equal(bad.includes('missing'), true, 'every name of the pair is read')
}

test('opt exports', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
