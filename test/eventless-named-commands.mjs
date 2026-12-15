import { equal } from 'node:assert/strict'

import * as Bred from '../js/bred.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Ext from '../js/ext.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import * as Win from '../js/win.mjs'
import { setupPanes, wait } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs a command with
// `Cmd.exec(name, buf, 0)` and no event, so `we` is undefined. A few handlers
// were missed by the inline-handler sweep: they are named functions, or guard
// only `we.e?` (optional on e rather than we). `click` and `click aux` call
// `focus(we)`, which reads `we.e`; `choose` reads `we.e` while a chooser is
// open; and Shell's `self insert` hands `we` to `Ed.charForInsert` while a
// process is busy. Each should do nothing with no event rather than throw a
// TypeError out of Execute.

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
    return Win.current()
  inited = 1
  Ext._internals.reset()
  Bred.initCmds()
  return Win.current()
}

function runFromExecute
(name, buf) {
  let threw

  threw = null
  try {
    Cmd.exec(name, buf || {}, 0)
  }
  catch (e) {
    threw = e
  }
  equal(threw?.message || '',
        '',
        name + ' must not throw with no event, got: ' + threw?.message)
}

tests = {}

test('click', 'click and click aux from the Execute prompt do nothing, not a TypeError',
     () => {
       let win

       win = boot()
       win.context = { close: () => {} }
       win.menu = { close: () => {} }
       runFromExecute('Click')
       runFromExecute('Click Aux')
     })

test('choose', 'choose from the Execute prompt while a chooser is open does nothing, not a TypeError',
     async () => {
       let choices

       boot()
       choices = []
       Prompt.choose('Pick a model', [ 'a', 'b' ], {}, choice => choices.push(choice))
       await wait(50)
       runFromExecute('Choose')
       equal(choices.length, 0, 'no choice was clicked')
       Prompt.close()
     })

test('shell', 'Shell self insert from the Execute prompt while busy does nothing, not a TypeError',
     () => {
       let p

       boot()
       p = Pane.current()
       p.buf.vars('shell').code = 'sleep 10'
       runFromExecute('Self Insert', { mode: Mode.get('Shell') })
       equal(p.buf.vars('shell').code, 'sleep 10', 'the running command is left alone')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
