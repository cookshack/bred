import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so moving
// between buffers must add nothing to it. js/view.mjs imported `d` straight
// from mess.mjs, so its lifecycle debug calls were live: switching a pane's
// buffer left `VIEW 2.2 closing`, splitting a pane left four lines including
// the whole header clone, and closing a pane left `closing` and `remove`.
// These are the same shape as the prompt, dir, shell, ed and wode logs.
//
// The fix stubs `d` locally, as js/Em.mjs does, so the calls stay for manual
// debugging and push nothing.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The debug messages js/view.mjs added since `before`, as text, so a failure
// names the line rather than only its count.
function viewDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/view.mjs'))
    .map(m => m.text)
}

async function openFile
() {
  let panes

  panes = setupPanes()
  await setBuf(panes.pB, fileBuf('a.txt'))
  await wait(200)
  return panes
}

test('log', 'switching a pane to another buffer writes no VIEW debug lines',
     async () => {
       let before, b, debris, panes

       panes = await openFile()
       before = Mess.messages().length
       b = fileBuf('b.txt')
       await setBuf(panes.pB, b)
       await wait(200)
       debris = viewDebris(before)
       equal(panes.pB.buf == b, true, 'the pane did not switch buffers')
       equal(debris.length, 0, 'switching buffers wrote: ' + debris.join(' | '))
     })

test('log', 'splitting a pane writes no VIEW debug lines',
     async () => {
       let before, debris, panes

       panes = await openFile()
       before = Mess.messages().length
       Pane.split()
       await wait(200)
       debris = viewDebris(before)
       equal(panes.frame.panes.length, 3, 'the pane did not split')
       equal(debris.length, 0, 'splitting a pane wrote: ' + debris.join(' | '))
     })

test('log', 'closing a pane writes no VIEW debug lines',
     async () => {
       let before, debris, panes

       panes = await openFile()
       Pane.split()
       await wait(200)
       before = Mess.messages().length
       Pane.current().close()
       await wait(200)
       debris = viewDebris(before)
       equal(panes.frame.panes.length, 2, 'the pane did not close')
       equal(debris.length, 0, 'closing a pane wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
