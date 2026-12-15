import { equal } from 'node:assert/strict'
import * as CMState from '@codemirror/state'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Ed from '../js/ed.mjs'
import * as MainPeer from '../js/main-peer.mjs'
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

test('select', 'select in other pane opens the source in the other pane',
     async () => {
       let panes, other, result, source, switched

       panes = setupPanes()
       await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)

       other = fileBuf('other.txt')
       source = fileBuf('src.txt')
       await setBuf(panes.pA, other)
       await waitFor(() => other.anyView())

       result = Buf.add('Search Buffers: needle', 'Search Buffers', Ed.divW(0, 0, { hideMl: 1 }), '/tmp')
       result.addMode('view')
       result.vars('Search Buffers').lines = [ { text: 'needle here',
                                                 from: 0,
                                                 row: 2,
                                                 buffer: source } ]
       await setBuf(panes.pB, result)
       await waitFor(() => panes.pB.view?.ready)
       panes.pB.focus()

       Cmd.run('select in other pane', result)
       switched = await shown(panes.pA, source, 300)

       equal(switched, true,
             'the other pane must show the buffer the result line came from')
     })

// `rerun` is bound to `g` in the results mode, so pressing it must re-read the
// buffers rather than throw. Today its last statement is Mess.toss('FIX'): the
// key is a placeholder that reaches the user as an error.
//
// `searchBufs` reads lines through Buf.makePsn, which asks the peer in main (a
// UI test runs no main process). Answer those two calls from MainPeer's own
// model -- the same model the window pushes to -- and seed the source text
// there, so the rerun sees a real line and the test asserts the result rather
// than "the buffer was cleared".
test('rerun', 're-reads the buffers and replaces the stored results',
     async () => {
       let acmd, panes, source

       // Buf.makePsn asks main for a line by bep; answer from the same model
       // the window pushes to, since this process runs no main.
       function peer
       (name, args) {
         if (name == 'peer.psn.line')
           return MainPeer.onPsnLine({}, args)
         if (name == 'peer.psn.lineNext')
           return MainPeer.onPsnLineNext({}, args)
         return acmd(name, args)
       }

       panes = setupPanes()
       await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)

       source = fileBuf('src.txt')
       await setBuf(panes.pA, source)
       await waitFor(() => source.views[0]?.ed)
       source.views[0].insert('needle here\n')

       MainPeer.get(source.id).text = CMState.Text.of([ 'needle here' ])
       acmd = globalThis.tron.acmd
       globalThis.tron.acmd = peer

       try {
         let lines, result

         result = Buf.add('Search Buffers: needle', 'Search Buffers', Ed.divW(0, 0, { hideMl: 1 }), '/tmp')
         result.addMode('view')
         // what the original search stores; rerun must not keep it as it was
         result.vars('Search Buffers').needle = 'needle'
         result.vars('Search Buffers').regex = 0
         result.vars('Search Buffers').lines = []
         await setBuf(panes.pB, result)
         await waitFor(() => panes.pB.view?.ready)
         panes.pB.focus()

         Cmd.run('rerun', result)
         await waitFor(() => (result.vars('Search Buffers').lines || []).length == 1, 2000)
         lines = result.vars('Search Buffers').lines

         equal(lines[0].text, 'needle here', 'the rerun must store the line the buffer has now')
         equal(lines[0].buffer == source, true, 'the result must name the buffer it came from')
       }
       finally {
         globalThis.tron.acmd = acmd
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => {
                                                             globalThis.beforeEach(() => SearchBuffers.init())
                                                             globalThis.afterEach(() => SearchBuffers.free())
                                                             group[1].forEach(t => globalThis.it(t.name, t.cb))
                                                           }))
