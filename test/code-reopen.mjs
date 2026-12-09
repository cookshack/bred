// A Code buffer switched out of its pane (A-x opens Execute in the same pane)
// is closed, and coming back reuses that view: js/view.mjs's close() saves the
// scroller's scrollTop and reopen() puts it back. The code mode's viewReopen
// then ran bufEnd unconditionally, so a reader who had scrolled up came back at
// the end -- the reported "A-x, then C-g, puts me back in the Code buf but
// scrolled right to the end".
//
// The transcript can also grow while the view is hidden, so a reader who was at
// the end should still follow it. The end tracker in ui.mjs records which one
// they were, and viewReopen now asks it before jumping.
//
// The tests drive the registered mode's viewReopen, not an export: at base the
// mode is there and its timer runs, so the scrolled-up case is red for the jump
// rather than for a seam this change introduced.

import { equal } from 'node:assert/strict'
import * as Code from '../ext/code/code.mjs'
import * as Mode from '../js/mode.mjs'
import * as Ui from '../ext/code/ui.mjs'
import { setupDom } from './dom-help.mjs'
import { setupPanes, wait } from './pane-helpers.mjs'

let tests, codeOpts

codeOpts = 'code.agent code.model.agent code.provider.agent code.variant.agent code.key'.split(' ')
tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name,
                      // Await the case: the base timer and the waits below are
                      // async, and a harness that did not would pass a case
                      // before its assertion ran.
                      cb: async () => {
                        let dom, prev

                        prev = globalThis.document
                        dom = setupDom()
                        try {
                          await cb()
                        }
                        finally {
                          rmCodeOpts()
                          globalThis.document = prev
                          dom?.happyDOM?.cancelAsync()
                        }
                      } })
}

// Code.init declares its own `code.*` options on the shared opt, and
// test/opt.mjs sorts that map and reads the first entry: left behind, `code.key`
// heads it and that test fails in suite order only.
function rmCodeOpts
() {
  let opt

  opt = globalThis.bred?._shared?.()?.opt
  if (opt)
    codeOpts.forEach(k => {
                       delete opt.values[ k ]
                       delete opt.types[ k ]
                     })
}

function codeMode
() {
  if (Mode.get('code') == null)
    Code.init()
  return Mode.get('code')
}

// The transcript scroller: the metrics the end tracker and bufEnd read, and
// scrollIntoView on the end strip moves it the way the app does (happy-dom's is
// a no-op), so the assertion is on the scrollTop a reader would see.
function scroller
() {
  let underW, w

  w = globalThis.document.createElement('div')
  w.className = 'code-w'
  w.innerHTML = '<div class="code-out code-out-main"></div>'
              + '<div class="code-out" data-sessionid="c1"></div>'
              + '<div class="code-under-w"></div>'
  Object.defineProperty(w, 'scrollHeight', { value: 1000, configurable: 1 })
  Object.defineProperty(w, 'clientHeight', { value: 200, configurable: 1 })
  w.scrollTop = 800
  underW = w.querySelector('.code-under-w')
  underW.scrollIntoView = () => {
                            w.scrollTop = w.scrollHeight - w.clientHeight
                          }
  return w
}

// A buffer whose one view draws into w, the shape Ui.appendMsg reads.
function readableBuf
(w) {
  let buf, state, view

  state = { sessionID: 'main', subagents: new Map() }
  view = { buf: 0,
           vid: 1,
           vars: () => ({}),
           eleOrReserved: { querySelector: sel => (sel == '.code-w') ? w : null } }
  buf = { id: 1, views: [ view ], vars: () => state }
  view.buf = buf
  return buf
}

// The reopen contract: js/view.mjs has already put the saved scrollTop back, so
// the mode's viewReopen is the only thing left to run.
function reopen
(w, buf) {
  let ready, view

  ready = 0
  view = buf.views[ 0 ]
  view.ele = { querySelector: sel => (sel == '.code-w') ? w : null }
  view.deferReady = cb => cb()
  codeMode().viewReopen(view, 0, () => ready = 1)
  return () => ready
}

test('reopen', 'a reader scrolled up keeps their place',
     async () => {
       let buf, ready, w

       setupPanes()
       w = scroller()
       buf = readableBuf(w)
       // One message at the end creates the end tracker while it is at the end.
       Ui.appendMsg(buf, 'user', 'hello', 'u1')
       equal(w.scrollTop, 800, 'the transcript starts at the end')

       // Then the reader scrolls up to read, and it grows while hidden.
       w.scrollTop = 100
       w.dispatchEvent(new globalThis.Event('scroll'))
       Object.defineProperty(w, 'scrollHeight', { value: 1500, configurable: 1 })

       ready = reopen(w, buf)
       await wait(20)
       equal(ready(), 1, 'the reopen still readies the view')
       equal(w.scrollTop, 100, 'the scrolled-up reader keeps their place')
     })

// The other half, so the fix cannot be "stop following the end on reopen": a
// reader who was at the end follows the transcript that grew while hidden.
test('reopen', 'a reader at the end follows the growing transcript',
     async () => {
       let buf, ready, w

       setupPanes()
       w = scroller()
       buf = readableBuf(w)
       Ui.appendMsg(buf, 'user', 'hello', 'u1')
       equal(w.scrollTop, 800, 'the transcript starts at the end')
       Object.defineProperty(w, 'scrollHeight', { value: 1500, configurable: 1 })

       ready = reopen(w, buf)
       await wait(20)
       equal(ready(), 1, 'the reopen still readies the view')
       equal(w.scrollTop, 1500, 'the reopen follows the new end')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
