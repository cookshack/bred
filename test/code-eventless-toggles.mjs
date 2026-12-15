import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Code from '../ext/code/code.mjs'
import * as Mode from '../js/mode.mjs'
import { setupPanes } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. `toggle details`
// and `toggle question option` are both registered in Code mode and open with
// `we.e.target.closest(...)`, which throws a TypeError before they can decide
// there was no clicked message tool or option. A click supplies `we.e.target`,
// so the palette path is the one that had no guard.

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
  Code.init()
}

function runFromExecute
(name) {
  let threw

  threw = null
  try {
    Cmd.exec(name, { mode: Mode.get('code') }, 0)
  }
  catch (e) {
    threw = e
  }
  equal(threw?.message || '', '', name + ' must not throw when run with no event, got: ' + threw?.message)
}

tests = {}

test('code', 'toggle details from the Execute prompt does nothing, not a TypeError',
     () => {
       boot()
       runFromExecute('toggle details')
     })

test('code', 'toggle question option from the Execute prompt does nothing, not a TypeError',
     () => {
       boot()
       runFromExecute('toggle question option')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
