import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Hex from '../ext/hex/hex.mjs'
import * as Mode from '../js/mode.mjs'
import { setupPanes } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. Hex's
// `self insert` is bound to every printable key and opens with `we.key`,
// which throws a TypeError before it can do nothing when no key was typed.
// A key event supplies `we.key`, so the palette path is the one that had no
// guard.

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
  Hex.init()
}

function runFromExecute
() {
  let threw

  threw = null
  try {
    Cmd.exec('self insert', { mode: Mode.get('Hex') }, 0)
  }
  catch (e) {
    threw = e
  }
  equal(threw?.message || '', '',
        'self insert must not throw when run with no event, got: ' + threw?.message)
}

tests = {}

test('hex', 'self insert from the Execute prompt does nothing, not a TypeError',
     () => {
       boot()
       runFromExecute()
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
