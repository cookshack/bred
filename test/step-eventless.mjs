import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Domain from '../ext/step/step.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. `Computed` is
// registered on the Css Rules mode and listed by the Execute prompt opened
// from a Css Rules buffer, but computed() opened with `if (we.e)` before
// checking we, so the palette path threw `Cannot read properties of undefined
// (reading 'e')` instead of taking the fallback it already has for a missing
// event: Pane.current() and the element the Css Rules buffer was opened on.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('css rules', 'Computed from the Execute prompt shows the element\'s computed values, not a TypeError',
     async () => {
       let p, el, threw

       setupPanes()
       Domain.init()
       p = Pane.current()
       el = globalThis.document.createElement('div')
       p.view.buf.vars('css rules').el = el

       threw = null
       try {
         Cmd.exec('Computed', { mode: Mode.get('Css Rules') }, 0)
       }
       catch (e) {
         threw = e
       }
       equal(threw?.message || '', '', 'Computed must not throw when run with no event, got: ' + threw?.message)

       await waitFor(() => Pane.current()?.buf?.name == 'Css Comp', 2000)
       equal(Pane.current().buf.vars('css comp').el == el, true,
             'Computed must open the Css Comp buffer for the current Css Rules element')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
