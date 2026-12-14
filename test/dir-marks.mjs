import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Css from '../js/css.mjs'
import * as Dir from '../js/dir.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Scroll from '../js/scroll.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The Dir mode and its options, initialised before any test runs, the way
// test/dir-up.mjs does it: `Dir.init` declares the `dir.*` options and a shared
// process whose table gains them mid-run sorts them ahead of another file's.
Scroll.init()
Dir.init()

// A dir.get answer with more files than a pane draws, so scrolling a row out of
// view and back is what a real listing does.
function mockTron
(names) {
  let data

  async function cmd
  (name) {
    if (name == 'dir.get')
      return 'dir-get-ch'
    if (name == 'file.stat')
      return { data: { mode: 0o100644 } }
    return { err: 0, ch: 0 }
  }

  function receive
  (ch, cb) {
    if (ch == 'dir-get-ch')
      cb({ err: 0, data })
    else
      cb({ err: 0 })
  }

  data = names.map((name, i) => ({ name,
                                   stat: { mode: 0o100644,
                                           size: i,
                                           mtimeMs: i },
                                   hidden: 0,
                                   bak: 0 }))

  globalThis.tron.cmd = cmd
  globalThis.tron.receive = receive
  globalThis.tron.on = () => () => {}
  globalThis.tron.acmd = async () => ({})
  globalThis.tron.cmd1 = () => {}
}

// Open `path` as a real Dir buffer in the current pane, the way the UI does.
async function openDir
(path) {
  let p

  setupPanes()
  mockTron([ 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9' ])
  p = Pane.current()
  Dir.add(p, path)
  await waitFor(() => (p.buf?.mode?.key == 'dir') ? 1 : 0, 3000)
  await waitFor(() => p.buf.vars('dir').lines?.length ? 1 : 0, 3000)
  await wait(50)
  return p
}

// The row's mark cell, which is the tick the listing draws.
function rowMark
(view, name) {
  return [ ...view.ele.querySelectorAll('.dir-mark') ].find(el => el.dataset.nameonmark == name)
}

function tick
(view, name) {
  let cell

  cell = rowMark(view, name)
  return cell ? (Css.has(cell, 'on') ? 1 : 0) : -1
}

function marked
(p, name) {
  return p.buf.vars('dir').marked.has(name) ? 1 : 0
}

// A drawn row is cloned from the cells stored in vars('dir').lines, so a scroll
// that rebuilds the listing drops a mark applied to the drawn row even though
// the marked set still holds the file. `redraw` is what a scroll runs.
test('marks', 'a marked row keeps its tick when the listing renders it again',
     async () => {
       let cell, p

       p = await openDir('/tmp/dir-marks/')
       cell = rowMark(p.view, 'f9')
       equal(cell ? 1 : 0, 1, 'the listing drew f9 to mark')
       Cmd.get('mark', p.buf).cb(0, { e: { target: cell } })
       equal(marked(p, 'f9'), 1, 'marking f9 puts it in the set')
       equal(tick(p.view, 'f9'), 1, 'marking f9 ticks its row')
       Dir.redraw(p.view)
       equal(tick(p.view, 'f9'), 1, 'the tick survives a re-render of the row')
       equal(marked(p, 'f9'), 1, 'the set still has the file')
     })

// The other direction: toggle marks writes the stored cells, clear marks only
// clears the drawn row, so the next render ticks a row that is not marked.
test('marks', 'a cleared mark does not come back when a row renders again',
     async () => {
       let p

       p = await openDir('/tmp/dir-marks/')
       Cmd.get('toggle marks', p.buf).cb()
       equal(p.buf.vars('dir').marked.length, 9, 'toggle marks marks every row')
       Cmd.get('clear marks', p.buf).cb()
       equal(p.buf.vars('dir').marked.length, 0, 'clear marks empties the set')
       equal(tick(p.view, 'f9'), 0, 'clear marks unticks the drawn row')
       Dir.redraw(p.view)
       equal(tick(p.view, 'f9'), 0, 'the cleared row is not ticked by a re-render')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
