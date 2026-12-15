import { equal } from 'node:assert/strict'

import * as Bred from '../js/bred.mjs'
import * as Buf from '../js/Buf.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// File > Buffer > Close dispatches `close buffer` with a real MouseEvent whose
// target is the `.bred-menu1-item` outside every pane. The handler's mouse
// branch looked for `.pane` under the target's parent (`.bred-menu1`) and then
// read `p.buf` from the undefined pane, so the menu click threw a TypeError and
// left the buffer open. A click inside a pane (the close button) has a `.pane`
// under its parent, and C-x k is not a MouseEvent and takes Pane.current(), so
// both kept working; this pins the menu item's shape.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('menu close buffer', 'File > Buffer > Close removes the current buffer on a real click',
     async () => {
       let err, ev, f, item, menu, panes

       panes = setupPanes()
       globalThis.MouseEvent = globalThis.window.MouseEvent
       Bred.initCmds()
       f = fileBuf('menu-close.txt')
       await setBuf(panes.pA, f)
       panes.pA.focus()

       item = globalThis.document.createElement('div')
       item.className = 'bred-menu1-item'
       item.dataset.run = 'close buffer'
       menu = globalThis.document.createElement('div')
       menu.className = 'bred-menu1'
       menu.append(item)
       globalThis.document.body.append(menu)
       globalThis.document.elementFromPoint = () => item
       ev = new globalThis.window.MouseEvent('click', { button: 0 })
       Object.defineProperty(ev, 'target', { value: item })

       try {
         Bred.handleMouse('click', ev)
       }
       catch (ex) {
         err = ex
       }
       await wait(50)

       equal(err, undefined, 'close buffer threw instead of closing: ' + (err?.message || ''))
       equal(Buf.find(b => b == f), undefined, 'the menu item did not close the current buffer')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
