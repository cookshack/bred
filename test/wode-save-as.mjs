import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// Save As is the ed mode's one unimplemented command. `C-x C-w` and the File
// menu's `Save As...` both run `save as`, which js/ed.mjs registers as
// `Backend.vsaveAs(View.current())`; Backend is js/wode.mjs, whose whole
// vsaveAs body is `d('save as'); d({ view }); d({ cb })`. So the command asked
// nothing, wrote nothing, and pushed three instrument lines into the user's
// Messages log -- and the menu entry became reachable when th9 fixed its
// data-run spelling. These pins are the behaviour it should have: ask where,
// write the buffer there with the same file.save path vsave uses, and take the
// new path and name on the buffer.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The prompt Save As opens in the pane, or 0 while it is still starting.
function nestOf
(p) {
  let vars

  vars = p.buf.vars('prompt')
  return vars?.nest?.promptBuf || 0
}

async function promptView
(p, promptBuf) {
  let v

  await waitFor(() => {
                  v = p.view.nestedViews?.find(nv => (nv.buf == promptBuf) && nv.ed)
                  return v ? 1 : 0
                },
                2000)
  return v
}

function type
(v, text) {
  v.ed.dispatch({ changes: { from: 0, insert: text },
                  selection: { anchor: text.length } })
}

// A bridge that records file.save and answers file.stat for a path that does
// not exist yet, the shape of saving a buffer under a name it never had.
function saveAsTron
(saved) {
  let base

  base = globalThis.tron
  globalThis.tron = { ...base,
                      cmd: async (name, args) => {
                        if (name == 'file.save') {
                          saved.push(args)
                          return 'save-as-ch'
                        }
                        if (name == 'file.stat')
                          return 'save-as-stat-ch'
                        return base.cmd(name, args)
                      },
                      receive: (ch, cb) => {
                        if (ch == 'save-as-ch')
                          cb({ err: 0, data: { stat: { mtimeMs: 2 } } })
                        else if (ch == 'save-as-stat-ch')
                          cb({ err: { code: 'ENOENT', message: 'no such file' } })
                        else
                          base.receive(ch, cb)
                      } }
  return base
}

test('save as', 'asks for a path and writes the buffer there',
     async () => {
       let b, base, panes, saved, text

       panes = setupPanes()
       b = fileBuf('a.txt')
       await setBuf(panes.pB, b)
       await wait(250)
       text = b.text()
       saved = []
       base = saveAsTron(saved)
       try {
         let promptBuf, pv

         Cmd.run('save as', b)
         await wait(100)
         equal(nestOf(panes.pB) ? 1 : 0, 1, 'save as did not ask where to save')
         promptBuf = nestOf(panes.pB)
         pv = await promptView(panes.pB, promptBuf)
         type(pv, 'b.txt')
         Cmd.run('submit', promptBuf)
         await waitFor(() => saved.length > 0 ? 1 : 0, 2000)
         equal(saved[0][0], '/tmp/b.txt', 'the save went to another path')
         equal(saved[0][1], text, 'the save carried other text')
         equal(b.path, '/tmp/b.txt', 'the buffer did not take the new path')
         equal(b.name, 'b.txt', 'the buffer did not take the new name')
       }
       finally {
         globalThis.tron = base
       }
     })

// A bridge whose write fails, the shape of Save As to a directory you cannot
// write. The buffer must stay attached to the file it still holds.
function saveAsErrorTron
(saved) {
  let base

  base = globalThis.tron
  globalThis.tron = { ...base,
                      cmd: async (name, args) => {
                        if (name == 'file.save') {
                          saved.push(args)
                          return 'save-as-ch'
                        }
                        if (name == 'file.stat')
                          return 'save-as-stat-ch'
                        return base.cmd(name, args)
                      },
                      receive: (ch, cb) => {
                        if (ch == 'save-as-ch')
                          cb({ err: { message: 'EACCES: permission denied' } })
                        else if (ch == 'save-as-stat-ch')
                          cb({ err: { code: 'ENOENT', message: 'no such file' } })
                        else
                          base.receive(ch, cb)
                      } }
  return base
}

test('save as', 'a failed write leaves the buffer on its original path',
     async () => {
       let b, base, panes, saved

       panes = setupPanes()
       b = fileBuf('a.txt')
       await setBuf(panes.pB, b)
       await wait(250)
       saved = []
       base = saveAsErrorTron(saved)
       try {
         let promptBuf, pv

         Cmd.run('save as', b)
         await wait(100)
         equal(nestOf(panes.pB) ? 1 : 0, 1, 'save as did not ask where to save')
         promptBuf = nestOf(panes.pB)
         pv = await promptView(panes.pB, promptBuf)
         type(pv, 'b.txt')
         Cmd.run('submit', promptBuf)
         await waitFor(() => saved.length > 0 ? 1 : 0, 2000)
         await wait(50)
         equal(b.path, '/tmp/a.txt', 'the buffer kept the failed path instead of its original')
         equal(b.name, 'a.txt', 'the buffer was renamed by a failed save')
       }
       finally {
         globalThis.tron = base
       }
     })

test('save as', 'writes no debug lines to the message log',
     async () => {
       let b, before, debris, panes

       panes = setupPanes()
       b = fileBuf('a.txt')
       await setBuf(panes.pB, b)
       await wait(250)

       before = Mess.messages().length
       Cmd.run('save as', b)
       await wait(150)

       debris = Mess.messages()
         .slice(before)
         .filter(m => (m.type == 'debug') && String(m.file).endsWith('js/wode.mjs'))
         .map(m => m.text)
       equal(debris.length, 0, 'save as wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
