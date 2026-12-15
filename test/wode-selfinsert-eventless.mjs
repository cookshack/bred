import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'
import * as Wode from '../js/wode.mjs'
import { fileBuf, setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. Ed registers
// `self insert` as `Backend.selfInsert`, which for the codemirror backend is
// Wode.selfInsert. It reads `we.key` before checking that there was a key
// event, so picking it from the Execute prompt throws a TypeError instead of
// doing nothing when no key was typed. A key event carries the key at
// `we.e.key` (the shape Ed.charForInsert reads), so the guard and modifier
// check must use that path and a real key must still insert.

let tests, inited

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function boot
() {
  setupPanes()
  if (inited)
    return
  inited = 1
}

function runFromExecute
() {
  let threw

  threw = null
  try {
    Cmd.exec('self insert', { mode: Mode.get('ed') }, 0)
  }
  catch (e) {
    threw = e
  }
  equal(threw?.message || '', '',
        'self insert must not throw when run with no event, got: ' + threw?.message)
}

tests = {}

test('wode', 'self insert from the Execute prompt does nothing, not a TypeError',
     () => {
       boot()
       runFromExecute()
     })

test('wode', 'self insert with a key event still inserts the typed char',
     async () => {
       let b, panes, v

       panes = setupPanes()
       b = fileBuf('a.txt')
       await setBuf(panes.pB, b)
       await waitFor(() => b.anyView()?.ed)
       v = b.anyView()
       v.ed.dispatch({ changes: { from: 0, to: v.ed.state.doc.length, insert: 'v1' },
                       selection: { anchor: 0 } })
       Wode.selfInsert(1, { e: { key: 'x' } })
       equal(v.ed.state.doc.toString(), 'xv1',
             'self insert with a key event must insert its char')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
