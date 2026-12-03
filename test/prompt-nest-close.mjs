import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Bred from '../js/bred.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as View from '../js/view.mjs'
import * as Win from '../js/win.mjs'
import * as CMComm from '../lib/@codemirror/commands.js'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// Closing a modified file buffer asks one yes/no question and has nothing to
// show under the line, so by the rule test/prompt-nest.mjs states it nests in
// the pane instead of opening as a float. The float took the pane's buffer, so
// the question about the text you are deciding to keep or drop replaced the
// text itself -- the thing the question is about. The sibling save prompts
// (Save as's overwrite confirm, the changed-on-disk save) and the Dir and
// Code Sessions confirms already nest; this is the remaining one in
// js/bred.mjs.
//
// The pin drives the real command: a file buffer with an unsaved edit, then
// `close buffer`. At the base the confirm is a float in `bred-float` and the
// pane's buffer is gone; nested, the pane keeps the buffer and carries the
// confirm row.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('nest', 'close buffer asks in the pane instead of replacing the buffer it would close',
     async () => {
       let before, confirm, f, float, p, panes, v

       panes = setupPanes()
       // `close buffer` lives in js/bred.mjs and is registered by
       // `Bred.initCmds`, which only a started window runs; it is idempotent.
       Bred.initCmds()
       f = fileBuf('a.txt')
       await setBuf(panes.pB, f)
       v = View.current(panes.pB)
       await waitFor(() => f.text() == 'the file content\n', 3000)
       await wait(20)
       // Isolated, like the ed-modified pins: the flag is set by a real edit.
       v.ed.dispatch({ changes: { from: 0, insert: 'unsaved ' },
                       annotations: CMComm.isolateHistory.of('full') })
       await wait(20)
       equal(f.modified, 1, 'the edit did not mark the buffer modified')

       before = Pane.current().buf
       Cmd.run('close buffer', before)

       // Either shape counts as "the question opened": the fixed one puts a
       // confirm row in the pane, the base one a float in `bred-float`.
       await waitFor(() => {
                       let cur

                       cur = Pane.current()
                       return ((cur?.view?.ele?.querySelector('.bred-confirm-w') ? 1 : 0)
                               || (Area.getByName(Win.current(), 'bred-float') ? 1 : 0))
                     }, 3000)
       await wait(100)

       p = Pane.current()
       float = Area.getByName(Win.current(), 'bred-float')
       confirm = before.views.find(bv => bv.ele)?.ele?.querySelector('.bred-confirm-w')

       equal(float ? 1 : 0, 0, 'the confirm went to a float area')
       equal(p.buf == before, true,
             'the pane kept its buffer: the prompt was ' + p.buf?.name)
       equal(confirm ? 1 : 0, 1, 'the prompt has no confirm row in the pane')

       if (p.buf?.vars('prompt')?.confirm)
         Cmd.run('nested cancel', p.buf)
       else
         Cmd.run('close demand')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
