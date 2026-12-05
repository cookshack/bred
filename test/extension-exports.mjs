import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Path from 'node:path'
import Url from 'node:url'

// An extension's exports are its surface too, and the rule the sibling tests
// state -- test/{module,wode-view,code-ui,code-util}-exports.mjs -- is the same
// one a directory over: **every export of a module must be named by a use
// outside it**. A name written as an export and then named only inside its own
// module says "reach in and run this", while no caller does.
//
// An extension is the case the js/ tests cannot see, because it is loaded by
// `import()` off a directory rather than by a static import in js/, and the two
// ways the tree reaches into one are not `import * as`:
//
// - `js/ext.mjs` calls `ext.init()` and `ext.free()` on the namespace object, so
//   those two are the lifecycle the loader really does use and are exempt;
// - a caller that wants the extension's work asks the registry for it --
//   `rich = Ext.get('rich')` then `rich.supports(mtype)` in js/open.mjs -- or
//   holds the module in an `import * as` alias (test/minimap.mjs). Both are uses
//   and both are read.
//
// Five were live at 9482433c. ext/ascii/ascii.mjs's `make` builds the table
// buffer and is called from its own command; ext/hex/hex.mjs's `open` reads the
// file and is called from its own; ext/minimap/minimap.mjs's `overCap` decides
// whether a doc is too big for the panel and is called from `make` beside it;
// and ext/syntax-tree/syntax-tree.mjs's `isTree` finds the buffer for a tree name
// and `make` opens it, both called from its own command. Every one is a real
// function the module needs -- the fix is the `export` word, not the function --
// so the rule reports the surface and leaves the code alone.
//
// The population is js/, ext/, bin/ *and* test/, for the reason the siblings
// give: a seam exported on purpose is read by the suite that drives it, and
// test/minimap.mjs does read `make` off a named import. The test reads the
// tree's source rather than importing the extensions: importing one pulls the
// app (`Buf`, `Cmd`, `Pane`) and needs a DOM, and the comparison is what an
// importer does anyway.

let root, tests, modules

tests = {}

root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')

// The modules this file pins, with the directory name the registry knows each
// by -- `Ext.get('hex')`, so `ext/hex/hex.mjs` is `hex`. None is reached as a
// lifecycle-only extension here: every one answers a caller through a member.
modules = [ { file: Path.join('ext', 'ascii', 'ascii.mjs'), name: 'ascii' },
            { file: Path.join('ext', 'hex', 'hex.mjs'), name: 'hex' },
            { file: Path.join('ext', 'minimap', 'minimap.mjs'), name: 'minimap' },
            { file: Path.join('ext', 'syntax-tree', 'syntax-tree.mjs'), name: 'syntax-tree' } ]

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The code the app runs, plus the suite that drives it.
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
  Fs.readdirSync(dir).forEach(name => visit(dir, out, name))
}

function visit
(dir, out, name) {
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
}

// Comments are masked so a commented-out use is not read as a live one, and
// offsets are preserved so nothing shifts.
function uncommented
(text) {
  let chars, i, mode, quoteCh

  chars = text.split('')
  i = 0
  mode = ''
  quoteCh = ''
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
    else if (quoteCh) {
      if (at == '\\')
        i += 1
      else if (at == quoteCh)
        quoteCh = ''
    }
    else if ((at == "'") || (at == '"') || (at == '`'))
      quoteCh = at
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
// `export` line, and an `export { a as b }` block. An extension writes the first
// today; a block appended to one would be a surface the reader missed, so both
// are read -- the same two spellings test/wode-view-exports.mjs reads.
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

function escapeRe
(name) {
  return name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
// The member names `text` reads off the local `alias`, which holds the module.
function membersOn
(out, text, alias) {
  for (let u of text.matchAll(new RegExp('\\b' + alias + '\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)', 'g')))
    out.add(u[ 1 ])
  for (let u of text.matchAll(new RegExp('\\b' + alias + '\\s*\\[\\s*[\'"]([A-Za-z_$][\\w$]*)[\'"]\\s*\\]', 'g')))
    out.add(u[ 1 ])
}

// The member names one file reads off the module at `self`.
function usesIn
(file, self, name) {
  let out, text

  out = new Set()
  text = uncommented(Fs.readFileSync(Path.join(root, file), 'utf8'))
  // `import * as Alias from '.../ext/<name>/<name>.mjs'` then `Alias.member`.
  for (let m of text.matchAll(/import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+'([^']+)'/g))
    if (Path.resolve(Path.dirname(Path.join(root, file)), m[ 2 ]) == Path.join(root, self))
      membersOn(out, text, m[ 1 ])
  // `import { make } from '.../ext/minimap/minimap.mjs'`.
  for (let m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s+'([^']+)'/g)) {
    if ((Path.resolve(Path.dirname(Path.join(root, file)), m[ 2 ]) == Path.join(root, self)) == 0)
      continue
    for (let raw of m[ 1 ].split(',')) {
      let orig

      orig = raw.trim().split(/\s+as\s+/)[ 0 ].trim()
      if (orig.length > 0)
        out.add(orig)
    }
  }
  // `local = Ext.get('<name>')` then `local.member`, which is how js/ reaches
  // into an extension through the registry. The assignment and the use are on
  // different lines, so they are two passes and not one expression.
  for (let m of text.matchAll(new RegExp('([A-Za-z_$][\\w$]*)\\s*=\\s*Ext\\s*\\.\\s*get\\(\\s*[\'"]' + escapeRe(name) + '[\'"]\\s*\\)', 'g')))
    membersOn(out, text, m[ 1 ])
  // `Ext.get('<name>').member` and `Ext.get('<name>')?.member` directly.
  for (let m of text.matchAll(new RegExp('Ext\\s*\\.\\s*get\\(\\s*[\'"]' + escapeRe(name) + '[\'"]\\s*\\)\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)', 'g')))
    out.add(m[ 1 ])
  return out
}

// Every member of the extension at `self` named from outside it.
function uses
(name, self) {
  let out

  out = new Set()
  files().forEach(file => {
                    if (file == self)
                      return
                    usesIn(file, self, name).forEach(n => out.add(n))
                  })
  return out
}

// The exports nothing outside the module names, with `init` and `free` exempt:
// js/ext.mjs calls those two off the namespace object as `ext.init()` /
// `ext.free()`, which are lifecycle rather than the module's API. The exemption
// is narrow on purpose -- a module that only ever offers those two still has its
// other exports checked.
function unused
(mod) {
  let used

  used = uses(mod.name, mod.file)
  return exportsOf(Fs.readFileSync(Path.join(root, mod.file), 'utf8'))
    .filter(name => [ 'init', 'free' ].includes(name) == 0)
    .filter(name => used.has(name) == 0)
    .sort()
}

// The scan has to see both sides, or "clean" means nothing: `make` is reached
// from test/minimap.mjs by a named import, `supports` from js/open.mjs off the
// registry, and neither is the module being asked about.
function scanSeesTheTree
() {
  let used

  used = uses('minimap', Path.join('ext', 'minimap', 'minimap.mjs'))
  equal(used.has('make'), true, 'a named import is a use')
  equal(used.has('overCap'), false, 'the module names its own helper')
  used = uses('rich', Path.join('ext', 'rich', 'rich.mjs'))
  equal(used.has('supports'), true, 'Ext.get("<name>").member is a use')
  equal(used.has('open'), true, 'so is the sibling call js/open.mjs makes on it')
}

test('extension exports', 'the scan reads both import spellings and the Ext registry', scanSeesTheTree)

function eachExportHasAReader
() {
  let bad

  bad = []
  modules.forEach(mod => {
                    let dead

                    dead = unused(mod)
                    if (dead.length > 0)
                      bad.push(mod.file + ': ' + dead.join(', '))
                  })
  equal(bad.join('; '), '',
        'every export of these extensions is named by a use outside it; these are dead, so nothing can run them: ' +
        bad.join('; '))
}

test('extension exports', 'every export of the pinned extensions has a reader outside it', eachExportHasAReader)

// A planted copy of the defect is caught and named, so this rule is shown to be
// able to fail rather than only ever passing. The names are the ones the dead
// exports were, so the unit is the item as well as the mechanism.
function plantedIsCaught
() {
  let bad, names

  names = exportsOf('export\nfunction make\n() {}\nexport\nfunction init\n() {}\n' +
                    'export\nfunction free\n() {}\nexport\nfunction overCap\n() {}\n')
  bad = names
    .filter(name => [ 'init', 'free' ].includes(name) == 0)
    .filter(name => [ 'make', 'overCap' ].includes(name))
  equal(bad.sort().join(','), 'make,overCap', 'the exports this rule was written for')
}

test('extension exports', 'a planted unused extension export is caught', plantedIsCaught)

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
