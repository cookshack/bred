import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Open from '../js/open.mjs'
import * as Pane from '../js/Pane.mjs'
import * as View from '../js/view.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// The Open prompt's refresh() asks dir.get on every buffer change. Replies cross
// IPC asynchronously, so a request started for an earlier keystroke can land
// after the newer one. Without a sequence guard it clears .bred-open-under and
// redraws the older, unfiltered listing over the newer one, which is the stale
// reply race js/dir.mjs's fill() already guards with fillSeq.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

Open.init()

// Hold every dir.get reply until the test resolves it by hand, in the order it
// chooses, so the older request can be answered after the newer one.
function mockDirGet
() {
  let base, pending

  base = globalThis.tron
  pending = []
  globalThis.tron = { ...base,
                      cmd: async (name, args) => {
                             if (name == 'dir.get') {
                               let ch

                               ch = 'dir-get-' + pending.length
                               pending.push({ ch, args })
                               return ch
                             }
                             return base.cmd(name, args)
                           },
                      receive: (ch, cb) => {
                                 if (String(ch).startsWith('dir-get-')) {
                                   pending.find(p => p.ch == ch).cb = cb
                                   return
                                 }
                                 base.receive(ch, cb)
                               } }
  return pending
}

function rows
(p) {
  return p.view.ele.querySelectorAll('.bred-open-under-f').length
}

function type
(p, text) {
  let v

  v = View.current(p)
  v.ed.dispatch({ changes: { from: 0, insert: text }, selection: { anchor: text.length } })
}

test('race', 'an older dir.get reply does not repaint a newer listing',
     async () => {
       let panes, pending, p, a, b

       panes = setupPanes()
       pending = mockDirGet()
       Cmd.run('open file', panes.pB.buf)
       await waitFor(() => Pane.current()?.buf?.name == 'Open', 2000)
       p = Pane.current()
       await waitFor(() => (pending.length == 1) && pending[0].cb, 2000)
       type(p, 'a')
       await waitFor(() => (pending.length == 2) && pending[1].cb, 2000)

       a = { name: 'a.txt', stat: { mode: 0o100644, size: 1, mtimeMs: 1 }, hidden: 0, bak: 0 }
       b = { name: 'b.txt', stat: { mode: 0o100644, size: 1, mtimeMs: 1 }, hidden: 0, bak: 0 }

       // The newer keystroke's reply lands first and filters to a.txt.
       pending[1].cb({ err: 0, data: [ a ] })
       await waitFor(() => rows(p) == 1, 2000)

       // The older request's reply lands last; it must not clear the
       // filtered listing and repaint the old unfiltered one.
       pending[0].cb({ err: 0, data: [ a, b ] })
       await wait(30)
       equal(rows(p), 1, 'the stale listing repainted over the newer one')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
