import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'

// A module's exports are its surface, and a surface nothing calls is dead code
// that reads as a live feature.
//
// js/Menu.mjs is the menu's surface: `add` appends an entry to a menu the spec
// built, `make` builds the bar, and both have callers (`js/win.mjs` and
// ext/samples/samples.mjs for `add`, `Win.add` for `make`). It also re-exported
// `item`, `line` and `menu0` from js/menu-common.mjs, and nothing names any of
// the three as a member of Menu: the callers of those helpers spell them
// `MenuCommon.item`, `MenuCommon.line` and `MenuCommon.menu0` in js/menu.mjs,
// which is the module that builds the rows. `git log --all -S'Menu.item'` finds
// no commit that ever had a caller either, so this is a vacancy rather than one
// a caller might still arrive for.
//
// It is the same defect as ch310's `Buf.clear`, ch312's `Tab.every` and ch313's
// `Frame.forEach`: an export that made an API look complete and could never run.
// The three go rather than a caller being invented for them -- js/menu-common.mjs
// still exports them, and js/menu.mjs is their one caller.
//
// The rule is one sentence -- **every export of js/Menu.mjs must be named by a
// `Menu.<name>` use outside the module** -- and it is the sibling of
// test/tab-exports.mjs's rule for js/tab.mjs, test/buf-exports.mjs's for
// js/Buf.mjs, test/frame-exports.mjs's for js/frame.mjs, test/panel.mjs's for
// js/panel.mjs and test/subagent-exports.mjs's for ext/code/subagent.mjs.
//
// The test reads the tree's source rather than importing the module: importing a
// menu needs the app. Reading the literals is the same comparison the importer
// makes, because `import * as Menu` is the spelling the tree uses and the member
// name is then a literal after a dot.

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

// The names js/Menu.mjs exports, from both spellings the tree uses: a function
// declared under an `export` line, and an `export { a, b as c }` list.
function exportsOf
(text) {
  let out, m, re

  out = []
  re = /export\s*\n(function|let|const)\s+([A-Za-z_$][\w$]*)/g
  while ((m = re.exec(uncommented(text))))
    out.push(m[ 2 ])
  re = /export\s*\{([^}]*)\}/g
  while ((m = re.exec(uncommented(text))))
    m[ 1 ].split(',').forEach(part => {
                                let bits

                                bits = part.trim().split(/\s+as\s+/)
                                if (bits[ 0 ])
                                  out.push(bits[ bits.length - 1 ].trim())
                              })
  return out
}

// Every `Menu.<name>` use in the tree, except inside the module itself.
function uses
() {
  let out, self

  out = new Set()
  self = Path.join('js', 'Menu.mjs')
  files().forEach(file => {
                    let text

                    if (file == self)
                      return
                    text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
                    for (let m of text.matchAll(/\bMenu\.([A-Za-z_$][\w$]*)/g))
                      out.add(m[ 1 ])
                  })
  return out
}

// The exports nothing outside the module names.
function unused
() {
  let used

  used = uses()
  return exportsOf(Fs.readFileSync(Path.join(root, 'js/Menu.mjs'), 'utf8'))
    .filter(name => used.has(name) == 0)
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: `add` is the export
// the app imports, and the reader must not mistake it for used just because it
// is written in the module.
function scanSeesTheTree
() {
  let used

  used = uses()
  equal(exportsOf('export\nfunction add\n() {}\nexport\nlet name\n').includes('add'), true,
        'an export is read')
  equal(exportsOf("export { item, line } from './x.mjs'").includes('item'), true,
        'a re-export list is read')
  equal(used.has('add'), true, 'the importers are read')
  equal(used.has('make'), true, 'the sibling that has callers is read')
}

test('menu', 'the scan reads exports and their uses', scanSeesTheTree)

function realTreeIsUsed
() {
  let bad

  bad = unused()
  equal(bad.length, 0,
        'every export of js/Menu.mjs is named by a `Menu.<name>` use outside it; ' +
        'these are dead, so nothing can run them: ' + bad.join(', '))
}

test('menu', 'every export of js/Menu.mjs has a caller', realTreeIsUsed)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing.
function plantedIsCaught
() {
  let bad

  bad = exportsOf('export\nfunction line\n() {}\nexport\nfunction add\n() {}')
    .filter(name => [ 'add' ].includes(name) == 0)
  equal(bad.length, 1, 'an export nothing names is caught')
  equal(bad[ 0 ], 'line', 'the export this rule was written for')
}

test('menu', 'a planted unused export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
