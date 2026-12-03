import { equal } from 'node:assert/strict'

import { check } from '../bin/check-oc-events.mjs'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

// The check's own gate, in the shape test/check-dispatch.mjs's is: a planted
// break is caught and named, and the real tree is clean. A check that only ever
// prints nothing is not evidence of anything.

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

  dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-oc-events-'))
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

// A minimal generated types file: one event declaration per name.
function typesOf
(names) {
  let text

  text = ''
  names.forEach(name => {
                  text += 'export type SomeEvent = {\n' +
                              '    id: EventID;\n' +
                              '    created: number;\n' +
                              '    type: "' + name + '";\n' +
                              '    data: {\n' +
                              '        sessionID: SessionID;\n' +
                              '    };\n' +
                              '};\n'
                })
  return text
}

// The failure this check exists for: the client can send a session event and the
// module translates nothing and names nothing, so the drop is invisible.
function undecidedSessionEvent
() {
  let errors

  errors = checkTree({ 'ext/code/event.mjs': 'function translate\n() {\n  switch (ev.type) {\n  case \'session.idle\':\n    break\n  }\n}\n',
                       'ext/code/lib/opencode/promise/generated/types.d.ts': typesOf([ 'session.idle', 'session.invented' ]) })
  equal(errors.length, 1, 'one undecided type')
  equal(errors[ 0 ].includes('session.invented'), true, 'names the type')
  equal(errors[ 0 ].includes('ext/code/event.mjs'), true, 'names the file')
}

test('oc-events', 'a session event with neither a case nor a reason is reported', undecidedSessionEvent)

function translated
() {
  let errors

  errors = checkTree({ 'ext/code/event.mjs': 'function translate\n() {\n  switch (ev.type) {\n  case \'session.idle\':\n    break\n  }\n}\n',
                       'ext/code/lib/opencode/promise/generated/types.d.ts': typesOf([ 'session.idle' ]) })
  equal(errors.length, 0, 'a case is a decision')
}

test('oc-events', 'a translated session event is clean', translated)

function ignored
() {
  let errors

  errors = checkTree({ 'ext/code/event.mjs': "ignored = { 'session.named': 'a decided drop' }\n",
                       'ext/code/lib/opencode/promise/generated/types.d.ts': typesOf([ 'session.named' ]) })
  equal(errors.length, 0, 'a named drop is a decision')
}

test('oc-events', 'a session event named in the ignored table is clean', ignored)

// A pty or tui event has no session to draw, and demanding a line for each would
// grow the table without a decision behind it. The rule is judged on session.*.
function outsideSession
() {
  let errors

  errors = checkTree({ 'ext/code/event.mjs': '',
                       'ext/code/lib/opencode/promise/generated/types.d.ts': typesOf([ 'pty.created', 'tui.toast.show', 'session.undeclared' ]) })
  equal(errors.length, 1, 'only the session type is reported')
  equal(errors[ 0 ].includes('session.undeclared'), true, 'names the session type')
  equal(errors[ 0 ].includes('pty.created'), false, 'a non-session type is out of scope')
}

test('oc-events', 'a non-session event is not this check\'s business', outsideSession)

// The ignored table ends at its closing brace, and a reason is prose: a colon
// inside it must not be read back as another name, or one reason would excuse the
// event it happens to mention.
function reasonMentionsType
() {
  let errors

  errors = checkTree({ 'ext/code/event.mjs': "ignored = { 'session.one': 'the reference does case session.two: nothing' }\n",
                       'ext/code/lib/opencode/promise/generated/types.d.ts': typesOf([ 'session.two' ]) })
  equal(errors.length, 1, 'the mentioned type is still undecided')
  equal(errors[ 0 ].includes('session.two'), true, 'names the type the reason mentions')
}

test('oc-events', 'a type mentioned inside a reason is not a named drop', reasonMentionsType)

// A reason is a decision, and the scan must not stop at a quote inside it.
function tableHasManyEntries
() {
  let errors

  errors = checkTree({ 'ext/code/event.mjs': "ignored = { 'session.one': 'first',\n            'session.two': 'second' }\n",
                       'ext/code/lib/opencode/promise/generated/types.d.ts': typesOf([ 'session.one', 'session.two' ]) })
  equal(errors.length, 0, 'both entries are read')
}

test('oc-events', 'every entry in the ignored table is read', tableHasManyEntries)

// A tree mid-install has no vendored client, and its absence is bin/postinstall's
// business: the check answers clean rather than failing the build for a file it
// does not own.
function noVendoredClient
() {
  let errors

  errors = checkTree({ 'ext/code/event.mjs': '' })
  equal(errors.length, 0, 'a missing client is not a failure')
}

test('oc-events', 'a tree without the vendored client is clean', noVendoredClient)

// The check must be clean on the tree it ships in, as dispatch's is: without this
// the rule could be dead and nothing would notice.
function realTree
() {
  let root

  root = Path.resolve(Path.dirname(Url.fileURLToPath(import.meta.url)), '..')
  equal(check(root).length, 0, 'run node bin/check-oc-events.mjs for details')
}

test('oc-events', 'the real tree is clean', realTree)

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
