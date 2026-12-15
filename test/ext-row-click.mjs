import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Ext from '../js/ext.mjs'
import * as Pane from '../js/Pane.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// Every cell of an Extensions row is the click that runs its Add/Remove
// command.
//
// The Extensions page is one flat two-column grid (`css/exts.css`'s
// `.bred-exts-all`): `js/ext.mjs`'s viewInit returns an extension's name cell
// and its Add/Remove button as *siblings*, with no element wrapping the row.
// Only the button carried `data-run` and `data-name`, so `js/Em.mjs`'s `weRun`
// -- `closest('[data-run]')` from the cell clicked -- found no command under
// the name cell and a click on the name did nothing. The same flat-grid rule
// already makes every cell the target in switch, Buffers, Dir, Options and the
// tab bar.

let tests, inited

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// A left click at the cell: `weRun` climbs from `e.target` for the command and
// hands the command the raw event, so the cell clicked is what the command
// reads its `data-name` off. `elementsFromPoint` answers the cell because the
// point handlers and the hover view ask it, and happy-dom answers neither.
function click
(cell, p) {
  let saved

  saved = globalThis.document.elementsFromPoint
  globalThis.document.elementsFromPoint = () => [ cell ]
  try {
    Em.handle({ mouse: 1,
                name: 'click',
                e: { button: 0, clientX: 1, clientY: 1, target: cell },
                buf: p.buf },
              p.view)
  }
  finally {
    globalThis.document.elementsFromPoint = saved
  }
}

async function openExts
(exts) {
  let calls

  function fakeCmd
  (name, args) {
    if (name == 'ext.all')
      return Promise.resolve('ext-all-ch')
    if (name == 'ext.add') {
      calls.add.push(args)
      return new Promise(() => {})
    }
    if (name == 'ext.remove') {
      calls.remove.push(args)
      return new Promise(() => {})
    }
    return Promise.resolve({ err: 0, ch: 0 })
  }

  function fakeReceive
  (ch, cb) {
    if (ch == 'ext-all-ch')
      cb({ err: 0, exts })
    else
      cb({ err: 0 })
  }

  setupPanes()
  if (inited == undefined) {
    inited = 1
    Ext.init()
  }
  calls = { add: [], remove: [] }
  globalThis.tron.cmd = fakeCmd
  globalThis.tron.receive = fakeReceive
  Cmd.run('extensions')
  await waitFor(() => Pane.current()?.view?.ele?.querySelector('.bred-exts-name'), 2000)
  return { calls, p: Pane.current() }
}

function rowCells
(p, name) {
  let all, kids, i

  all = p.view.ele.querySelector('.bred-exts-all')
  kids = [ ...all.children ]
  i = kids.findIndex(el => el.classList.contains('bred-exts-name') && (el.innerText == name))
  equal(i >= 0, true, 'the row for ' + name + ' was drawn')
  return kids.slice(i, i + 2)
}

test('ext row', 'a click on a row name cell runs the same command as its button',
     async () => {
       let calls, p, cells, addCells, rmCells, res

       res = await openExts([ { name: 'probe-add', mandatory: 0, added: 0 },
                              { name: 'probe-rm', mandatory: 0, added: 1 },
                              { name: 'probe-btn', mandatory: 0, added: 0 } ])
       calls = res.calls
       p = res.p
       addCells = rowCells(p, 'probe-add')
       rmCells = rowCells(p, 'probe-rm')

       click(addCells[ 0 ], p)
       equal(calls.add.length, 1, 'the Add row name cell ran add extension')
       equal(calls.add[ 0 ][ 0 ], 'probe-add', 'add extension got the clicked row\'s name')
       equal(addCells[ 1 ].hasAttribute('inert'), true, 'the Add button the row answers with is disabled')

       click(rmCells[ 0 ], p)
       equal(calls.remove.length, 1, 'the Remove row name cell ran remove extension')
       equal(calls.remove[ 0 ][ 0 ], 'probe-rm', 'remove extension got the clicked row\'s name')
       equal(rmCells[ 1 ].hasAttribute('inert'), true, 'the Remove button the row answers with is disabled')

       cells = rowCells(p, 'probe-btn')
       click(cells[ 1 ], p)
       equal(calls.add.length, 2, 'the button cell still runs add extension')
       equal(calls.add[ 1 ][ 0 ], 'probe-btn', 'add extension got the button row\'s name')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
