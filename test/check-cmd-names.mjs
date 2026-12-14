import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

import { check, refs } from '../bin/check-cmd-names.mjs'

// The check's own gate, in the shape bin/check-dispatch.mjs's is: a planted
// break is caught and named, and the real tree is clean.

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

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-cmd-names-'))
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

function checkNames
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

// Every surface this check owns is read: the three literal lookups and the
// attribute written in both quote styles. A `data-afteraux` is not one of them:
// js/Em.mjs runs `data-after` and `data-runaux` and nothing else, so a value
// written under that spelling runs nothing and must not be checked as a command
// (it is here to prove the spelling is not read).
function readsEverySurface
() {
  let found

  found = refs([ "Cmd.get('a')",
                 "Cmd.getMo('b')",
                 "Cmd.runMo('c', 'Ed')",
                 '[data-run="d"]',
                 "data-afteraux='e'",
                 "data-after='f'" ].join('\n'))
  equal(found.length, 5)
  equal(found.map(r => r.kind).join(','),
        'Cmd.get,Cmd.getMo,Cmd.runMo,data-run,data-after')
  equal(found[ 4 ].name, 'f')
}

test('refs', 'the lookups and both attribute quotes are read', readsEverySurface)

// A name the check cannot know is not a name to report: `Cmd.get('a' + b)`
// asks for a prefix at run time, and `data-run="${cmd}"` is filled in later.
function skipsDynamicValues
() {
  let found

  found = refs([ 'Cmd.get(name)',
                 "Cmd.get('a' + b)",
                 'data-run="${cmd}"' ].join('\n'))
  equal(found.length, 0)
}

test('refs', 'dynamic and partial names are skipped', skipsDynamicValues)

// The failure this check exists for: a Cmd.get of a name nothing registers
// returns undefined, and the caller's guard silently takes the other branch.
function deadGet
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('update', () => 0)\n" +
                                    "Cmd.get('update')\n" +
                                    "Cmd.get('updat')\n" })
  equal(errors.length, 1, 'one missing name')
  equal(errors[ 0 ].includes('"Updat"'), true, 'names the value')
  equal(errors[ 0 ].includes('js/a.mjs'), true, 'names the file')
}

test('lookups', 'a Cmd.get name with no command is reported', deadGet)

// getMo and runMo are the same lookup one layer out, and runMo only warns.
function deadRunMo
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "Cmd.runMo('save', 'Ed')\n" +
                                    "Cmd.runMo('sav', 'Ed')\n" +
                                    "Cmd.getMo('sav')" })
  equal(errors.length, 2, 'the misspelling in both spellings')
  equal(errors[ 0 ].includes('"Sav"'), true)
}

test('lookups', 'Cmd.getMo and Cmd.runMo are checked too', deadRunMo)

// Mode.add registers `<key> mode` from a dynamic Cmd.add, so a check that read
// only Cmd.add literals would call every mode command dead.
function modeCommand
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Mode.add('ed', {})\n" +
                                    "Cmd.get('ed mode')\n" })
  equal(errors.length, 0, 'a mode command is registered')
}

test('lookups', 'a mode command is not reported as dead', modeCommand)

// A selector names the attribute by its value, so a renamed command makes the
// click land on nothing even though the attribute is written with a variable.
function deadSelector
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('code subagent', () => 0)\n" +
                                    "let a = '[data-run=\"code subagent\"]'\n" +
                                    "let b = '[data-run=\"code subagents\"]'\n" })
  equal(errors.length, 1, 'only the misspelling')
  equal(errors[ 0 ].includes('"Code Subagents"'), true)
}

test('attributes', 'a data-run selector value with no command is reported', deadSelector)

function deadSingleQuote
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('close menu', () => 0)\n" +
                                    "let a = \"data-after='close menuu'\"\n" })
  equal(errors.length, 1)
  equal(errors[ 0 ].includes('"Close Menuu"'), true)
}

test('attributes', 'a single-quoted attribute value is checked too', deadSingleQuote)

// A commented-out lookup dispatches nothing. Reading one as live would file a
// row against code that is not there.
function commentedLookup
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('update', () => 0)\n" +
                                    "// Cmd.get('nope')\n" +
                                    "/* Cmd.runMo('gone', 'Ed') */\n" +
                                    "Cmd.get('update')\n" })
  equal(errors.length, 0, 'a commented-out lookup is not a live one')
}

test('comments', 'a commented-out lookup is not checked', commentedLookup)

// The check must be clean on the tree it ships in, as layering's is: without
// this the rule could be dead and nothing would notice.
function realTree
() {
  let root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  equal(check(root).length, 0, 'run node bin/check-cmd-names.mjs for details')
}

test('tree', 'the real tree is clean', realTree)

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
