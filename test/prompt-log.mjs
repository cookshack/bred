import { equal } from 'node:assert/strict'

import * as Hist from '../js/hist.mjs'
import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so opening
// a prompt must add nothing to it. `d()` is not silent: it pushes a 'debug'
// message that js/about.mjs draws like any other, and every `d()` on the open
// path left one behind: `PROMPT ask`, a pane setBuf/clearInput/flushInput report
// per view, `VIEW ... new view`/`fresh content`/`placeholder` from the view, and
// `WODE peer.get`/`vsetLang`/`ready empty ed` from the editor starting.
// Twenty-four lines of debris for one C-x b, before the user has typed.
//
// The same shape as the nest, switch, dir, shell and ed logs (ch150-ch157).

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// Every debug message added since `before`, as 'file: text', so a failure names
// the line rather than only its count.
function debris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug')
    .map(m => String(m.file).replace(/^.*\/js\//, 'js/') + ': ' + m.text)
}

async function openPrompt
() {
  let p

  Prompt.ask({ hist: Hist.make('prompt-log', 1) }, () => {})
  await waitFor(() => Pane.current()?.buf?.vars('prompt')?.hist, 3000)
  p = Pane.current()
  await waitFor(() => p.buf.views.length && p.buf.views[0].ready, 3000)
  await wait(100)
  return p.buf
}

test('prompt log', 'opening a prompt adds no debug lines to the message log',
     async () => {
       let before, lines

       setupPanes()
       before = Mess.messages().length
       await openPrompt()
       lines = debris(before)
       equal(lines.length, 0, 'opening a prompt wrote debug lines: ' + lines.join(' | '))
     })

test('prompt log', 'typing in a prompt adds no debug lines to the message log',
     async () => {
       let before, buf, lines

       setupPanes()
       await openPrompt()
       before = Mess.messages().length
       buf = Pane.current().buf
       buf.append('abc')
       await wait(100)
       lines = debris(before)
       equal(lines.length, 0, 'typing in a prompt wrote debug lines: ' + lines.join(' | '))
     })

// Only what js/prompt.mjs itself added. The suite runs this file beside
// others, and a peer's delayed debug line (ext/code's CO heartbeat report, for
// one) can arrive during any wait, so "no debug lines at all" is not a claim
// this path can keep -- the defect is prompt.mjs writing one on `choose`.
function ownDebris
(before) {
  return debris(before).filter(l => l.startsWith('js/prompt.mjs: '))
}

// `choose` is the other prompt a user opens from a command, and it had its own
// stray `d(chooseCb)` on the open path -- `d()` is not silent, so every Agent,
// model and variant chooser left a `function` line in the Messages buffer. The
// agent/model/variant menus in ext/code are the ordinary path to it.
test('prompt log', 'opening a choose prompt adds no debug line from prompt.mjs',
     async () => {
       let before, lines

       setupPanes()
       before = Mess.messages().length
       Prompt.choose('Pick one', [ 'a', 'b' ], {}, () => {})
       await wait(100)
       lines = ownDebris(before)
       equal(lines.length, 0, 'opening a choose prompt wrote debug lines: ' + lines.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
