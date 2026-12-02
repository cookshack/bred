import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Scib from '../js/scib.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so running
// an ordinary command must add nothing to it. `d()` is not silent: it pushes a
// 'debug' message that js/about.mjs draws like any other.
// js/scib.mjs's runText callback logged the `modes` field with `d({ modes })`
// after starting a shell in a buffer, so every scib command (and every Compile,
// which passes modes: [ 'compile' ]) put '{ modes: <object> }' in the log before
// anything was wrong. The modes branch below still has to run.
//
// Same shape as the wode-lang (ch199), menu (ch200) and bred (ch202) logs.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Start a command in a shell buffer and wait until its ready callback has run,
// visible as the mode it sets. runText's callback is synchronous once the view
// is ready, so the mode cannot appear before the rest of the callback has run.
async function run
(sc, spec) {
  let s

  s = { end: 1, ...spec }
  Scib.runText(sc, s)
  await waitFor(() => Pane.current().buf?.mode?.key == (s.modes?.[ 0 ] || 'shell'), 10000)
  return Pane.current().buf
}

// The SCIB debug messages added since `before`, as text.
function debris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/scib.mjs'))
    .map(m => m.text)
}

tests = {}

test('log', 'running a shell command in a buffer writes no SCIB debug line',
     async () => {
       let before, buf

       setupPanes()
       before = Mess.messages().length
       buf = await run('echo hi')
       equal(debris(before).length, 0, 'run wrote: ' + debris(before).join(' | '))
       equal(buf.mode?.key, 'shell', 'the command buffer did not become a shell')
     })

test('log', 'a compile run writes no SCIB debug line and still enters compile mode',
     async () => {
       let before, buf

       setupPanes()
       before = Mess.messages().length
       buf = await run('echo hi', { modes: [ 'compile' ] })
       equal(debris(before).length, 0, 'run wrote: ' + debris(before).join(' | '))
       equal(buf.mode?.key, 'compile', 'the modes list was not applied')
     })

function mochaIt
(cb) {
  return function
         () {
           this.timeout(20000)
           return cb()
         }
}

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     mochaIt(t.cb)))))
