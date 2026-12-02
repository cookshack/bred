import { deepEqual, equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'

// The message log is what the user reads when something goes wrong, so
// recentering must add nothing to it. `d()` is not silent: it pushes a 'debug'
// message that js/about.mjs draws like any other. js/Pane.mjs's recenter was
// only `d('r')`, and js/bred.mjs binds `Em.on('C-l', 'recenter')` to
// `Cmd.add('recenter', () => Pane.recenter())` for every view without a binding
// of its own, so pressing C-l in a directory, the welcome page or a man page put
// a bare 'r' in the log. An editor view hides the global binding behind the Ed
// mode's own C-l, which is why the line survived the sweep that removed its
// neighbours. Same shape as the style, open, wode and view logs (ch151-ch193).
//
// Nothing is reported when a recenter cannot happen: the view that would scroll
// has its own binding, and this one is deliberately a no-op elsewhere.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The PANE debug messages added since `before`, as text.
function paneDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/Pane.mjs'))
    .map(m => m.text)
}

tests = {}

test('log', 'recentering writes no PANE debug line',
     () => {
       let before

       before = Mess.messages().length
       Pane.recenter()
       deepEqual(paneDebris(before), [])
     })

// The command still has to run: C-l is bound to it in every view without an
// editor binding of its own, so the fix must leave a callable no-op, not throw.
test('log', 'recentering still runs for a view that cannot scroll',
     () => {
       equal(Pane.recenter(), undefined)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
