import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as View from '../js/view.mjs'
import * as Wode from '../js/wode.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so Replace
// must not add to it. `d()` is not silent: it pushes a 'debug' message that
// js/about.mjs draws like any other, and js/wode.mjs imports it live from
// mess.mjs. `replace()` wrote `d('got one')` after every replacement and
// `d("that's all 2")` when the search found nothing, so Replace All filled the
// log with one 'got one' line per match, and a Replace with no match left the
// last word. The same shape as the wode recenter, indent and region debris
// (ch190, ch197, ch203).
//
// The pins also assert the replace itself: a test that only counts messages
// would pass if replace() stopped replacing anything.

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

test('replace log', 'replacing a match writes no WODE debug line to the message log',
     async () => {
       let before, debris, panes, st, view

       panes = setupPanes()
       view = await openFile(panes)
       equal(view?.ed == undefined, false, 'the file was not opened in an editor')
       st = { view, from: 'file', to: 'document' }
       before = Mess.messages().length
       Wode.replace(st, 1, () => {})
       debris = wodeDebris(before)
       equal(view.ed.state.doc.toString(), 'the document content\n', 'the match was replaced')
       equal(debris.length, 0, 'replacing wrote: ' + debris.join(' | '))
     })

// Replace All is the loop js/ed.mjs runs: replace the match, find the next,
// repeat until find says there is none. Every pass is ordinary work.
test('replace log', 'Replace All replaces every match and writes no WODE debug line',
     async () => {
       let before, debris, panes, st, view

       panes = setupPanes()
       view = await openFile(panes)
       equal(view?.ed == undefined, false, 'the file was not opened in an editor')
       st = { view, from: 'e', to: 'E' }
       before = Mess.messages().length
       while (Wode.replace(st, 1, () => {}) && Wode.find(st)) {
         // keep going, as js/ed.mjs's replaceAll does
       }
       debris = wodeDebris(before)
       equal(view.ed.state.doc.toString(), 'thE filE contEnt\n', 'every match was replaced')
       equal(debris.length, 0, 'Replace All wrote: ' + debris.join(' | '))
     })

test('replace log', 'a replace that finds nothing writes no WODE debug line',
     async () => {
       let before, debris, panes, r, st, view

       panes = setupPanes()
       view = await openFile(panes)
       equal(view?.ed == undefined, false, 'the file was not opened in an editor')
       st = { view, from: 'zzzz', to: 'x' }
       before = Mess.messages().length
       r = Wode.replace(st, 1, () => {})
       debris = wodeDebris(before)
       equal(r, 0, 'the search found nothing')
       equal(view.ed.state.doc.toString(), 'the file content\n', 'the document was not touched')
       equal(debris.length, 0, 'a failed replace wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
