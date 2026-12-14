import { equal } from 'node:assert/strict'

import { check } from '../bin/check-highlight-indent-patch.mjs'

import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The check's own gate, in the shape test/check-namespaces.mjs's is: the planted
// break is caught and names the file and the fix, the patched lib is clean, and
// the real tree has no audit clean.
//
// The break is the upstream value the postinstall seds away. ext/highlight-indent
// generates its lib from node_modules and git ignores it, so a marker file this
// check cannot see is a patch that ran nowhere, which is exactly how the
// minimap's lib sat unpatched for a year (bin/check-minimap-patch.mjs).

let tests, libPath

tests = {}
libPath = 'ext/highlight-indent/lib/@replit/codemirror-indentation-markers.js'

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function scratch
(files) {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-indent-patch-'))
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

function checkLib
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

// The two spellings the sed changes, cut down to the decoration spec it lives
// in: the same `zIndex` under the same selector rules, so the fixture is the
// shape the check reads rather than a string that only exists to be found.
function lib
(zIndex) {
  return [ 'const baseTheme = EditorView.baseTheme({',
           '    ".cm-indent-markers::before": {',
           '        position: "absolute",',
           '        zIndex: ' + zIndex + ',',
           '    },',
           '});' ].join('\n')
}

// A checkout that never installed the extension has no generated lib, and that
// is not a stale one: the minimap check answers nothing for the same reason.
function notInstalled
() {
  equal(checkLib({}).length, 0)
}

test('highlight-indent patch', 'no generated lib is not an error', notInstalled)

// The defect: regenerated from an upstream whose spelling moved, so the
// postinstall's sed matched nothing and left the guides behind the line.
function unpatched
() {
  let errors

  errors = checkLib({ [ libPath ]: lib("'-1'") })
  equal(errors.length, 1, 'the unpatched lib is reported')
  equal(errors[ 0 ].includes(libPath), true, 'the message names the file')
  equal(errors[ 0 ].includes('postinstall'), true, 'the message names the fix')
}

test('highlight-indent patch', 'a lib the sed never reached is reported', unpatched)

function patched
() {
  equal(checkLib({ [ libPath ]: lib("'var(--z-indent-marker)'") }).length, 0)
}

test('highlight-indent patch', 'the patched lib is clean', patched)

// The check must be clean on the tree it ships in, as the minimap's and the
// namespaces' are: without this the rule could be dead and nothing would notice.
// A container without the extension answers nothing here, which is also clean.
function realTree
() {
  let root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  equal(check(root).length, 0, 'run node bin/check-highlight-indent-patch.mjs for details')
}

test('highlight-indent patch', 'the real tree is clean', realTree)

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
