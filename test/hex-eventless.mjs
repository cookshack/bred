import { equal } from 'node:assert/strict'

import { divCl } from '../js/dom.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Hex from '../ext/hex/hex.mjs'
import * as Mode from '../js/mode.mjs'
import * as View from '../js/view.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The Execute prompt (`A-x`, `js/exec.mjs`) runs the chosen command with
// `Cmd.exec(name, buf, u)` and no event, so `we` is undefined. Hex's
// `self insert` is bound to every printable key, and Em supplies the key at
// `we.e.key` on a wrapped event: an eventless guard must test `we?.e?.key`,
// not `we?.key`, or every real key returns early and inserts nothing.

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

test('hex', 'self insert writes the byte a real key event names',
     async () => {
       let panes, view, body, line, hexs, ascii, u8, a, u8s

       boot()
       panes = setupPanes()
       await setBuf(panes.pB, fileBuf('a.txt'))
       await wait(200)
       view = View.current(panes.pB)
       u8s = new Uint8Array([ 0 ])
       view.buf.vars('hex').u8s = u8s

       body = divCl('hex-main-body')
       line = divCl('hex-line hex-cur')
       hexs = divCl('hex-hexs')
       ascii = divCl('hex-ascii')
       u8 = divCl('hex-u8 hex-col-0 hex-cur', '00', { 'data-addr': 0 })
       a = divCl('hex-a hex-cur', '.')
       hexs.appendChild(u8)
       ascii.appendChild(a)
       line.appendChild(hexs)
       line.appendChild(ascii)
       body.appendChild(line)
       view.ele.appendChild(body)

       Cmd.runMo('self insert', 'Hex', 1, { e: { key: 'a' } })

       equal(u8s[0], 97, 'the byte at the cursor takes the typed character')
       equal(u8.innerText, '61', 'the hex column shows the new byte')
       equal(a.innerText, 'a', 'the ascii column shows the new character')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
