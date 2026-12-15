import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Exec from '../js/exec.mjs'
import * as Pane from '../js/Pane.mjs'
import { setupPanes, setBuf } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. Execute mode
// registers `self insert` as the named `selfIns` handler, which reads
// `we.e.key` inside `if (Css.has(w, 'execute-w'))`. Opening the Execute prompt
// from an Execute buffer and picking `self insert` therefore threw a TypeError
// instead of leaving the needle alone when no key was typed.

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
  Exec.init()
}

async function executeBuf
() {
  let buf, p

  boot()
  p = Pane.current()
  buf = Buf.add('Execute', 'execute', Exec.divW(), '/tmp')
  await setBuf(p, buf)
  return { p, buf }
}

tests = {}

test('execute', 'self insert from the Execute prompt does nothing, not a TypeError',
     async () => {
       let buf, threw

       ({ buf } = await executeBuf())
       threw = null
       try {
         Cmd.exec('self insert', buf, 0)
       }
       catch (e) {
         threw = e
       }
       equal(threw?.message || '', '',
             'self insert must not throw when run with no event, got: ' + threw?.message)
     })

test('execute', 'self insert with a key event still types into the needle',
     async () => {
       let buf, p

       ({ p, buf } = await executeBuf())
       Cmd.run('self insert', buf, 1, { e: { key: 'x' } })
       equal(p.view.ele.querySelector('.execute-needle').textContent, 'x',
             'self insert with a key event must add its char to the needle')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
