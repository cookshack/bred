import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import * as Ext from '../js/ext.mjs'
import * as Pane from '../js/Pane.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so opening
// the Extensions page must add nothing to it. `d()` is not silent: it pushes a
// 'debug' message that js/about.mjs draws like any other. js/ext.mjs imported
// `d` straight from mess.mjs and its viewInit logged the whole `Tron.cmd`
// reply with `d({ data })` before building the list, so every open and every
// refresh of the page put '{ data: <object> }' in the user's Messages log
// before anything was wrong. The add-extension success callback logged the
// same object after `ext.add`.
//
// The reply still has to be read; only the log line is debris. Same shape as
// the menu, about, lint and browse logs (ch200, ch207, ch209, ch210).

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The EXT debug messages added since `before`, as text, so a failure names the
// line rather than only its count.
function extDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/ext.mjs'))
    .map(m => m.text)
}

test('log', 'opening the extensions page writes no EXT debug line',
     async () => {
       let before, p

       setupPanes()
       Ext.init()

       before = Mess.messages().length
       Cmd.run('extensions')
       // The ext.all reply arrives on a later turn, and the log line is written
       // before the list is built, so wait for the list itself: waiting for the
       // mode only says the buffer exists, and the debris would not be there yet.
       await waitFor(() => Pane.current().view?.ele?.innerHTML.includes('bred-exts-all'), 10000)
       p = Pane.current()

       // The page was built, so the only reason for debris is the logging.
       equal(p.buf.name, 'Extensions', 'the page did not open')
       equal(extDebris(before).length, 0, 'opening the page wrote: ' + extDebris(before).join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
