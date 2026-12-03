import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import * as Win from '../js/win.mjs'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// Save as asks for one string and has nothing to show under the line, so its
// prompt nests in the pane instead of opening as a float (the rule
// test/prompt-nest.mjs states). The confirmation it raises when the name is
// already there is a yes/no with nothing under the line, which is the same
// rule: ch258 made the Dir delete confirm and ch264 the Code Sessions delete
// confirm into nested rows for exactly this reason. The overwrite confirm kept
// the float, so the question about the buffer you are saving replaced that
// buffer with the question -- the text you are deciding to overwrite is the
// thing the question is about.
//
// The pin drives the real command: a buffer holding a file, C-x C-w, a name
// whose file exists (the fake bridge answers `file.stat` with success, which
// is what "exists" is), then the confirm. At the base it is a float in
// `bred-float` and the pane's buffer is gone; nested, the pane keeps the buffer
// and carries the confirm row.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('save as', 'the overwrite confirm asks in the pane',
     async () => {
       let before, f, panes

       panes = setupPanes()
       f = fileBuf('a.txt')
       await setBuf(panes.pB, f)
       await waitFor(() => f.text() == 'the file content\n', 3000)
       await wait(20)

       before = panes.pB.buf
       try {
         Cmd.runMo('save as', 'ed')
         await waitFor(() => before.vars('prompt')?.nest?.promptBuf, 3000)
         await wait(100)
         // The Save as prompt itself nested; this is the name it was given,
         // and the fake `file.stat` answers it as an existing file.
         before.vars('prompt').nest.cb('/tmp/other.txt')
         await waitFor(() => (Area.getByName(Win.current(), 'bred-float') ? 1 : 0)
                            || before.vars('prompt')?.confirm, 3000)
         await wait(100)

         {
           let confirm, float, p

           p = Pane.current()
           float = Area.getByName(Win.current(), 'bred-float')
           confirm = before.views.find(v => v.ele)?.ele?.querySelector('.bred-confirm-w')

           equal(float ? 1 : 0, 0, 'the confirm went to a float area')
           equal(p.buf == before, true,
                 'the pane kept its buffer: the confirm was ' + p.buf?.name)
           equal(confirm ? 1 : 0, 1, 'the confirm row is not in the pane')
         }
       }
       finally {
         if (before?.vars('prompt')?.confirm)
           Cmd.run('nested no', before)
         Prompt.close()
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
