import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import * as WCommon from '../js/wode-common.mjs'

// The message log is what the user reads when something goes wrong, so moving
// a selection must add nothing to it. `d()` is not silent: it pushes a 'debug'
// message that js/about.mjs draws like any other. js/wode-common.mjs imported
// `d` straight from mess.mjs, so its `vsetSel` -- the call behind the repeat
// search in js/wode-find.mjs and the marked topLevelStart/topLevelEnd moves --
// wrote the literal 'vsetSel' on every call. The same shape as the prompt, dir,
// shell, ed, view and wode logs (ch150-ch192).

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function makeEd
(docLength) {
  let o

  o = { ed: { state: { doc: { length: docLength } } } }
  o.ed.dispatch = tr => o.seen = tr
  return o
}

// The debug messages js/wode-common.mjs added since `before`, as text, so a
// failure names the line rather than only its count.
function commonDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/wode-common.mjs'))
    .map(m => m.text)
}

tests = {}

test('log', 'setting a selection writes no WODE debug lines',
     () => {
       let before, debris, e

       e = makeEd(10)
       before = Mess.messages().length
       WCommon.vsetSel({ ed: e.ed }, 2, 5, 0)
       debris = commonDebris(before)
       equal(e.seen.selection.anchor, 2, 'the selection did not move')
       equal(debris.length, 0, 'setting a selection wrote: ' + debris.join(' | '))
     })

test('log', 'revealing a selection writes no WODE debug lines',
     () => {
       let before, debris, e

       e = makeEd(10)
       before = Mess.messages().length
       WCommon.vsetSel({ ed: e.ed }, 2, 5, 1)
       debris = commonDebris(before)
       equal(e.seen.scrollIntoView, true, 'the selection was not revealed')
       equal(debris.length, 0, 'revealing a selection wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
