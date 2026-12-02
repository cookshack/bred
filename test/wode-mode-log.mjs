import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so opening a
// file must add nothing to it. js/wode-view.mjs was made quiet (ch163), but it
// chooses the mode through `WodeMode.modeFor`, and that module imported `d`
// straight from mess.mjs: one open left `modeFor path: <path>`, `modeFor real:
// <path>` and `modeFor lang: <id>` behind. Three lines of debris for one file,
// before the user has typed a key -- the same shape as the wode-view, prompt,
// dir, shell and ed logs.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The debug messages js/wode-mode.mjs added since `before`, as text, so a
// failure names the line rather than only its count.
function wmodeDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/wode-mode.mjs'))
    .map(m => m.text)
}

test('log', 'opening a file writes no WODE mode debug lines',
     async () => {
       let before, debris, panes

       panes = setupPanes()
       before = Mess.messages().length
       await setBuf(panes.pB, fileBuf('a.txt'))
       await wait(200)
       debris = wmodeDebris(before)
       equal(panes.pB.buf.text(), 'the file content\n', 'the file was not opened')
       equal(debris.length, 0, 'opening a file wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
