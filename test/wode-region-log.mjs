import { equal } from 'node:assert/strict'
import * as Mess from '../js/mess.mjs'
import * as View from '../js/view.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so opening
// the context menu must add nothing to it. `d()` is not silent: it pushes a
// 'debug' message that js/about.mjs draws like any other. js/win.mjs asks a
// view's `region` for its character count on every right click (`hasSel`, which
// decides whether Cut and Copy are enabled), and js/wode.mjs's vregion logged
// the selection's `from`, `to` and `end`, then a 'push <bep>' and the next
// line's bep for every line it walked. Five lines before anything was wrong,
// and two more per selected line. The same shape as the prompt, dir, shell, ed
// and wode logs (ch150-ch175).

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

async function openBuffer
() {
  let f, panes, v

  panes = setupPanes()
  f = fileBuf('a.txt')
  await setBuf(panes.pB, f)
  v = View.current(panes.pB)
  v.ed.dispatch({ changes: { from: 0, to: v.ed.state.doc.length, insert: 'one\ntwo\nthree' },
                  selection: { anchor: 0 } })
  await wait(20)
  return { panes, v }
}

test('log', 'reading a view region with no selection writes no WODE debug lines',
     async () => {
       let before, debris, region, v

       ({ v } = await openBuffer())
       before = Mess.messages().length
       region = v.region
       debris = wodeDebris(before)
       equal(region.chars, 0, 'the empty selection reported characters')
       equal(debris.length, 0, 'region wrote: ' + debris.join(' | '))
     })

test('log', 'reading a view region over a selection writes no WODE debug lines',
     async () => {
       let before, chars, debris, psns, v

       ({ v } = await openBuffer())
       v.ed.dispatch({ selection: { anchor: 0, head: v.ed.state.doc.length } })
       before = Mess.messages().length
       chars = v.region.chars
       psns = v.region.psns
       debris = wodeDebris(before)
       equal(chars, v.ed.state.doc.length, 'the region did not cover the selection')
       equal(psns.length, 3, 'the region did not walk the three selected lines')
       equal(debris.length, 0, 'region wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
