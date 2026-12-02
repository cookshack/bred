import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import { setupPanes } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so buffering
// a keystroke while a view loads must add nothing to it. `d()` is not silent: it
// pushes a 'debug' message that js/about.mjs draws like any other, and
// js/pane.mjs imported it live. While a pane initializes a new view, Em.handle
// sends every event to `enqueueInput`, which logged 'PANE enqueue', the whole
// event object and 'PANE we.name <name>'; `flushInput` then logged 'PANE flush
// <n>' and the whole array -- five lines of debris for one key pressed during a
// slow load, before anything is wrong. Same shape as the pane boot log (ch206).
//
// The buffering itself is the point, not the log: a fix must leave the event
// queued and then handed to Em, not drop it.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The debug messages js/pane.mjs added since `before`, as text, so a failure
// names the line rather than only its count.
function paneDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/pane.mjs'))
    .map(m => m.text)
}

tests = {}

test('log', 'buffering input while a view loads writes no PANE debug lines',
     () => {
       let before, debris, panes, we

       panes = setupPanes()
       // The pane loading the view is the one the user is typing into, and
       // Em.handle reads Pane.current() to decide where to buffer.
       panes.pB.focus()
       panes.pB.clearInput()
       panes.pB.initializing = true
       we = { name: 'noop', mouse: 1, e: { button: 2 } }
       before = Mess.messages().length
       panes.pB.enqueueInput(we)
       panes.pB.flushInput()
       debris = paneDebris(before)
       // The event still reached Em: flushInput stamps the pane's buffer on it,
       // so removing the log lines must not turn the buffer into a sink.
       equal(we.buf == panes.pB.buf, true, 'the buffered event was not handed to Em')
       equal(debris.length, 0, 'buffering input wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
