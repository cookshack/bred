import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as View from '../js/view.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined.
// `add char to search` is bound to every printable key while an incremental
// search is open, and reads `we.e.key` inside `if (s.st)`. Running it from the
// Execute prompt while a search is active therefore threw a TypeError instead
// of leaving the needle alone when no key was typed.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('search', 'add char to search from the Execute prompt does nothing, not a TypeError',
     async () => {
       let panes, threw, view

       panes = setupPanes()
       await setBuf(panes.pB, fileBuf('a.txt'))
       await wait(200)
       view = View.current(panes.pB)
       Cmd.run('find', view.buf)
       Cmd.run('add char to search', view.buf, 1, { e: { key: 'f' } })

       threw = null
       try {
         Cmd.exec('add char to search', view.buf, 0)
       }
       catch (e) {
         threw = e
       }
       equal(threw?.message || '', '',
             'add char to search must not throw when run with no event, got: ' + threw?.message)
       Cmd.run('search cancel', view.buf)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
