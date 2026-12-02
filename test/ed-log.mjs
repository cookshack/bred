import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Ed from '../js/ed.mjs'
import * as Mess from '../js/mess.mjs'
import * as View from '../js/view.mjs'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so an
// ordinary edit must add nothing to it. `d()` is not silent: it pushes a
// 'debug' message that js/about.mjs draws like any other. These paths used to
// leave a per-command or per-line trail behind: `line start: <bep>` for each
// row of `C-x Tab`, `bep:`/`text:` for each line a flush walks and one
// `remove line` for each line it drops, and `{ r1 }`/`{ r2 }`/`{ t1 }`/`{ t2 }`
// from transposing two words.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The debug messages js/ed.mjs added since `before`, as text.
function edDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/ed.mjs'))
    .map(m => m.text)
}

function setText
(p, text) {
  let v

  v = View.current(p)
  v.ed.dispatch({ changes: { from: 0, to: v.ed.state.doc.length, insert: text },
                  selection: { anchor: 0 } })
}

async function withBuffer
(text, cb) {
  let f, panes

  panes = setupPanes()
  f = fileBuf('a.txt')
  await setBuf(panes.pB, f)
  setText(panes.pB, text)
  await wait(20)
  await cb(panes, f)
  return panes
}

test('log', 'indenting rigidly writes no ED debug lines',
     async () => {
       await withBuffer('one\ntwo\n',
                        async (panes, f) => {
                          let before, debris

                          before = Mess.messages().length
                          Cmd.run('indent rigidly', panes.pB.buf, 2)
                          debris = edDebris(before)
                          equal(f.text(), '  one\ntwo\n', 'the region was not indented')
                          equal(debris.length, 0, 'indent rigidly wrote: ' + debris.join(' | '))
                        })
     })

test('log', 'transposing words writes no ED debug lines',
     async () => {
       await withBuffer('alpha beta gamma\n',
                        async (panes, f) => {
                          let before, debris, ed

                          ed = View.current(panes.pB).ed
                          // between the first two words: one on each side of point
                          ed.dispatch({ selection: { anchor: 6 } })
                          before = Mess.messages().length
                          Cmd.run('transpose words', panes.pB.buf)
                          debris = edDebris(before)
                          equal(f.text(), 'beta alpha gamma\n', 'the words were not transposed')
                          equal(debris.length, 0, 'transpose words wrote: ' + debris.join(' | '))
                        })
     })

test('log', 'flushing lines writes no ED debug lines',
     async () => {
       await withBuffer('keep one\ndrop two\nkeep three\n',
                        async (panes, f) => {
                          let before, debris, prompt, pv

                          before = Mess.messages().length
                          Cmd.run('flush lines', panes.pB.buf)
                          // The prompt nests in the pane, so its run callback is
                          // `vars('prompt').nest.cb`, not the float shape's
                          // `vars('prompt').run` on the prompt buffer itself.
                          await waitFor(() => panes.pB.buf.vars('prompt')?.nest?.promptBuf, 2000)
                          prompt = panes.pB.buf.vars('prompt').nest.promptBuf
                          await waitFor(() => panes.pB.view.nestedViews?.find(nv => (nv.buf == prompt) && nv.ed), 2000)
                          pv = panes.pB.view.nestedViews.find(nv => (nv.buf == prompt) && nv.ed)
                          pv.ed.dispatch({ changes: { from: 0, insert: 'drop' },
                                           selection: { anchor: 4 } })
                          Cmd.run('submit', prompt)
                          await wait(20)
                          debris = edDebris(before)
                          equal(f.text(), 'keep one\nkeep three\n', 'the flush did not run')
                          equal(debris.length, 0, 'flush lines wrote: ' + debris.join(' | '))
                        })
     })

test('log', 'opening a file writes no ED debug lines',
     async () => {
       let before, debris, panes

       panes = setupPanes()
       before = Mess.messages().length
       // Pane.openFile calls Ed.make with no lineNum when the opener gave none,
       // so Ed.make's profile-lookup branch is the ordinary open path: it logged
       // 'get pos' before the lookup and 'make buf' when the answer landed.
       Ed.make(panes.pB, { name: 'opened.txt', dir: '/tmp', file: 'opened.txt' })
       await waitFor(() => panes.pB.buf?.name == 'opened.txt'
                         && panes.pB.buf?.views?.length > 0, 2000)
       debris = edDebris(before)
       equal(panes.pB.buf?.name, 'opened.txt', 'the file was not opened')
       equal(debris.length, 0, 'opening a file wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
