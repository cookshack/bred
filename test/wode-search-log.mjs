import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import * as View from '../js/view.mjs'
import * as Wode from '../js/wode.mjs'
import { fileBuf, pointOf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so stepping
// back through an incremental search must not add to it. `d()` is not silent: it
// pushes a 'debug' message that js/about.mjs draws like any other, and
// js/wode.mjs imports it live from mess.mjs. `setDecorMatch` and `setDecorAll`
// each logged before they re-ran the search decoration, and js/bred.mjs calls
// both on every `remove char from search`, so every Backspace in the mini-search
// put 'redecorate match' and 'redecorate all' in the user's Messages log. The
// same shape as the replace (ch211), recenter (ch197), indent (ch203) and
// completion (ch222) debris.
//
// `setDecorMatch`'s update was behind an `if (0)` in wode-find's own decorator,
// so the hook did nothing but log; deleting it is the whole answer there. The
// pin drives the real path -- `find`, two characters that match, then `remove
// char from search` -- and asserts the search still lands back on the shorter
// match, and that `setDecorAll` is still handed the new needle, so a fix that
// removes the decoration work rather than only the logging fails too.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The debug messages js/wode.mjs added since `before`, as text, so a failure
// names the line rather than only its count.
function wodeDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/wode.mjs'))
    .map(m => m.text)
}

async function openFile
(panes) {
  await setBuf(panes.pB, fileBuf('a.txt'))
  await wait(200)
  return View.current(panes.pB)
}

function typeChar
(buf, key) {
  Cmd.run('add char to search', buf, 1, { e: { key } })
}

test('search log', 'stepping back through a search writes no WODE debug line to the message log',
     async () => {
       let before, debris, panes, view

       panes = setupPanes()
       view = await openFile(panes)
       equal(view?.ed == undefined, false, 'the file was not opened in an editor')
       // the test buffer's content is 'the file content\n'; 'fi' matches it
       Cmd.run('find', view.buf)
       typeChar(view.buf, 'f')
       typeChar(view.buf, 'i')
       before = Mess.messages().length
       Cmd.run('remove char from search', view.buf)
       debris = wodeDebris(before)
       // the step back is still a step back: the cursor is at the end of the
       // shorter match ('f' at 4..5), not where 'fi' (4..6) left it
       equal(pointOf(view), 5, 'the search did not step back to the shorter match')
       equal(debris.length, 0, 'stepping back wrote: ' + debris.join(' | '))
       // leave the global key handler as it was for the next test in the process
       Cmd.run('search cancel', view.buf)
     })

test('search log', 'setDecorAll still re-runs the needle\'s highlights and writes nothing',
     async () => {
       let before, debris, seen, st, view

       view = await openFile(setupPanes())
       st = { decorAll: { update: data => seen.push(data.needle) },
              decorMatch: { update: () => {} } }
       seen = []
       before = Mess.messages().length
       Wode.setDecorAll(st, view, 'fi')
       debris = wodeDebris(before)
       // the re-decorate is why the function exists: the all-matches highlight
       // must be given the shorter needle, not just lose its log line
       equal(seen.length, 1, 'setDecorAll did not update the all-matches decoration')
       equal(seen[0], 'fi', 'setDecorAll updated with the wrong needle')
       equal(debris.length, 0, 'setDecorAll wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
