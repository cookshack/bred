import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Ed from '../js/ed.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as View from '../js/view.mjs'
import * as Vc from '../js/vc.mjs'
import * as Win from '../js/win.mjs'
import { setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// Applying a hunk that is already in the file asks "Looks like hunk is already
// applied. Reverse it?" -- one sentence, nothing to show under the line -- so it
// has the shape every other single-string prompt has: it belongs in the pane and
// must leave the buffer under it in place. js/vc.mjs called `Prompt.yn` with no
// `nest`, so the question opened as a float in `bred-float` and the pane was
// left showing the float's empty frame, exactly the symptom the nesting sweep
// fixed everywhere else (see test/prompt-nest.mjs and test/prompt-nest-pr.mjs).
//
// The run is the real one: an equal buffer on a patch whose hunk is already in
// the file, then `apply hunk` (a in the equal minor mode). `apply hunk` opens
// the file it patches in the pane, so the confirm must appear over that file.
// `patch --dry-run --reverse` succeeding is what raises the question.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The renderer side of the bridge for the run: `file.stat` and `file.get` answer
// like the main process, a `patch` dry run says the hunk reverses cleanly, and
// every other command is a no-op success.
function fakeTron
() {
  let f, n

  n = 0
  f = { cmds: [], ons: new Map(), answers: new Map() }
  f.tron = { cmd: async (name, args) => {
                     let ch

                     f.cmds.push({ name, args })
                     ch = 'fake-' + (n++)
                     if ((name == 'shell') || (name == 'shell.run')) {
                       // Shell.runToString registers its listener first and then
                       // asks for the run; the answer belongs to that channel.
                       args = args || []
                       if (name == 'shell')
                         setTimeout(() => {
                           let h

                           h = f.ons.get(args[0])
                           if (h)
                             h({ stdout: '', close: 1, code: 0 })
                         }, 0)
                       return args[0]
                     }
                     if (name == 'file.stat')
                       f.answers.set(ch, { err: 0, data: { mode: 0o100000 } })
                     else if (name == 'file.get')
                       f.answers.set(ch, { err: 0,
                                           data: 'one\nTWO\n',
                                           stat: { mtimeMs: 1 },
                                           realpath: '/tmp/a.txt' })
                     else
                       f.answers.set(ch, { err: 0 })
                     return ch
                   },
             receive: (ch, cb) => {
                        let a

                        a = f.answers.get(ch) || { err: 0 }
                        f.answers.delete(ch)
                        cb(a)
                      },
             on: (ch, cb) => {
                   f.ons.set(ch, cb)
                   return () => f.ons.delete(ch)
                 },
             send: () => {},
             acmd: async name => {
                     if (name == 'project.root')
                       return { dir: '/tmp' }
                     if (name == 'file.save.tmp')
                       return { file: '/tmp/bred-hunk.diff', dir: '/tmp/bred-hunk' }
                     if (name == 'peer.get')
                       return { fresh: 1, text: '', version: 0 }
                     return {}
                   } }
  return f
}

// The equal buffer `apply hunk` runs in: a patch whose one hunk is already in
// `/tmp/a.txt`, with the point on the hunk header (that is where `currentH` and
// `currentOldFile` read the file name from).
async function equalBuffer
() {
  let b, panes, v

  if (Mode.get('equal') == undefined)
    Vc.init()
  panes = setupPanes()
  b = Buf.add('vc reverse diff', 'ed', Ed.divW('/tmp', 'diff'), '/tmp')
  await setBuf(panes.pB, b)
  v = View.current(panes.pB)
  v.ed.dispatch({ changes: { from: 0,
                             to: v.ed.state.doc.length,
                             insert: [ '--- a.txt',
                                       '+++ a.txt',
                                       '@@ -1,2 +1,2 @@',
                                       ' one',
                                       '-two',
                                       '+TWO' ].join('\n') + '\n' } })
  v.ed.dispatch({ selection: { anchor: v.ed.state.doc.line(3).from } })
  b.addMode('equal')
  await wait(20)
  return { b, panes, v }
}

function confirmRow
(p) {
  if (p?.buf == undefined)
    return 0
  return p.buf.views.find(v => v.ele)?.ele?.querySelector('.bred-confirm-w')
}

test('nest', 'the already-applied confirm asks in the pane instead of replacing the diff',
     async () => {
       let before, f, p, prev, row

       ({ b: before } = await equalBuffer())
       f = fakeTron()
       prev = globalThis.tron
       globalThis.tron = f.tron
       try {
         Cmd.run('apply hunk', before)
         // Either shape counts as "the question opened": the fixed one puts a
         // confirm row in the pane, the base one a float in `bred-float`.
         await waitFor(() => ((confirmRow(Pane.current()) ? 1 : 0)
                              || (Area.getByName(Win.current(), 'bred-float') ? 1 : 0)),
                       3000)
       }
       finally {
         globalThis.tron = prev
       }

       p = Pane.current()
       row = confirmRow(p)
       // `apply hunk` opens the file it patches in the pane, so the buffer under
       // the question is that file, not the diff.
       equal(Area.getByName(Win.current(), 'bred-float') ? 1 : 0, 0,
             'the question went to a float area')
       equal(p?.buf?.name == 'a.txt', true,
             'the pane kept the file being patched: it shows ' + p?.buf?.name)
       equal(row ? 1 : 0, 1, 'the question has no confirm row in the pane')
       equal(row?.textContent.includes('already applied') ? 1 : 0, 1,
             'the confirm row does not hold the question')

       // A nested confirm installs a minor mode on the parent buffer; cancel it
       // so the float map this run leaves behind is not handed to the next file.
       if (p?.buf?.vars('prompt')?.confirm)
         Cmd.run('nested cancel', p.buf)
       else
         Cmd.run('close demand')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
