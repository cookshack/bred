import { equal } from 'node:assert/strict'

import { canon, check } from '../bin/check-dispatch.mjs'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'

// The check's own gate, in the shape bin/check-layering.mjs's is: a planted
// break is caught and named, and the real tree is clean. A check that only
// ever prints nothing is not evidence of anything.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A scratch tree with the two files the check reads.
function scratch
(files) {
  let dir

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-dispatch-'))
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

// The normalisation is the whole reason a naive grep reported 12 dead values
// where there are none: `Save` and `save` are the same command.
function canonMatchesCmd
() {
  equal(canon('save'), 'Save')
  equal(canon('  save  '), 'Save')
  equal(canon('code subagent'), 'Code Subagent')
  equal(canon(''), '')
  equal(canon(undefined), '')
}

test('dispatch', 'canon matches the way Cmd.add and Cmd.get compare', canonMatchesCmd)

// The failure this check exists for: a data-run value that no command
// registers is a dead click, and it is silent at runtime.
function deadDataRun
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('save', () => 0)\n" +
                                    "let x = { 'data-run': 'save' }\n" +
                                    "let y = { 'data-run': 'savee' }\n" })
  equal(errors.length, 1, 'one dead value')
  equal(errors[ 0 ].includes('"Savee"'), true, 'names the value')
  equal(errors[ 0 ].includes('js/a.mjs'), true, 'names the file')
}

test('dispatch', 'a data-run value with no command is reported with its file', deadDataRun)

// A renamed command called through Cmd.run is a dead key instead of a dead
// click, and Cmd.run only warns.
function deadRun
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('zoom in', () => 0)\n" +
                                    "Cmd.run('zoom in')\n" +
                                    "Cmd.run('zoom inn')\n" })
  equal(errors.length, 1, 'one missing name')
  equal(errors[ 0 ].includes('"Zoom Inn"'), true)
}

test('dispatch', 'a Cmd.run name with no command is reported', deadRun)

// Mode commands are registered as `<mode> mode` off a dynamic key, so a check
// that only read literals would report every one of them as dead.
function modeCommandsCount
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Mode.add('buffers', {})\n" +
                                    "let x = { 'data-run': 'buffers mode' }\n" })
  equal(errors.length, 0, 'a mode command is registered')
}

test('dispatch', 'a mode command is not reported as dead', modeCommandsCount)

// A break must be caught in either spelling of the attribute.
function auxDataRun
() {
  let errors

  errors = checkNames({ 'js/a.mjs': "Cmd.add('open link', () => 0)\n" +
                                    "let x = { 'data-run': 'open link', 'data-runaux': 'open lnk' }\n" })
  equal(errors.length, 1)
  equal(errors[ 0 ].includes('"Open Lnk"'), true)
}

test('dispatch', 'the alternate-click attribute is checked too', auxDataRun)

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
