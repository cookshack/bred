import { equal } from 'node:assert/strict'

import { check } from '../bin/check-modules.mjs'
import { spawnSync } from 'node:child_process'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The gate's own gate, in the shape test/check-hooks.mjs's is: each way
// node_modules can disagree with package-lock.json is caught and named, and
// --fix is shown to ask npm and to report what came of it.
//
// There is no "the real tree is clean" case here, unlike the hooks test: this
// check exists to fail on a tree that is genuinely stale, and a checkout whose
// last `npm install` predates a lock change is exactly that.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function rm
(dir) {
  Fs.rmSync(dir, { recursive: true, force: true })
}

// packages is { name: version } or { name: { version, optional } }; a version
// of null is a lock entry with no version (a `link`), which the check has
// nothing to compare for.
function write
(dir, name, versions) {
  let out, names

  out = {}
  names = Object.keys(versions)
  for (let i = 0; i < names.length; i += 1) {
    let entry, want

    want = versions[ names[ i ] ]
    entry = {}
    if (want == null) {
    }
    else if (typeof want == 'object')
      entry = { ...want }
    else
      entry.version = want
    out[ 'node_modules/' + names[ i ] ] = entry
  }
  Fs.writeFileSync(Path.join(dir, name), JSON.stringify({ packages: out }))
}

function fixture
(lock, installed) {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-modules-'))
  if (lock)
    write(dir, 'package-lock.json', lock)
  if (installed) {
    Fs.mkdirSync(Path.join(dir, 'node_modules'))
    write(dir, Path.join('node_modules', '.package-lock.json'), installed)
  }
  return dir
}

function script
() {
  return Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..', 'bin', 'check-modules.mjs')
}

// A stand-in npm, so the --fix cases prove the wiring without a real install.
function stubNpm
(body) {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-modules-bin-'))
  Fs.writeFileSync(Path.join(dir, 'npm'), '#!/bin/sh\n' + body + '\n', { mode: 0o755 })
  return dir
}

function run
(dir, bin) {
  return spawnSync(process.execPath, [ script(), '--fix' ],
                   { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: bin + ':' + process.env.PATH } })
}

function matchPasses
() {
  let dir

  dir = fixture({ a: '1.0.0' }, { a: '1.0.0' })
  try {
    equal(check(dir).length, 0)
  }
  finally {
    rm(dir)
  }
}

// The bug: the lock moved and the tree did not, so the suite read 1.6.3 while
// the lock asked for 1.8.3, and the failure surfaced as a markdown link whose
// port was missing.
function oldTreeIsNamed
() {
  let dir

  dir = fixture({ '@lezer/markdown': '1.8.3' }, { '@lezer/markdown': '1.6.3' })
  try {
    let errors

    errors = check(dir)
    equal(errors.length, 1)
    equal(errors[ 0 ].includes('@lezer/markdown'), true, errors[ 0 ])
    equal(errors[ 0 ].includes('1.6.3'), true, errors[ 0 ])
    equal(errors[ 0 ].includes('1.8.3'), true, errors[ 0 ])
  }
  finally {
    rm(dir)
  }
}

function missingInstallIsNamed
() {
  let dir

  dir = fixture({ a: '1.0.0' }, null)
  try {
    let errors

    errors = check(dir)
    equal(errors.length, 1)
    equal(errors[ 0 ].includes('npm install'), true, errors[ 0 ])
  }
  finally {
    rm(dir)
  }
}

// npm records optional deps for every platform; the ones for other platforms
// are in the lock and not on disk, and are not stale.
function lockOnlyEntryPasses
() {
  let dir

  dir = fixture({ a: '1.0.0', '@rollup/rollup-darwin-arm64': { version: '4.60.4', optional: true } }, { a: '1.0.0' })
  try {
    equal(check(dir).length, 0)
  }
  finally {
    rm(dir)
  }
}

// The katex shape: a commit moved the lock and the tree was never installed
// after it. The old one-way walk saw nothing to report, so bin/bred treated the
// moved hash as a `make prep` case and the cp for the missing package failed.
function missingLockEntryIsNamed
() {
  let dir

  dir = fixture({ a: '1.0.0', katex: '0.19.1' }, { a: '1.0.0' })
  try {
    let errors

    errors = check(dir)
    equal(errors.length, 1)
    equal(errors[ 0 ].includes('node_modules/katex'), true, errors[ 0 ])
    equal(errors[ 0 ].includes('not installed'), true, errors[ 0 ])
  }
  finally {
    rm(dir)
  }
}

function extraneousIsNamed
() {
  let dir

  dir = fixture({ a: '1.0.0' }, { a: '1.0.0', b: '2.0.0' })
  try {
    let errors

    errors = check(dir)
    equal(errors.length, 1)
    equal(errors[ 0 ].includes('node_modules/b'), true, errors[ 0 ])
    equal(errors[ 0 ].includes('does not list'), true, errors[ 0 ])
  }
  finally {
    rm(dir)
  }
}

function linkEntryPasses
() {
  let dir

  dir = fixture({ a: null }, { a: null })
  try {
    equal(check(dir).length, 0)
  }
  finally {
    rm(dir)
  }
}

function noLockIsNamed
() {
  let dir

  dir = fixture(null, { a: '1.0.0' })
  try {
    let errors

    errors = check(dir)
    equal(errors.length, 1)
    equal(errors[ 0 ].includes('package-lock.json'), true, errors[ 0 ])
  }
  finally {
    rm(dir)
  }
}

// --fix is what bin/bred and js/main.mjs run: 1 means "I installed, restart",
// so a caller with a window open knows the tree changed under it.
function fixInstallsAndReports
() {
  let dir, bin

  dir = fixture({ a: '2.0.0' }, { a: '1.0.0' })
  bin = stubNpm('cp node_modules/.package-lock.json.fixed node_modules/.package-lock.json')
  try {
    let res

    write(dir, Path.join('node_modules', '.package-lock.json.fixed'), { a: '2.0.0' })
    res = run(dir, bin)
    equal(res.status, 1, 'a repaired tree exits 1: ' + res.stdout + res.stderr)
    equal(check(dir).length, 0)
  }
  finally {
    rm(dir)
    rm(bin)
  }
}

// --fix on a tree missing a package installs it and reports the repair, which
// is the bin/bred path: check first, and the install's postinstall preps.
function fixInstallsMissingPackage
() {
  let dir, bin

  dir = fixture({ a: '2.0.0', b: '1.0.0' }, { a: '2.0.0' })
  bin = stubNpm('cp node_modules/.package-lock.json.fixed node_modules/.package-lock.json')
  try {
    let res

    write(dir, Path.join('node_modules', '.package-lock.json.fixed'), { a: '2.0.0', b: '1.0.0' })
    res = run(dir, bin)
    equal(res.status, 1, 'a repaired tree exits 1: ' + res.stdout + res.stderr)
    equal(check(dir).length, 0)
  }
  finally {
    rm(dir)
    rm(bin)
  }
}

function fixThatDoesNothingFails
() {
  let dir, bin

  dir = fixture({ a: '2.0.0' }, { a: '1.0.0' })
  bin = stubNpm('exit 0')
  try {
    let res

    res = run(dir, bin)
    equal(res.status, 2, 'an install that settles nothing exits 2: ' + res.stdout + res.stderr)
  }
  finally {
    rm(dir)
    rm(bin)
  }
}

function fixOnCleanTreeDoesNotRunNpm
() {
  let dir, bin

  dir = fixture({ a: '1.0.0' }, { a: '1.0.0' })
  bin = stubNpm('echo ran > npm-ran')
  try {
    let res

    res = run(dir, bin)
    equal(res.status, 0)
    equal(Fs.existsSync(Path.join(dir, 'npm-ran')), false, 'a clean tree installs nothing')
  }
  finally {
    rm(dir)
    rm(bin)
  }
}

test('modules', 'a tree that matches the lock passes', matchPasses)
test('modules', 'a tree behind the lock is named with both versions', oldTreeIsNamed)
test('modules', 'a missing install is named with the command to fix it', missingInstallIsNamed)
test('modules', 'a lock-only optional dep is not stale', lockOnlyEntryPasses)
test('modules', 'a lock entry the tree never installed is named', missingLockEntryIsNamed)
test('modules', 'an installed package the lock does not list is named', extraneousIsNamed)
test('modules', 'an entry with no version is not compared', linkEntryPasses)
test('modules', 'a missing package-lock.json is named', noLockIsNamed)
test('modules', '--fix installs and exits 1 so the app restarts', fixInstallsAndReports)
test('modules', '--fix installs a missing package and exits 1', fixInstallsMissingPackage)
test('modules', '--fix that settles nothing exits 2', fixThatDoesNothingFails)
test('modules', '--fix on a clean tree does not run npm', fixOnCleanTreeDoesNotRunNpm)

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
