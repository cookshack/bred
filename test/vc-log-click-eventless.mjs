import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'
import * as Vc from '../js/vc.mjs'
import { setupPanes } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. `click` is
// registered on the VC Log mode and listed by the Execute prompt opened from a
// VC Log buffer; it read `we.e.x` and `we.e.y` before checking the event, so
// the palette path threw `Cannot read properties of undefined (reading 'e')`
// instead of doing nothing when no click was made.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('log click', 'running click from the Execute prompt returns instead of throwing',
     () => {
       let threw

       if (Mode.get('VC Log') == undefined)
         Vc.init()
       setupPanes()
       threw = null
       try {
         Cmd.exec('click', { mode: Mode.get('VC Log') }, 0)
       }
       catch (e) {
         threw = e
       }
       equal(threw?.message || '', '', 'click must not throw when run with no event, got: ' + threw?.message)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
