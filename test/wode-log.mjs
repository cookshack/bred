import { equal } from 'node:assert/strict'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import * as View from '../js/view.mjs'
import { fileBuf, setBuf, setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so moving
// the cursor must add nothing to it. `d()` is not silent: it pushes a 'debug'
// message that js/about.mjs draws like any other, and js/wode.mjs called it on
// every pass through vsetBepSpec, the function every cursor placement goes
// through. `next line` left `goalCol: <col>`, and `buffer start`/`buffer end`
// left `goalCol: undefined`, one line per key. The same shape as the prompt,
// dir, shell, ed and wode-view logs (ch154-ch165).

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
  v.ed.dispatch({ changes: { from: 0, to: v.ed.state.doc.length, insert: 'one\ntwo\nthree\n' },
                  selection: { anchor: 0 } })
  await wait(20)
  return { panes, v }
}

test('log', 'moving to the next line writes no WODE debug lines',
     async () => {
       let before, debris, panes, v

       ({ panes, v } = await openBuffer())
       before = Mess.messages().length
       Cmd.run('next line', panes.pB.buf)
       debris = wodeDebris(before)
       equal(v.ed.state.selection.main.head, 4, 'the cursor did not move to the next line')
       equal(debris.length, 0, 'next line wrote: ' + debris.join(' | '))
     })

test('log', 'moving to the buffer end writes no WODE debug lines',
     async () => {
       let before, debris, panes, v

       ({ panes, v } = await openBuffer())
       before = Mess.messages().length
       Cmd.run('buffer end', panes.pB.buf)
       debris = wodeDebris(before)
       equal(v.ed.state.selection.main.head, v.ed.state.doc.length, 'the cursor did not reach the end')
       equal(debris.length, 0, 'buffer end wrote: ' + debris.join(' | '))
     })

test('log', 'moving to the buffer start writes no WODE debug lines',
     async () => {
       let before, debris, panes, v

       ({ panes, v } = await openBuffer())
       v.ed.dispatch({ selection: { anchor: v.ed.state.doc.length } })
       before = Mess.messages().length
       Cmd.run('buffer start', panes.pB.buf)
       debris = wodeDebris(before)
       equal(v.ed.state.selection.main.head, 0, 'the cursor did not reach the start')
       equal(debris.length, 0, 'buffer start wrote: ' + debris.join(' | '))
     })

test('log', 'closing a text buffer writes no WODE debug lines',
     async () => {
       let before, debris, f, panes

       panes = setupPanes()
       f = fileBuf('a.txt')
       await setBuf(panes.pB, f)
       await wait(20)
       before = Mess.messages().length
       // close buffer reaches this on a clean file; a modified one prompts first,
       // and the log line is the same either way.
       panes.pB.buf.remove()
       debris = wodeDebris(before)
       equal(Buf.find(b => b.id == f.id), undefined, 'the buffer was not removed')
       equal(debris.length, 0, 'close buffer wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
