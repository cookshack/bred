import { equal } from 'node:assert/strict'
import * as Buf from '../js/Buf.mjs'
import { divCl } from '../js/dom.mjs'
import { fileBuf, setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

// Moving focus to another pane must take DOM focus off the editor the old pane
// was showing. `Pane.add`'s `focus()` does that with a blur before it marks the
// new pane current: without it, the editor you left still holds
// `document.activeElement`, so its cursor keeps blinking and its CodeMirror
// keymap still receives keys.
//
// The guard read `pane.ed`, and a pane has no `ed` -- the editor lives on the
// pane's view (`pane.view.ed`), which is what the focus path at the bottom of
// the same function uses. So the blur could never fire.
//
// The test watches `contentDOM.blur` rather than `document.activeElement`,
// because happy-dom will focus a plain `div`, which a real browser will not:
// `.pane` has no tabindex, so `p.view.elPane.focus()` in a browser moves no
// focus at all and only this blur takes it off the editor.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function spyBlur
(view, seen) {
  view.ed.contentDOM.blur = () => {
                              seen.left = 1
                            }
}

tests = {}

test('blur', 'focusing another pane blurs the editor the pane leaves',
     async () => {
       let divBuf, f, panes, seen

       panes = setupPanes()
       await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)
       f = fileBuf('a.txt')
       await setBuf(panes.pA, f)
       await waitFor(() => f.views[ 0 ]?.ed)
       panes.pA.focus()

       seen = { left: 0 }
       spyBlur(f.views[ 0 ], seen)

       // A div view has no editor of its own, so nothing else can take focus
       // off the one in pane A.
       divBuf = Buf.add('d', 'div', divCl('x'), '/tmp')
       await setBuf(panes.pB, divBuf)
       await waitFor(() => panes.pB.buf == divBuf)
       panes.pB.focus()

       equal(seen.left, 1, 'the editor of the pane being left must be blurred')
     })

// `skipEd` is how the browse view asks for focus to move without touching an
// editor (js/browse.mjs's `Pane.focusView(view, 1, 1)`): it must not blur.
test('blur', 'skipEd leaves the editor it leaves alone',
     async () => {
       let divBuf, f, panes, seen

       panes = setupPanes()
       await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)
       f = fileBuf('a.txt')
       await setBuf(panes.pA, f)
       await waitFor(() => f.views[ 0 ]?.ed)
       panes.pA.focus()

       seen = { left: 0 }
       spyBlur(f.views[ 0 ], seen)

       divBuf = Buf.add('d', 'div', divCl('x'), '/tmp')
       await setBuf(panes.pB, divBuf)
       await waitFor(() => panes.pB.buf == divBuf)
       panes.pB.focus(1)

       equal(seen.left, 0, 'skipEd must not blur the editor')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
