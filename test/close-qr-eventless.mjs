import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'
import * as Win from '../js/win.mjs'
import { fileBuf, setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. `close qr and
// pass through` is registered in the query-replace (`qr`) mode, so the Execute
// prompt opened from the QR buffer lists it. It closes the prompt and then
// reads `we.mouse` (and `we.buf`) without checking that there was an event, so
// the palette path threw a TypeError after closing instead of simply closing.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('qr', 'close qr and pass through from the Execute prompt closes the prompt, not a TypeError',
     async () => {
       let panes, p, a, threw

       panes = setupPanes()
       p = panes.pA
       a = fileBuf('a.txt')
       await setBuf(p, a)
       await waitFor(() => a.views.some(v => v.ready && v.ed), 2000)
       p.focus()
       Cmd.run('query replace', p.buf, 1)

       threw = null
       try {
         Cmd.exec('close qr and pass through', { mode: Mode.get('qr') }, 0)
       }
       catch (e) {
         threw = e
       }
       equal(threw?.message || '', '',
             'close qr and pass through must not throw when run with no event, got: ' + threw?.message)
       equal(Area.current(Win.current())?.name, 'bred-main',
             'the prompt float must be closed and the main area shown')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
