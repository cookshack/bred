import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The check's own gate, in the shape test/check-tron-callbacks.mjs's is: a
// planted break is caught and named, and the real tree is clean. A check that
// only ever prints nothing is not evidence of anything.
//
// `bin/check-tron-promises.mjs` is loaded lazily, inside the tests that need it.
// The merge gate checks a lane's tests out onto base, so at base that module
// does not exist yet -- a static import would fail the whole file at load, and
// the red run would report "module not found" instead of the defect. The first
// test below reads `ext/query/query.mjs` directly for that reason: it is the
// one that fails at base, and it fails on the two call sites the row is about.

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

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-tron-pr-'))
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

async function checkTree
(files) {
  let dir, errors, mod

  mod = await import('../bin/check-tron-promises.mjs')
  dir = scratch(files)
  try {
    errors = mod.check(dir)
  }
  finally {
    Fs.rmSync(dir, { recursive: true, force: true })
  }
  return errors
}

function root
() {
  return Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
}

// The text of the expression that starts at `needle`: the call itself and every
// `.name(...)` link applied to it, found by jumping whole bracket groups so a
// link inside a callback is not read as part of the chain. This is deliberately
// not the check's own scanner: the pin has to be independent of the module it
// introduces, so it is red at base on the defect itself.
function callTail
(text, needle) {
  let i, open, depth, close

  i = text.indexOf(needle)
  if (i < 0)
    return ''
  open = text.indexOf('(', i)
  depth = 0
  close = open
  while (close < text.length) {
    if (text[ close ] == '(')
      depth += 1
    else if (text[ close ] == ')') {
      depth -= 1
      if (depth == 0) {
        close += 1
        break
      }
    }
    close += 1
  }
  while (1) {
    let m

    m = /^\s*\.\s*[A-Za-z_$][\w$]*\s*\(/.exec(text.slice(close))
    if (m == undefined)
      return text.slice(i, close)
    depth = 0
    close += m[ 0 ].length - 1
    while (close < text.length) {
      if (text[ close ] == '(')
        depth += 1
      else if (text[ close ] == ')') {
        depth -= 1
        if (depth == 0) {
          close += 1
          break
        }
      }
      close += 1
    }
  }
}

// The two live drops this row was filed for, read straight from the source: a
// search leaves no saved history when the profile db rejects, and a suggest
// read loses its rejection the same way. Asserting the handler is on the call's
// own expression keeps the pin independent of the check.
function queryHistory
() {
  let text

  text = Fs.readFileSync(Path.join(root(), 'ext/query/query.mjs'), 'utf8')
  equal(callTail(text, "Tron.acmd('profile.hist.add'").includes('.catch('), true,
        'the search history save must handle its rejection, or a failed write says nothing')
  equal(callTail(text, "Tron.acmd('profile.hist.suggest'").includes('.catch('), true,
        'the suggest read must handle its rejection, or a failed read says nothing')
}

test('tron-promises', 'the query history sites it shipped with handle their rejection', queryHistory)

// A bare profile call is the shape both live sites had.
async function bare
() {
  let errors

  errors = await checkTree({ 'js/b.mjs': 'Tron.acmd("profile.hist.add", [ "q" ])\n' })
  equal(errors.length, 1, 'a profile promise nobody handles is reported')
  equal(errors[ 0 ].includes('profile.hist.add'), true, 'and the message names the channel')
  equal(errors[ 0 ].includes(':1:'), true, 'and the line')
}

test('tron-promises', 'a bare profile call is reported with its channel and line', bare)

// A one-argument then is not a rejection handler.
async function oneArgThen
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             'Tron.acmd("profile.hist.suggest", [ "q" ])\n' +
                             '  .then(data => data)\n' })
  equal(errors.length, 1, 'a then with no rejection argument drops the failure')
}

test('tron-promises', 'a one-argument then is not a rejection handler', oneArgThen)

// Every shape the tree uses to handle a rejection is accepted.
async function accepted
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             'Tron.acmd("profile.prompt.add", [ "n", "x" ])\n' +
                             '  .catch(err => console.warn(err.message))\n' +
                             'Tron.acmd("profile.hist.get").then(data => data,\n' +
                             '                                   err => console.warn(err.message))\n' +
                             'Tron.acmd("profile.prompt.add", [ "n", "x" ])\n' +
                             '  .then(data => data)\n' +
                             '  .catch(err => console.warn(err.message))\n' +
                             'async function f ()\n' +
                             '{\n' +
                             '  await Tron.acmd("profile.hist.add", [ "q" ])\n' +
                             '}\n' +
                             'function g ()\n' +
                             '{\n' +
                             '  return Tron.acmd("profile.hist.add", [ "q" ])\n' +
                             '}\n' })
  equal(errors.length, 0, 'catch, a two-argument then, await and return all handle it')
}

test('tron-promises', 'catch, a two-argument then, await and return are accepted', accepted)

// The scope is the profile channel: the fire-and-forget callers are deliberate.
async function outOfScope
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             'Tron.acmd("hover.on", [ "x" ])\n' +
                             'Tron.acmd("browse.pass", [ 1, {} ])\n' +
                             'Tron.acmd("code.close", [ 1 ])\n' })
  equal(errors.length, 0, 'a non-profile call is not this rule\'s')
}

test('tron-promises', 'a non-profile call is out of scope', outOfScope)

// A channel built at run time cannot be scoped from the source.
async function computed
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             'Tron.acmd("profile." + kind, [ "x" ])\n' })
  equal(errors.length, 0, 'a computed channel is skipped rather than guessed at')
}

test('tron-promises', 'a channel built at run time is skipped', computed)

// A commented-out call and a mention inside a string are not live.
async function notLive
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             '// Tron.acmd("profile.hist.add", [ "q" ])\n' +
                             'Mess.say(\'Tron.acmd("profile.hist.add", [])\')\n' +
                             '/* Tron.acmd("profile.hist.suggest", [ "q" ]) */\n' })
  equal(errors.length, 0, 'a commented-out call is not checked')
}

test('tron-promises', 'a commented-out call is not checked', notLive)

// The scan has to see the tree it is about, or "clean" means nothing.
async function scanSeesTheTree
() {
  let mod, files

  mod = await import('../bin/check-tron-promises.mjs')
  files = mod.collect(root())
  equal(files.includes('js/hist.mjs'), true, 'js/ is scanned')
  equal(files.includes('ext/query/query.mjs'), true, 'ext/ is scanned')
  equal(files.some(f => f.includes('node_modules')), false, 'vendored code is not')
}

test('tron-promises', 'the scan reads js/ and ext/', scanSeesTheTree)

// The check must be clean on the tree it ships in, as the other two are.
async function realTree
() {
  let mod

  mod = await import('../bin/check-tron-promises.mjs')
  equal(mod.check(root()).length, 0, 'run node bin/check-tron-promises.mjs for details')
}

test('tron-promises', 'the real tree is clean', realTree)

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
