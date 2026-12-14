import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Prompt from '../js/prompt.mjs'
import * as Win from '../js/win.mjs'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// The revert dialog is a float, and every float is a `.float-ww`: that class is
// the sheet's panel, and it is the one that draws the bottom border separating
// the question from the buffer behind it (`css/bred.css`'s `.float-ww`,
// `border-bottom: 2px solid var(--clr-nb3)`). `Prompt.yn` and `Prompt.choose`
// build the float as `[ .float-ww > .float-w > .float-h, .float-shade ]`, but
// js/ed.mjs's `revert` handed `Prompt.demand` a bare `.float-h` as the whole
// content, so the dialog drew nothing but its header row: no panel, no border,
// no shade. The bare form arrived with 0f4771c0, which moved the dialog out of
// js/wodemirror.mjs.
//
// The run is the reachable one: a file buffer with unsaved edits, then
// `revert buffer` (C-c A-r), which is the path that asks the question.
//
// The revert also has to leave the buffer able to say it is modified again.
// `revertV` sets `buf.reverting = 1` and cleared it to 0 when the reload
// finished, while the change listener's guard is `buf.reverting == null`: after
// one revert the guard was false for every later change, so the mode line kept
// the blank mod icon and closing the buffer asked nothing. A file buffer with no
// edits reverts without the dialog, which is the shortest road there.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

async function revertDialog
() {
  let f, panes, v

  panes = setupPanes()
  f = fileBuf('a.txt')
  await setBuf(panes.pB, f)
  v = f.views[ 0 ]
  v.ed.dispatch({ changes: { from: 0, insert: 'x' } })
  await wait(20)
  Cmd.run('revert buffer', panes.pB.buf)
  await wait(50)
  return { f, panes, v, area: Area.getByName(Win.current(), 'bred-float') }
}

test('revert', 'the modified-buffer dialog is drawn as a float panel',
     async () => {
       let area, box, row

       ({ area } = await revertDialog())
       equal(area ? 1 : 0, 1, 'revert did not open the float area')
       box = area.el.querySelector('.float-ww')
       row = area.el.querySelector('.float-h')

       equal(row ? 1 : 0, 1, 'the question is gone from the dialog')
       equal(box ? 1 : 0,
             1,
             'the dialog has no .float-ww, so nothing draws its bottom border')
       equal(box?.contains(row) ? 1 : 0,
             1,
             'the question is outside the .float-ww the border belongs to')
       equal(area.el.querySelector('.float-shade') ? 1 : 0,
             1,
             'the dialog left no shade over the buffer it covers')
       equal(box.textContent.includes('Buffer is modified. Discard changes?') ? 1 : 0,
             1,
             'the border panel does not hold the question')

       // A `demand` replaces the whole active map (`Em.replace`), so a test that
       // leaves the float open hands that map to every file after it: test/em.mjs
       // then looks a key up in the revert dialog's map and finds nothing. Close
       // the way the dialog's own `no` does, so the pin is about this float's
       // markup and not about which file ran before it.
       Prompt.close()
       await wait(20)
     })

test('revert', 'an edit after the revert still marks the buffer modified',
     async () => {
       let acmd, f, panes, v

       panes = setupPanes()
       f = fileBuf('a.txt')
       await setBuf(panes.pB, f)
       v = f.views[ 0 ]
       await waitFor(() => v.ed && v.ready, 3000)

       // A revert flushes the peer before it reloads (`flushPeer`), and main
       // confirms a push by answering with the batch it applied (`onPush` in
       // js/main-peer.mjs). The harness's fake answers a push with nothing, so
       // the batch stays unconfirmed and the flush never returns: answer it the
       // way main does.
       acmd = globalThis.tron.acmd
       globalThis.tron.acmd = async (name, args) =>
         name == 'peer.push' ? { version: args[1] - 1, updates: args[2] } : acmd(name, args)

       // Nothing to discard, so this reverts without the dialog.
       Cmd.run('revert buffer', panes.pB.buf)
       v = f.views[ 0 ]
       await waitFor(() => v.ed && v.ready, 3000)
       await wait(20)
       equal(f.modified, 0, 'the revert left the buffer marked modified')

       v.ed.dispatch({ changes: { from: 0, insert: 'x' } })
       await wait(20)
       equal(f.modified, 1, 'an edit after the revert did not mark the buffer modified')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
