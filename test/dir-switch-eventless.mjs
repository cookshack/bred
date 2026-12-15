import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Dir from '../js/dir.mjs'
import * as Mess from '../js/mess.mjs'
import * as Mode from '../js/mode.mjs'
import * as Scroll from '../js/scroll.mjs'
import { setupPanes } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. `switch-to-buf`
// is registered globally by `Dir.init` and opens with
// `we.e.target.closest('[data-buf-id]')`, which throws a TypeError before it can
// report the missing buffer id its else branch already writes. A click supplies
// `we.e.target`, so the palette path is the one that had no guard.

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
  Scroll.init()
  Dir.init()
}

tests = {}

test('dir', 'switch-to-buf from the Execute prompt reports the missing buffer, not a TypeError',
     () => {
       let before, threw

       boot()
       before = Mess.messages().length
       threw = null
       try {
         Cmd.exec('switch-to-buf', { mode: Mode.get('Dir') }, 0)
       }
       catch (e) {
         threw = e
       }
       equal(threw?.message || '', '', 'switch-to-buf must not throw when run with no event, got: ' + threw?.message)
       equal(Mess.messages().slice(before).some(m => (m.type == 'yell') && m.text.startsWith('Missing buffer')),
             true,
             'it must say the click named no buffer')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
