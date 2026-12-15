import { equal } from 'node:assert/strict'

import * as Bred from '../js/bred.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Ext from '../js/ext.mjs'
import * as Mess from '../js/mess.mjs'
import { setupPanes } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. The core link
// and menu commands registered in `Bred.initCmds` open with
// `we.e.target` (or `we.e.preventDefault`), which throws a TypeError before
// they can report the missing path, URL or menu, or before context menu can
// notice there was no click to open at. A click supplies `we`, so the palette
// path is the one that had no guard.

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
  Ext._internals.reset()
  Bred.initCmds()
}

function runFromExecute
(name) {
  let before, threw, msgs

  before = Mess.messages().length
  threw = null
  try {
    Cmd.exec(name, {}, 0)
  }
  catch (e) {
    threw = e
  }
  equal(threw?.message || '', '',
        name + ' must not throw when run with no event, got: ' + threw?.message)
  msgs = Mess.messages().slice(before)
  return msgs
}

function expectSay
(name, text) {
  let msgs

  msgs = runFromExecute(name)
  equal(msgs.some(m => (m.type == 'say') && (m.text == text)),
        true,
        name + ' must say ' + text)
}

tests = {}

for (let name of [ 'Open Link', 'Open Link In New Tab', 'Open Link In Other Pane' ])
  test('links', name + ' from the Execute prompt reports the missing path, not a TypeError',
       () => {
         boot()
         expectSay(name, 'Target missing path')
       })

test('links', 'Open Externally from the Execute prompt reports the missing URL, not a TypeError',
     () => {
       boot()
       expectSay('Open Externally', 'Target missing URL')
     })

test('menu', 'Open Menu Item from the Execute prompt reports the missing menu, not a TypeError',
     () => {
       let warns, saved

       boot()
       warns = []
       saved = console.warn
       console.warn = msg => warns.push(String(msg))
       try {
         runFromExecute('Open Menu Item')
       }
       finally {
         console.warn = saved
       }
       equal(warns.includes('missing data-menu'), true,
             'Open Menu Item must warn that the click named no menu')
     })

test('menu', 'Context Menu from the Execute prompt does nothing, not a TypeError',
     () => {
       let msgs

       boot()
       msgs = runFromExecute('Context Menu')
       equal(msgs.length, 0, 'Context Menu must not report anything with no event')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
