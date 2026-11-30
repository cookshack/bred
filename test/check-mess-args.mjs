import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The check's own gate, in the shape test/check-dispatch.mjs's is: a planted
// break is caught and named, and the real tree is clean. A check that only ever
// prints nothing is not evidence of anything.
//
// `bin/check-mess-args.mjs` is loaded lazily, inside the tests that need it. The
// merge gate checks a lane's tests out onto base, so at base that module does
// not exist yet -- a static import would fail the whole file at load, and the
// red run would report "module not found" instead of the defect. The first test
// below reads `js/bred.mjs` directly for that reason: it is the one that fails
// at base, and it fails on the two calls the row is about.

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

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-mess-args-'))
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

// `js/mess.mjs` is read for its arities, so every scratch tree needs one: the
// stub declares the two shapes the planted calls need.
function messSource
() {
  return 'export\nfunction yell\n(msg) {\n}\n' +
         'export\nfunction say\n(msg, spec) {\n}\n'
}

async function checkTree
(files) {
  let dir, errors, mod

  files = { 'js/mess.mjs': messSource(), ...files }
  mod = await import('../bin/check-mess-args.mjs')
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

// The two call sites this row was filed for, read straight from the source: a
// failed init.js load or paths fetch used to report the message and drop the
// reason. Asserting on the text keeps this pin independent of the check it
// introduces, so it is red at base on the defect itself.
function startupCalls
() {
  let text, lines, bad

  text = Fs.readFileSync(Path.join(root(), 'js/bred.mjs'), 'utf8')
  lines = text.split('\n').filter(l => /\bMess\.yell\('/.test(l))
  bad = lines.filter(l => /\bMess\.yell\(\s*'[^']*'\s*,/.test(l))
  equal(bad.length, 0,
        'a Mess.yell call passes a second argument that yell drops: ' + bad.map(l => l.trim()).join(' | '))
  equal(lines.length >= 2, true, 'the startup yell calls are still there')
}

test('startup', 'a failed load reports its reason, not just the message', startupCalls)

// The bug the check exists for: the reasoning after the colon was silently
// dropped on the one path where it matters most.
async function droppedReason
() {
  let errors

  errors = await checkTree({ 'js/b.mjs': "import * as Mess from '../js/mess.mjs'\n" +
                                         "Mess.yell('Error loading init: ', err.message)\n" })
  equal(errors.length, 1, 'one over-arity call')
  equal(errors[ 0 ].includes('Mess.yell'), true, 'names the member')
  equal(errors[ 0 ].includes('js/b.mjs'), true, 'names the file')
  equal(errors[ 0 ].includes(':2'), true, 'names the line')
  equal(errors[ 0 ].includes('err.message'), true, 'names the dropped argument')
}

test('mess-args', 'a call passing more than the function takes is reported with file and line',
     droppedReason)

// Both startup paths this row was filed for, so a regression in either is
// caught from this file rather than from a runtime TypeError.
async function bothStartupCalls
() {
  let errors, text

  text = "import * as Mess from '../js/mess.mjs'\n" +
         "Mess.yell('Error loading init: ', err.message)\n" +
         "Mess.yell('Err getting dirs: ', err.message)\n"
  errors = await checkTree({ 'js/bred.mjs': text })
  equal(errors.length, 2, 'both call sites')
}

test('mess-args', 'both startup failure paths are caught', bothStartupCalls)

// The rule counts the module's own declarations, because `say` really does take
// a second argument. A check that assumed one would file the tree at once.
async function secondArgumentIsLegal
() {
  let errors

  errors = await checkTree({ 'js/b.mjs': "import * as Mess from '../js/mess.mjs'\n" +
                                         "Mess.say('found', { file: 'a' })\n" +
                                         "Mess.yell('only one')\n" })
  equal(errors.length, 0, 'say takes two, yell takes one')
}

test('mess-args', 'a call within the declared arity is not reported', secondArgumentIsLegal)

// The arity reader has to read the style this tree writes, or every call would
// look legal against `undefined`.
async function arityReader
() {
  let arities, mod

  mod = await import('../bin/check-mess-args.mjs')
  arities = mod.aritiesOf('export\nfunction one\n() {\n}\n' +
                           'export\nfunction two\n(msg) {\n}\n' +
                           'export\nfunction three\n(msg, spec) {\n}\n' +
                           'export\nfunction four\n(a, b, c) {\n}\n' +
                           'export\nfunction doc\n(msg, // the spec\n                     spec) {\n}\n')
  equal(arities.get('one'), 0, 'no parameters')
  equal(arities.get('two'), 1, 'one parameter')
  equal(arities.get('three'), 2, 'two parameters')
  equal(arities.get('four'), 3, 'three parameters')
  equal(arities.get('doc'), 2, 'a comment in the parameter list is not a parameter')
}

test('mess-args', 'every arity this tree writes is read', arityReader)

// A comma inside a string is not an argument. Without this the check would file
// every message that happens to contain a comma, and the tree has several.
async function commaInString
() {
  let errors

  errors = await checkTree({ 'js/b.mjs': "import * as Mess from '../js/mess.mjs'\n" +
                                         "Mess.yell('one, two, three')\n",
                             'js/c.mjs': "import * as Mess from '../js/mess.mjs'\n" +
                                       'Mess.yell(`a, ${ b, c }`)\n' })
  equal(errors.length, 0, 'a comma inside a string or a template is not a separator')
}

test('mess-args', 'a comma inside the message is not an argument', commaInString)

// A comma inside a nested call is not a top-level separator either: joining at
// the call site is the house style, and it builds messages exactly this way.
async function nestedCall
() {
  let errors

  errors = await checkTree({ 'js/b.mjs': "import * as Mess from '../js/mess.mjs'\n" +
                                         "Mess.yell('cp: ' + [ 1, 2 ].join(',') + err.message)\n" +
                                         'Mess.say(JSON.stringify({ a: 1, b: 2 }))\n' })
  equal(errors.length, 0, 'a comma inside a nested call is not the call\'s separator')
}

test('mess-args', 'a comma inside a nested call is not an argument boundary', nestedCall)

// A commented-out call is not a call, and the parameter scan must not read a
// comment as a parameter either.
async function commentedCall
() {
  let errors

  errors = await checkTree({ 'js/b.mjs': "import * as Mess from '../js/mess.mjs'\n" +
                                         "// Mess.yell('old', err)\n" })
  equal(errors.length, 0, 'a commented-out call is not live')
}

test('mess-args', 'a commented-out call is not checked', commentedCall)

// Only a call through the namespace import is this rule's business. A method on
// some other object is not `mess.mjs`.
async function otherReceiver
() {
  let errors

  errors = await checkTree({ 'js/b.mjs': 'let Other = { yell: (1, 2) => 0 }\n' +
                                         "Other.yell('a', 'b')\n" })
  equal(errors.length, 0, 'a call on something else is not a Mess call')
}

test('mess-args', 'a receiver that is not the mess import is not checked', otherReceiver)

// A member the module does not export is bin/check-namespaces.mjs's row. This
// check must stay quiet for it rather than guess an arity of 0 and file it.
async function unknownMember
() {
  let errors

  errors = await checkTree({ 'js/b.mjs': "import * as Mess from '../js/mess.mjs'\n" +
                                         "Mess.nope('a', 'b')\n" })
  equal(errors.length, 0, 'an undeclared member is not this check\'s row')
}

test('mess-args', 'an undeclared member is left to the namespaces check', unknownMember)

// The scan has to see the tree it is about, or "clean" means nothing.
async function scanSeesTheTree
() {
  let text, mod, aliases

  mod = await import('../bin/check-mess-args.mjs')
  text = "import * as Mess from '../js/mess.mjs'\n" +
         "Mess.yell('a', b)\n" +
         "Mess.say('c')\n"
  aliases = mod.messAliases(text)
  equal(aliases.has('Mess'), true, 'the namespace import is found')
  equal(mod.callsOf(text, aliases).length, 2, 'both calls are read')
  equal(mod.callsOf(text, aliases)[ 0 ].count, 2, 'the two-argument call is counted')
  equal(mod.callsOf(text, aliases)[ 1 ].count, 1, 'the one-argument call is counted')
}

test('mess-args', 'the scan reads the import and counts the arguments', scanSeesTheTree)

// The check must be clean on the tree it ships in, as the other two are.
async function realTree
() {
  let mod

  mod = await import('../bin/check-mess-args.mjs')
  equal(mod.check(root()).length, 0, 'run node bin/check-mess-args.mjs for details')
}

test('mess-args', 'the real tree is clean', realTree)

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
