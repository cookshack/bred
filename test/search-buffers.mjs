import { equal } from 'node:assert/strict'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Ed from '../js/ed.mjs'
import * as SearchBuffers from '../ext/search-buffers/search-buffers.mjs'
import { fileBuf, setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Search Buffers keeps, beside each result line, the source buffer the line
// came from and a bep into it. `searchBufs` stores that buffer under `buffer`,
// and both readers in this mode have to agree with the shape it writes: the
// select command passes it to `setBuf`, and the gutter marker names it.
//
// They were copied from search-lines, which stores the same thing under `buf`,
// so `select` passed undefined (a no-op: `setBuf` treats a falsy buffer as "keep
// the current one") and Enter never left the results buffer, while the gutter
// read `line.buf.name` and threw.
tests = {}

// Poll rather than wait on the pane's view: the switch is what is under test,
// so a timeout has to end in an assertion that names it, not `waitFor: timeout`.
async function shown
(pane, buf, ms) {
  let start

  start = Date.now()
  while ((Date.now() - start) < ms) {
    if (pane.buf == buf)
      return true
    await new Promise(r => setTimeout(r, 10))
  }
  return false
}

test('select', 'opens the buffer a result line came from',
     async () => {
       let panes, result, source, switched

       panes = setupPanes()
       await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)

       source = fileBuf('src.txt')
       await setBuf(panes.pA, source)
       await waitFor(() => source.views[0]?.ed)

       result = Buf.add('Search Buffers: needle', 'Search Buffers', Ed.divW(0, 0, { hideMl: 1 }), '/tmp')
       result.addMode('view')
       // the shape searchBufs pushes: { text, from, row, buffer }
       result.vars('Search Buffers').lines = [ { text: 'needle here',
                                                 from: 0,
                                                 row: 2,
                                                 buffer: source } ]
       await setBuf(panes.pB, result)
       await waitFor(() => panes.pB.view?.ready)
       panes.pB.focus()

       Cmd.run('select', result)
       switched = await shown(panes.pB, source, 300)

       equal(switched, true, 'the pane must show the buffer the result line came from')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => {
                                                             globalThis.beforeEach(() => SearchBuffers.init())
                                                             globalThis.afterEach(() => SearchBuffers.free())
                                                             group[1].forEach(t => globalThis.it(t.name, t.cb))
                                                           }))
