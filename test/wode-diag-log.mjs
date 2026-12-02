import { equal } from 'node:assert/strict'

import * as CMLint from '../lib/@codemirror/lint.js'
import * as Mess from '../js/mess.mjs'
import * as View from '../js/view.mjs'
import * as Wode from '../js/wode.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so jumping
// to a diagnostic must add nothing to it. `d()` is not silent: it pushes a
// 'debug' message that js/about.mjs draws like any other. Wode.firstDiagnostic
// opened its forEachDiagnostic callback with `d(diag)`, so every press of the
// lint marker in an editor head (js/ed.mjs's `data-run: 'first diagnostic'`)
// left the whole diagnostic object -- `{ from, to, severity, message }` -- in
// the user's Messages log.
//
// The same shape as the prompt, dir, shell, ed, view, lsp and vc logs
// (ch150-ch218).

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The debug messages js/wode.mjs added since `before`, as text, so a failure
// names the line rather than only its count.
function wodeDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/wode.mjs'))
    .map(m => m.text)
}

test('log', 'jumping to the first diagnostic writes no WODE debug line',
     async () => {
       let before, debris, ed, panes

       panes = setupPanes()
       // The view's update listener draws the diagnostic through the window's
       // own element (js/wode-view.mjs's diagnose), and pane-helpers' window
       // has none; without it the listener throws while the diagnostics are
       // set, which would make the test noisy for a reason of its own.
       globalThis.bredWin.diag = globalThis.document.createElement('div')
       globalThis.bredWin.diag.innerHTML = '<div><span></span><span></span></div>'
       await setBuf(panes.pB, fileBuf('a.js'))
       await wait(20)

       ed = View.current(panes.pB).ed
       ed.dispatch(CMLint.setDiagnostics(ed.state,
                                         [ { from: 6, to: 7, severity: 'error', message: 'nope', source: 'eslint' } ]))

       before = Mess.messages().length
       Wode.firstDiagnostic()
       debris = wodeDebris(before)

       // The point moved to the diagnostic, so the only reason for debris is
       // the logging.
       equal(ed.state.selection.main.head, 6, 'the point did not move to the diagnostic')
       equal(debris.length, 0, 'first diagnostic wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
