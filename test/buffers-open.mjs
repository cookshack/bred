import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// Enter in the Buffers list opens the buffer whose row the point is on.
//
// The list is one flat CSS grid: `Buf.row` returns the six cells of a row as
// *siblings*, and `css/buffers.css` places them with `grid-template-columns`
// rather than wrapping each row in an element. `open`'s keyboard path (no
// click, so no `data-id` on the target) walks `previousElementSibling` from the
// cell under the point looking for `.buffers-id`, which is the third cell of a
// row. From the name, mode or id cell that is the row's own id; from the first
// cell -- the icon -- it walks *back* into the previous row and opens that
// buffer instead.
//
// The first cell is only reachable when it has text, which is a shell or code
// buffer's marker (the wave or the robot), and that is the row a reader is most
// likely to want. The rule the test pins: the buffer Enter opens is the one
// whose row the point is in, whichever of the row's six cells it is over.

async function listWith
(marked) {
  let code

  setupPanes()
  Buf.init()

  Buf.add('alpha', 'div', 0, '/tmp/x/')
  code = Buf.add('beta', 'div', 0, '/tmp/x/')
  Buf.add('gamma', 'div', 0, '/tmp/x/')
  if (marked)
    code.vars('Shell').ch = 1

  Cmd.run('buffers')
  await waitFor(() => Pane.current()?.buf?.name == 'Buffers', 2000)
  return Pane.current()
}

// The six cells of a row, in `Buf.row`'s order.
function cellsOf
(p, name) {
  let kids, names, row

  kids = [ ...p.view.ele.querySelector('.buffers-w').children ]
  names = kids.filter(el => el.className == 'buffers-name')
  row = names.findIndex(el => el.innerText == name)
  return kids.slice(row * 6, (row * 6) + 6)
}

async function openedBy
(cell) {
  let p

  p = Pane.current()
  p.view.point.over = () => cell
  Cmd.run('open buffer', p.buf)
  await wait(50)
  return Pane.current().buf.name
}

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('open', 'Enter over a row\'s name cell opens that row',
     async () => {
       let p

       p = await listWith(0)
       equal(await openedBy(cellsOf(p, 'beta')[ 4 ]), 'beta')
     })

test('open', 'Enter over a row\'s id cell opens that row',
     async () => {
       let p

       p = await listWith(0)
       equal(await openedBy(cellsOf(p, 'beta')[ 2 ]), 'beta')
     })

// The defect: the marker cell is the row's first cell, so walking backwards
// for `.buffers-id` crosses into the row above.
test('open', 'Enter over a marked row\'s marker cell opens that row',
     async () => {
       let p

       p = await listWith(1)
       equal(await openedBy(cellsOf(p, 'beta')[ 0 ]), 'beta')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
