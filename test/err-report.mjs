import { equal } from 'node:assert/strict'
import * as Bred from '../js/bred.mjs'
import * as Mess from '../js/mess.mjs'

// The top bar is one short line in a corner of the window and the message log is
// where a fault is read in full, so the bar holds the message and nothing else.
// The window's error handler used to yell `source:line message`, and for an error
// that went through `Mess.toss` that source is the `throw` statement in
// js/mess.mjs -- the one place the cause never is -- so the bar read
// `file:///home/matt/src/bred/js/mess.mjs:63 Failed to find commit num ...`.
// It also reported the fault a second time on top of the report `toss` had
// already made: the trace and the yell there are the report, and the throw that
// follows is only how the command stops.

let tests

if (globalThis.document == undefined)
  globalThis.document = { dispatchEvent: () => {},
                          documentElement: { style: {} } }

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function clear
() {
  Mess.messages().splice(0, Mess.messages().length)
}

function yells
() {
  return Mess.messages().filter(m => m.type == 'yell').map(m => m.text)
}

tests = {}

test('report', 'the bar gets the message, not where it was thrown',
     () => {
       Bred.initErrorHandler()
       clear()
       globalThis.onerror('event', 'file:///app/js/a.mjs', 12, 1, new Error('kaboom'))
       equal(yells().at(-1), 'kaboom')
     })

test('report', 'an error toss already reported is not reported again',
     () => {
       let err

       Bred.initErrorHandler()
       try {
         Mess.toss('already reported')
       }
       catch (e) {
         err = e
       }
       clear()
       globalThis.onerror('event', 'file:///app/js/mess.mjs', 63, 3, err)
       equal(Mess.messages().length, 0, 'the handler reported it again')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
