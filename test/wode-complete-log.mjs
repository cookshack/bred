import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as View from '../js/view.mjs'
import * as Wode from '../js/wode.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so asking
// for a text buffer's visible line must add nothing to it. `d()` is not silent:
// it pushes a 'debug' message that js/about.mjs draws like any other, and
// js/wode.mjs imports it straight from mess.mjs. `xBep` logged every line it
// stepped over inside its ten-iteration loop, and completion asks it twice --
// `topBep` for the line the search starts on and `bottomBep` for the popup, so
// one `complete` wrote up to twenty `bep: <bep> line: <n>` lines into the
// user's Messages log. The same shape as the recenter (ch197), indent (ch203)
// and replace (ch211) logs, and the last live `d()` on an ordinary path in
// this module.
//
// The geometry is stubbed because happy-dom has no layout: the real
// `posAtCoords` throws on a view whose tiles have no rects, and the line it
// would answer is not what this test is about -- the log is. test/pane-e2e.mjs
// stubs it the same way.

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

test('complete log', 'the bounds completion asks for add no debug lines to the message log',
     async () => {
       let before, debris, panes, top, bottom, view

       panes = setupPanes()
       view = await openFile(panes)
       equal(view?.ed == undefined, false, 'the file was not opened in an editor')
       // No layout in happy-dom, so answer the first line and let the loop stop
       // where it would on a screen.
       view.ed.posAtCoords = () => 0

       before = Mess.messages().length
       top = Wode.topBep(view)
       bottom = Wode.bottomBep(view)
       debris = wodeDebris(before)

       // The answer is unchanged: the bounds are still the visible line, and
       // only the logging is gone.
       equal(top, 0, 'topBep did not answer the first line')
       equal(bottom, 0, 'bottomBep did not answer the first line')
       equal(debris.length, 0, 'the completion bounds wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
