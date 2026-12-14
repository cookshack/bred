import { equal } from 'node:assert/strict'

import { check } from '../bin/check-ext-libs.mjs'

import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The check's own gate, in the shape test/check-highlight-indent-patch.mjs's is:
// the planted break is caught and names the file and the fix, an extension that
// was never installed is not an error, and the real tree has no audit clean.
//
// The break is a generated lib file the extension reads but the postinstall
// never copied. ext/*/package.json pipes the postinstall through `.READY`, and
// git ignores both that marker and ext/*/lib, so an install that exits 0 having
// copied nothing leaves the extension marked installed with a module that
// cannot import at startup -- and no diff shows either half of it.

let tests

tests = {}

function test
(group, name, cb) {
  tests[ group ] = tests[ group ] || []
  tests[ group ].push({ name, cb })
}

function scratch
(files) {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-ext-libs-'))
  Object.keys(files).forEach(name => writeOne(dir, name, files[ name ]))
  return dir
}

function writeOne
(dir, name, text) {
  let p

  p = Path.join(dir, name)
  Fs.mkdirSync(Path.dirname(p), { recursive: true })
  Fs.writeFileSync(p, text)
}

function checkTree
(files) {
  let dir, errors

  dir = scratch(files)
  try {
    errors = check(dir)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
  return errors
}

// The three shapes the tree reads a generated file with, all in one module:
// ext/rich's marked is a static import, ext/spell's wasm and dictionaries are
// URLs it fetches, and a dynamic import is the shape a plugin split would use.
function rich
() {
  return [ 'import \'./lib/side-effect.js\'',
           'import * as A from \'./lib/static.js\'',
           'import(\'./lib/dynamic.js\')',
           'new URL(\'./lib/asset.wasm\', import.meta.url)',
           'import \'./helper.mjs\'',
           '',
           'export let x' ].join('\n')
}

// A tree that never ran the postinstall has no marker: npm has not said the
// extension is installed, so a missing lib is not a contradiction. The
// highlight-indent and minimap checks answer nothing for the same reason.
function notInstalled
() {
  equal(checkTree({ 'ext/rich/rich.mjs': rich() }).length, 0)
}

test('ext libs', 'a tree with no .READY is not installed, not broken', notInstalled)

// The defect: the postinstall exited 0 without its copy landing, npm touched
// .READY anyway, and the module now imports a file nothing wrote.
function missing
() {
  let errors

  errors = checkTree({ 'ext/rich/.READY': '',
                       'ext/rich/rich.mjs': rich(),
                       'ext/rich/lib/static.js': '',
                       'ext/rich/lib/side-effect.js': '',
                       'ext/rich/lib/dynamic.js': '' })
  equal(errors.length, 1, 'only the missing generated file is reported')
  equal(errors[ 0 ].includes('lib/asset.wasm'), true, 'the message names the file')
  equal(errors[ 0 ].includes('ext/rich/rich.mjs'), true, 'the message names the module that reads it')
  equal(errors[ 0 ].includes('postinstall'), true, 'the message names the fix')
}

test('ext libs', 'a generated file the module reads and the install never wrote is reported', missing)

// Each reader shape is read on its own, so a regex that only knows `from` does
// not pass by finding the other three files.
function shapes
() {
  equal(checkTree({ 'ext/an/.READY': '',
                    'ext/an/an.mjs': rich(),
                    'ext/an/lib/side-effect.js': '',
                    'ext/an/lib/static.js': '',
                    'ext/an/lib/dynamic.js': '',
                    'ext/an/lib/asset.wasm': '' }).length, 0)
  equal(checkTree({ 'ext/an/.READY': '',
                    'ext/an/an.mjs': 'import \'./lib/side-effect.js\'',
                    'ext/an/lib/side-effect.js': '' }).length, 0)
  equal(checkTree({ 'ext/an/.READY': '',
                    'ext/an/an.mjs': 'import \'./lib/side-effect.js\'' }).length, 1)
  equal(checkTree({ 'ext/an/.READY': '',
                    'ext/an/an.mjs': 'import(\'./lib/dynamic.js\')' }).length, 1)
  equal(checkTree({ 'ext/an/.READY': '',
                    'ext/an/an.mjs': 'new URL(\'./lib/asset.wasm\', import.meta.url)' }).length, 1)
}

test('ext libs', 'a static import, a dynamic one and a URL are all read', shapes)

// Only the generated half is the check's business: source next to the module is
// in git, so a missing helper is a broken tree git already reports.
function source
() {
  equal(checkTree({ 'ext/rich/.READY': '',
                    'ext/rich/rich.mjs': 'import \'./helper.mjs\'' }).length, 0)
}

test('ext libs', 'a file outside lib is not the check\'s business', source)

// The check must be clean on the tree it ships in, as the two patch checks are:
// without this the rule could be dead and nothing would notice. A container
// without the extensions' installs answers nothing here, which is also clean.
function realTree
() {
  let root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  equal(check(root).length, 0, 'run node bin/check-ext-libs.mjs for details')
}

test('ext libs', 'the real tree is clean', realTree)

Object.entries(tests).forEach(oneGroup)

function oneGroup
(group) {
  let body

  body = () => group[ 1 ].forEach(oneTest)
  globalThis.describe(group[ 0 ], body)
}

function oneTest
(t) {
  globalThis.it(t.name, t.cb)
}
