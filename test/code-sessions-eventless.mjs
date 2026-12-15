import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Sessions from '../ext/code/sessions.mjs'
import { setupPanes } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined.
// `open code session` opens with `we.e.target`, and `delete session` opens
// with `we.e.target.dataset.sessionId` before checking either exists, so both
// throw a TypeError instead of doing nothing when no row was clicked. A click
// supplies `we.e.target`, so the palette path is the one that had no guard.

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
  Sessions.init([], {})
}

function runFromExecute
(name) {
  let before, threw

  before = Mess.messages().length
  threw = null
  try {
    Cmd.exec(name, { mode: Mode.get('Code Sessions') }, 0)
  }
  catch (e) {
    threw = e
  }
  equal(threw?.message || '', '',
        name + ' must not throw when run with no event, got: ' + threw?.message)
  equal(Mess.messages().slice(before).length, 0,
        name + ' must do nothing when no row was clicked')
}

tests = {}

test('open code session', 'from the Execute prompt does nothing, not a TypeError',
     () => {
       boot()
       runFromExecute('open code session')
     })

test('delete session', 'from the Execute prompt does nothing, not a TypeError',
     () => {
       boot()
       runFromExecute('delete session')
       equal(Pane.current()?.buf?.vars('prompt')?.nest || null, null,
             'delete session must not open a confirm with no row')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
