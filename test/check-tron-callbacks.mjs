import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The check's own gate, in the shape test/check-mess-args.mjs's is: a planted
// break is caught and named, and the real tree is clean. A check that only ever
// prints nothing is not evidence of anything.
//
// `bin/check-tron-callbacks.mjs` is loaded lazily, inside the tests that need
// it. The merge gate checks a lane's tests out onto base, so at base that module
// does not exist yet -- a static import would fail the whole file at load, and
// the red run would report "module not found" instead of the defect. The first
// test below reads `js/bred.mjs` directly for that reason: it is the one that
// fails at base, and it fails on the `init.load` callback the row is about.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function scratch
(files) {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-tron-cb-'))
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

  mod = await import('../bin/check-tron-callbacks.mjs')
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

// The call site this row was filed for, read straight from the source: a failed
// callback used to test its payload before it looked at `err`, and on the reject
// path `Tron.cmd` calls back with no payload at all, so the one branch written to
// report the failure threw a TypeError instead. `init.load` was the call site the
// row named; it is gone (`doc/Init.md` -- startup code is an extension now), and
// the check itself is general, so this pin reads a site that is still here.
//
// `file.exists` is the right one: it is called with a callback by the loader and
// by `start3`, and losing it would take the extension style with it.
function errBeforePayload
() {
  let text, lines, start, body, errAt, dataAt

  text = Fs.readFileSync(Path.join(root(), 'js/ext.mjs'), 'utf8')
  lines = text.split('\n')
  start = lines.findIndex(l => /Tron\.cmd\(\s*'file\.exists'/.test(l))
  equal(start >= 0, true, 'the file.exists call is still there')
  // the callback body, up to its closing line, with comments removed so the note
  // that documents the fix neither hides nor fakes the order
  body = lines.slice(start, start + 12).join('\n')
  body = body.replace(/\/\/[^\n]*/g, '')
  errAt = body.search(/if\s*\(\s*err\s*\)/)
  dataAt = body.search(/data\??\.exists/)
  equal(errAt >= 0, true, 'the callback tests err')
  equal(dataAt >= 0, true, 'and reads its payload')
  equal(errAt < dataAt, true,
        'the callback tests err before its payload, which is undefined on the reject path: ' +
        lines.slice(start, start + 12).map(l => l.trim()).join(' | '))
}

test('startup', 'a callback tests err before its payload', errBeforePayload)

// The bug the check exists for: the reject path carries no payload, so the
// branch that was meant to report the failure is the branch that crashes.
async function payloadFirst
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             "Tron.cmd('init.load', [], (err, data) => {\n" +
                                 '  if (data.exist == 0)\n' +
                                 "    Mess.say('missing')\n" +
                                 '  else if (err)\n' +
                                 '    Mess.yell(err.message)\n' +
                                 '})\n' })
  equal(errors.length, 1, 'one payload-first callback')
  equal(errors[ 0 ].includes('js/b.mjs'), true, 'names the file')
  equal(errors[ 0 ].includes(':2'), true, 'names the line')
  equal(errors[ 0 ].includes('init.load'), true, 'names the command')
}

test('tron-callbacks', 'a callback that branches on its payload before err is reported',
     payloadFirst)

// err first is the whole fix, so it must not be reported.
async function errFirst
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             "Tron.cmd('init.load', [], (err, data) => {\n" +
                                 '  if (err)\n' +
                                 '    Mess.yell(err.message)\n' +
                                 '  else if (data.exist == 0)\n' +
                                 "    Mess.say('missing')\n" +
                                 '})\n' })
  equal(errors.length, 0, 'err checked first')
}

test('tron-callbacks', 'a callback that tests err first is not reported', errFirst)

// `cmd1` calls `cb(err)` on reject the same way `cmd` does, so it is the same
// rule; a check that only knew `cmd` would miss half the bridge.
async function cmd1Too
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             "Tron.cmd1('file.stat', path, (err, data) => {\n" +
                                 '  if (data.mode == 0)\n' +
                                 "    Mess.say('none')\n" +
                                 '  if (err)\n' +
                                 '    Mess.yell(err.message)\n' +
                                 '})\n' })
  equal(errors.length, 1, 'cmd1 is checked too')
}

test('tron-callbacks', 'cmd1 callbacks are checked the same way', cmd1Too)

// `Tron.on` always passes its event: `cb(d.err, d)`, so the payload is there on
// the failure path too and testing it first is not the defect this rule is
// about. A check that fired on `on` would file every listener in the tree.
async function onIsNotCmd
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             "Tron.on('lsp', (err, data) => {\n" +
                                 '  if (data.log)\n' +
                                 '    Mess.log(data.log)\n' +
                                 '  if (err)\n' +
                                 '    Mess.yell(err.message)\n' +
                                 '})\n' })
  equal(errors.length, 0, 'Tron.on always has its event')
}

test('tron-callbacks', 'a Tron.on listener is not this rule\'s', onIsNotCmd)

// A guarded read cannot throw: `data?.exist` is the safe spelling, and a rule
// that filed it would be wrong about the thing it exists to catch.
async function optionalChain
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             "Tron.cmd('init.load', [], (err, data) => {\n" +
                                 '  if (data?.exist == 0)\n' +
                                 "    Mess.say('missing')\n" +
                                 '  if (err)\n' +
                                 '    Mess.yell(err.message)\n' +
                                 '})\n' })
  equal(errors.length, 0, 'an optional-chained read is guarded')
}

test('tron-callbacks', 'a payload read through optional chaining is not reported', optionalChain)

// A callback that names only err has no payload to read, and one that names only
// the payload has no err to test; neither is this rule's.
async function arities
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             "Tron.cmd('quit', [], err => Mess.yell(err.message))\n" +
                             "Tron.cmd('quit', [], () => Mess.yell('done'))\n" })
  equal(errors.length, 0, 'one-parameter and no-parameter callbacks are skipped')
}

test('tron-callbacks', 'a callback without both err and a payload is skipped', arities)

// The same two defects in a comment must not count: a commented-out callback is
// not live, and the tree documents the fix next to the code.
async function commented
() {
  let errors

  errors = await checkTree({ 'js/b.mjs':
                             "// Tron.cmd('init.load', [], (err, data) => { if (data.exist) 0 })\n" })
  equal(errors.length, 0, 'a commented-out call is not checked')
}

test('tron-callbacks', 'a commented-out callback is not checked', commented)

// The scan has to see the tree it is about, or "clean" means nothing.
async function scanSeesTheTree
() {
  let mod, files

  mod = await import('../bin/check-tron-callbacks.mjs')
  files = mod.collect(root())
  equal(files.includes('js/bred.mjs'), true, 'js/ is scanned')
  equal(files.includes('ext/code/code.mjs'), true, 'ext/ is scanned')
  equal(files.some(f => f.includes('node_modules')), false, 'vendored code is not')
}

test('tron-callbacks', 'the scan reads js/ and ext/', scanSeesTheTree)

// The check must be clean on the tree it ships in, as the other two are.
async function realTree
() {
  let mod

  mod = await import('../bin/check-tron-callbacks.mjs')
  equal(mod.check(root()).length, 0, 'run node bin/check-tron-callbacks.mjs for details')
}

test('tron-callbacks', 'the real tree is clean', realTree)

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
