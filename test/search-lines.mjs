import { equal } from 'node:assert/strict'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Ed from '../js/ed.mjs'
import * as SearchLines from '../ext/search-lines/search-lines.mjs'
import { fileBuf, setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A Search Lines result buffer keeps the needle, the regex and the lines it
// found. Pressing g on one is meant to scan the source buffer again -- the
// pane's buffer at the time of the search -- but `rerun` read and validated the
// needle and then threw `FIX`, so the command was a placeholder that could not
// refresh anything.
tests = {}

test('rerun', 'rescans the source buffer instead of throwing',
     async () => {
       let panes, result, source, vars

       panes = setupPanes()
       await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)

       source = fileBuf('src.txt')
       await setBuf(panes.pA, source)
       await waitFor(() => source.anyView())

       // the source buffer holds one line, "the file content", through the
       // fake file.get in setupPanes
       result = Buf.add('SL: content', 'Search Lines', Ed.divW(0, 0, { hideMl: 1 }), '/tmp')
       result.addMode('view')
       // what a search stores: the needle, the regex, and the buffer it scanned
       result.vars('Search Lines').needle = 'content'
       result.vars('Search Lines').regex = 0
       result.vars('Search Lines').src = source
       await setBuf(panes.pB, result)
       await waitFor(() => panes.pB.view?.ready)
       panes.pB.focus()

       Cmd.run('rerun', result)

       vars = result.vars('Search Lines')
       equal(vars.lines?.length, 1, 'rerun must find the line the needle matches')
       equal(vars.lines[ 0 ].text, 'the file content')
       equal(vars.lines[ 0 ].buf, source, 'the result line must name the buffer it came from')
     })

test('rerun', 'names a missing source buffer instead of scanning nothing',
     async () => {
       let panes, result, err

       panes = setupPanes()
       await waitFor(() => panes.pA.view?.ready && panes.pB.view?.ready)

       result = Buf.add('SL: content', 'Search Lines', Ed.divW(0, 0, { hideMl: 1 }), '/tmp')
       result.addMode('view')
       result.vars('Search Lines').needle = 'content'
       result.vars('Search Lines').regex = 0
       await setBuf(panes.pB, result)
       await waitFor(() => panes.pB.view?.ready)
       panes.pB.focus()

       try {
         Cmd.run('rerun', result)
       }
       catch (e) {
         err = e
       }
       equal(err?.message, 'Missing source buffer')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => {
                                                             globalThis.beforeEach(() => SearchLines.init())
                                                             globalThis.afterEach(() => SearchLines.free())
                                                             group[ 1 ].forEach(t => globalThis.it(t.name, t.cb))
                                                           }))
