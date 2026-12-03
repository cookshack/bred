import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import * as Win from '../js/win.mjs'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// Saving a buffer whose file changed on disk asks one yes/no question and has
// nothing to show under the line, so by the rule test/prompt-nest.mjs states it
// nests in the pane instead of opening as a float. The float took the pane's
// buffer, so the question about the text you are deciding to overwrite replaced
// the text itself -- the thing the question is about.
//
// The same rule already moved the other save prompts: Save as's overwrite
// confirm nests (test/prompt-nest-saveas.mjs), and so do the Dir delete and the
// Code Sessions delete confirms. This is the remaining one in js/ed.mjs.
//
// The pin drives the real command: a buffer holding a file, a save, and a
// `file.stat` answering a newer mtime than the buffer's own stat, which is what
// "changed on disk" is. At the base the confirm is a float in `bred-float` and
// the pane's buffer is gone; nested, the pane keeps the buffer and carries the
// confirm row.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('save', 'the changed-on-disk confirm asks in the pane',
     async () => {
       let before, f, panes, savedTron

       panes = setupPanes()
       f = fileBuf('a.txt')
       f.stat = { mtimeMs: 1 }
       await setBuf(panes.pB, f)
       await waitFor(() => f.text() == 'the file content\n', 3000)
       await wait(20)

       // The buffer's own stat says mtime 1; the file on disk says 5. That is
       // the changed-on-disk case and nothing else in `save` reaches the
       // confirm.
       savedTron = globalThis.tron
       globalThis.tron = { ...savedTron,
                           cmd: async (name, args) => {
                                  if (name == 'file.stat')
                                    return 'stat-ch'
                                  return savedTron.cmd(name, args)
                                },
                           receive: (ch, cb) => {
                                      if (ch == 'stat-ch')
                                        cb({ err: 0, data: { mtimeMs: 5 } })
                                      else
                                        savedTron.receive(ch, cb)
                                    } }

       before = panes.pB.buf
       try {
         Cmd.runMo('save', 'ed', 1, {}, () => {})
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
         globalThis.tron = savedTron
         if (before?.vars('prompt')?.confirm)
           Cmd.run('nested no', before)
         Prompt.close()
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
