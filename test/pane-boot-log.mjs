import { deepEqual, equal } from 'node:assert/strict'
import * as Buf from '../js/Buf.mjs'
import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import { setupPanes } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so closing
// a buffer must add nothing to it. `d()` is not silent: it pushes a 'debug'
// message that js/about.mjs draws like any other. `Buf.remove` falls back to
// `Pane.bootBuf` when the ring has no successor, and js/pane.mjs's bootBuf()
// logged 'using boot buf' before its cache check and 'Making boot buf' when it
// built the empty buffer -- so closing the last buffer in a pane, the ordinary
// close-buffer path, left a debug line naming js/pane.mjs. Same shape as the
// menu, win, bred, wode and buf logs (ch200-ch204).
//
// The log line is not the fallback: the empty buffer is, and a fix must keep it.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The debug messages js/pane.mjs added since `before`, as text.
function paneDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/pane.mjs'))
    .map(m => m.text)
}

tests = {}

test('log', 'closing the last buffer writes no PANE debug line',
     () => {
       let before, panes

       panes = setupPanes()
       Buf.getRing().splice(0, Buf.getRing().length)
       before = Mess.messages().length
       panes.pA.buf.remove()
       deepEqual(paneDebris(before), [])
     })

// The fallback that made the log line worth removing: with no ring entry left
// the pane must still get the empty drawable buffer, not the one just removed.
test('log', 'closing the last buffer still leaves an empty drawable buffer',
     () => {
       let b, panes

       panes = setupPanes()
       Buf.getRing().splice(0, Buf.getRing().length)
       panes.pA.buf.remove()
       b = Pane.bootBuf()
       equal(b.mode.key, 'div')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
