import { deepEqual, equal, ok } from 'node:assert/strict'
import * as Mess from '../js/mess.mjs'

let tests, cap, slack, spec

// The log is capped at 10000 and drops a 500-entry batch when it overflows.
cap = 10000
slack = 500
spec = { file: 'test/mess.mjs', line: 1, col: 1 }

// Ev.post needs a document; other test files install their own. Element and
// HTMLDocument are what Mess's object branch tests with `instanceof`, so a
// non-string argument needs them even without a real DOM.
if (globalThis.document == undefined)
  globalThis.document = { dispatchEvent: () => {},
                          documentElement: { style: {} } }
globalThis.Element = globalThis.Element || class Element {}
globalThis.HTMLDocument = globalThis.HTMLDocument || class HTMLDocument {}

// Say n messages numbered from 'from'. Passing a spec skips the callsite
// lookup, which keeps pushing thousands of messages cheap.
function say
(n, from) {
  let i

  for (i = 0; i < n; i++)
    Mess.say('m' + (from + i), spec)
}

function texts
() {
  return Mess.messages().map(m => m.text)
}

function clear
() {
  Mess.messages().splice(0, Mess.messages().length)
}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('push', 'below the cap nothing is dropped and order is kept',
     () => {
       clear()
       say(3, 0)
       deepEqual(texts(), [ 'm0', 'm1', 'm2' ])
     })

test('push', 'fills to the cap without dropping',
     () => {
       let msgs

       clear()
       say(cap, 0)
       msgs = texts()
       equal(msgs.length, cap)
       equal(msgs[0], 'm0')
       equal(msgs.at(-1), 'm' + (cap - 1))
     })

test('push', 'keeps the newest message when full',
     () => {
       let msgs

       clear()
       say(cap + 1, 0)
       msgs = texts()
       equal(msgs.at(-1), 'm' + cap)
       ok(msgs.indexOf('m0') == -1)
       ok(msgs.length <= cap)
     })

test('push', 'stays under the cap and keeps a contiguous newest tail',
     () => {
       let total, msgs, expected, i

       clear()
       total = cap + (3 * slack)
       say(total, 0)
       msgs = texts()
       ok(msgs.length <= cap)
       ok(msgs.length > 0)
       equal(msgs.at(-1), 'm' + (total - 1))
       expected = []
       for (i = 0; i < msgs.length; i++)
         expected.push('m' + (total - msgs.length + i))
       deepEqual(msgs, expected)
     })

test('push', 'records type, text and callsite when the log is full',
     () => {
       let msg

       clear()
       say(cap, 0)
       say(1, cap)
       msg = Mess.messages().at(-1)
       equal(msg.type, 'say')
       equal(msg.file, 'test/mess.mjs')
       equal(msg.line, 1)
       equal(msg.col, 1)
       equal(msg.text, 'm' + cap)
       ok(typeof msg.time == 'number')
     })

// The log renders an object by walking its keys and writing each value, and
// About -> Messages shows that text, so a value must appear as its value. The
// reason this needs a test at all is that every other case in this file pushes
// a string, which returns before the object branch runs.
test('text', 'an object argument renders its values, not their types',
     () => {
       clear()
       Mess.log({ name: 'bred', size: 42, on: 0 }, spec)
       equal(Mess.messages().at(-1).text, "{ name: 'bred', size: 42, on: 0 }")
     })

test('text', 'a nested object falls back to its type, not to nothing',
     () => {
       clear()
       Mess.log({ a: 1, inner: { z: 2 } }, spec)
       equal(Mess.messages().at(-1).text, '{ a: 1, inner: <object> }')
     })

// `d()`/`log()` are the debug instruments the project tells agents to reach
// for with any value, and a failing read is exactly when the value is null. The
// object branch ran `Object.keys(null)`, so logging it threw from inside the
// logger instead of recording it.
test('text', 'null renders as its own text instead of throwing',
     () => {
       clear()
       Mess.log(null, spec)
       equal(Mess.messages().at(-1).text, 'null')
       Mess.d(null)
       equal(Mess.messages().at(-1).text, 'null')
     })

test('text', 'undefined renders as its own text too',
     () => {
       clear()
       Mess.log(undefined, spec)
       equal(Mess.messages().at(-1).text, 'undefined')
     })

// `toss` reports the fault itself -- a backtrace and the yell -- and then
// throws. The throw is what the window's error handler sees, and without the
// mark on the error it reported the same message a second time, with the
// `throw` statement's own file and line in front of it where the bar holds the
// short text the user needs. See js/bred.mjs's initErrorHandler.
test('toss', 'the thrown error says it was already reported',
     () => {
       let err

       clear()
       try {
         Mess.toss('boom')
       }
       catch (e) {
         err = e
       }
       equal(err?.message, 'boom')
       equal(err.tossed, 1, 'the error handler cannot tell it was reported')
     })

test('toss', 'the message is recorded once, as a yell',
     () => {
       clear()
       try {
         Mess.toss('boom')
       }
       catch {
       }
       equal(Mess.messages().filter(m => m.text == 'boom').length, 1)
       equal(Mess.messages().at(-1).type, 'yell')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
