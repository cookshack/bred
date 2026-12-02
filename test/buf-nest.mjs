import { equal } from 'node:assert/strict'
import * as Buf from '../js/Buf.mjs'
import * as Mess from '../js/mess.mjs'
import { divCl } from '../js/dom.mjs'
import { setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong. A view
// being made, a pane switching buffer and a buffer being nested are ordinary
// events, not problems, so they must add nothing to it. These paths used to
// leave a debug cluster behind: `nest-View.make` on every new view,
// `nest-PANE` on every pane switch, and `nest:` for each step of a nest. The
// names are greppable debris, not something the app means to say.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The messages the given action added to the log, as text.
function since
(before) {
  return Mess.messages()
    .slice(before)
    .map(m => m.text)
}

function nestDebug
(texts) {
  return texts.filter(t => /^nest[-:]/.test(t))
}

function newDivBuf
(name) {
  return Buf.add(name, 'div', globalThis.document.createElement('div'), '/tmp')
}

test('setBuf', 'switching a pane to a buffer writes no nest debug lines',
     async () => {
       let before, buf, panes, texts

       panes = setupPanes()
       await waitFor(() => panes.pB.view?.ready, 2000)
       buf = newDivBuf('nest-log')

       before = Mess.messages().length
       await setBuf(panes.pB, buf)
       texts = since(before)

       equal(nestDebug(texts).length, 0,
             'a pane switch added none of: ' + nestDebug(texts).join(' | '))
     })

test('nest', 'nesting a buffer writes no nest debug lines',
     async () => {
       let before, child, panes, parent, texts, view

       panes = setupPanes()
       parent = newDivBuf('nest-parent')
       await setBuf(panes.pB, parent)
       view = parent.views[0]
       child = newDivBuf('nest-child')

       // The shape Buf.nest looks for: a container naming the child's id inside
       // the parent's element.
       view.ele.appendChild(divCl('bred-nested-pane-w', [],
                                  { 'data-bred-nested-buf-id': child.id }))

       before = Mess.messages().length
       parent.nest(child)
       await wait(50)
       texts = since(before)

       equal(nestDebug(texts).length, 0,
             'a nest added none of: ' + nestDebug(texts).join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
