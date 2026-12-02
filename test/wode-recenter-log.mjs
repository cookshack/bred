import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as View from '../js/view.mjs'
import * as Wode from '../js/wode.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so
// recentring a text buffer must add nothing to it. `d()` is not silent: it
// pushes a 'debug' message that js/about.mjs draws like any other, and
// js/wode.mjs imports it straight from mess.mjs. So one C-l in an editor
// buffer -- the `recenter` command Ed adds, which calls Wode.recenter -- wrote
// nine lines: `bep: <off> line: <n>`, `middle: <half the pane>`, the scroller
// rect, the line element, the line rect, `scrollTop`, `scrollHeight`, `delta`
// and `dest`. Two of them stringify a whole DOM node. This is the same shape as
// the nest, switch, dir, shell, ed, wode-view and wode-mode logs (ch150-ch192),
// and the editor-view half of ch195's non-editor C-l.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The debug messages js/wode.mjs added since `before`, as text, so a failure
// names the line rather than only its count.
function wodeDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/wode.mjs'))
    .map(m => m.text)
}

async function openFile
(panes) {
  await setBuf(panes.pB, fileBuf('a.txt'))
  await wait(200)
  return View.current(panes.pB)
}

test('recenter log', 'recentring a text buffer adds no debug lines to the message log',
     async () => {
       let before, debris, panes, view

       panes = setupPanes()
       view = await openFile(panes)
       equal(view?.ed == undefined, false, 'the file was not opened in an editor')
       before = Mess.messages().length
       Wode.recenter(view)
       debris = wodeDebris(before)
       equal(debris.length, 0, 'recentring wrote: ' + debris.join(' | '))
     })

// A second call is the ordinary path too: the binding fires on every C-l, not
// once per buffer, and the first call is the one that warms the line element.
test('recenter log', 'pressing C-l again adds no debug lines to the message log',
     async () => {
       let before, debris, panes, view

       panes = setupPanes()
       view = await openFile(panes)
       Wode.recenter(view)
       before = Mess.messages().length
       Wode.recenter(view)
       debris = wodeDebris(before)
       equal(debris.length, 0, 'the second recenter wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
