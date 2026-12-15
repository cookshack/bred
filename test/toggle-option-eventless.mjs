import { equal } from 'node:assert/strict'

import * as About from '../js/about.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import * as Mode from '../js/mode.mjs'
import * as OptUi from '../js/opt-ui.mjs'
import { setupPanes } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. Both Options and
// Help: Buffer register a `toggle option` copy that opens with
// `we.e.target.dataset.name`, which throws a TypeError before it can report the
// missing name. A click supplies `we.e.target`, so the palette path is the one
// that had no guard.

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
  OptUi.init()
  About.init()
}

function runFromExecute
(modeKey) {
  let before, threw

  before = Mess.messages().length
  threw = null
  try {
    Cmd.exec('toggle option', { mode: Mode.get(modeKey) }, 0)
  }
  catch (e) {
    threw = e
  }
  equal(threw?.message || '', '', 'toggle option must not throw when run with no event, got: ' + threw?.message)
  equal(Mess.messages().slice(before).some(m => (m.type == 'yell') && (m.text == 'Missing name')),
        true,
        'it must say the click named no option')
}

tests = {}

test('options', 'toggle option from the Execute prompt reports the missing name, not a TypeError',
     () => {
       boot()
       runFromExecute('Options')
     })

test('help buffer', 'toggle option from the Execute prompt reports the missing name, not a TypeError',
     () => {
       boot()
       runFromExecute('Help: Buffer')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
