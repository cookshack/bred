import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as WodeHi from '../js/wode-hi.mjs'
import { setupPanes } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so setting
// up the editor at startup must add nothing to it. `d()` is not silent: it
// pushes a 'debug' message that js/about.mjs draws like any other.
// js/wode-hi.mjs's init defined the state-highlighters field and then logged the
// field itself with a bare `d({ stateHighlighters })`, so every ordinary start
// put an entry reading '{ stateHighlighters: <object> }' in the log before
// anything was wrong. Wode.init calls this on every start.
//
// Same shape as the wode-lang (ch199), menu (ch200), style, ed and open startup
// logs. The field has to stay -- it is how a view change refreshes highlights --
// so the same test asks for the silence and for the field, and a fix that
// deletes the work fails too.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The WODE HI debug messages added since `before`, as text.
function hiDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/wode-hi.mjs'))
    .map(m => m.text)
}

tests = {}

test('log', 'initialising the highlighters writes no WODE HI debug line',
     () => {
       let before, debris

       setupPanes()
       before = Mess.messages().length
       WodeHi.init()
       debris = hiDebris(before)
       equal(debris.length, 0, 'init wrote: ' + debris.join(' | '))
       equal(typeof WodeHi.stateHighlighters, 'object', 'no state highlighters field')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
