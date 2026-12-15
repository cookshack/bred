import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Assist from '../ext/assist/assist.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Tab from '../js/tab.mjs'
import * as View from '../js/view.mjs'
import { fileBuf, setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

// Assist's refresh() asks the target view for callers and a signature on every
// cursor settle. Lsp.callers answers asynchronously, so a request started at an
// earlier position can land after the newer one. With no sequence guard its
// callback paints the old def, callers and signature into the sidebar over the
// newer result -- the stale-reply race js/dir.mjs guards with fillSeq and
// js/switch.mjs with refreshSeq.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('callers', 'an older callers reply does not overwrite a newer sidebar draw',
     async () => {
       let area, calls, main, panes, sidebar, tab

       panes = setupPanes()
       View.init()
       Assist.init()

       await setBuf(panes.pA, fileBuf('a.txt'))

       area = Area.getByName(globalThis.bredWin, 'bred-main')
       tab = Tab.add(area, { buf: panes.pA.buf })
       tab.frameRight.expand()
       // the harness win stub has no frame1; the app's is the main area's
       // current tab, which is what a sidebar's viewInit reads
       Object.defineProperty(globalThis.bredWin, 'frame1',
                             { configurable: 1,
                               get: () => Tab.current(area)?.frame1 })

       main = Pane.current(tab.frame1)
       await waitFor(() => main.view?.ele)
       main.buf.opts.set('core.lang', 'text')

       calls = []
       Object.defineProperty(main.view, 'offset', { configurable: 1, get: () => '' })
       main.view.tokenAt = () => ''
       main.view.getCallers = (cb, cbSig) => {
                                calls.push({ cb, cbSig })
                              }

       sidebar = Pane.current(tab.frameRight)
       sidebar.setBuf(Buf.add('Assist', 'assist', Assist.divW(), '/tmp'))
       await waitFor(() => sidebar.view?.ele)
       await waitFor(() => calls.length >= 1)

       // A second refresh starts a second LSP request.
       Assist.refreshFor()
       await waitFor(() => calls.length >= 2)

       // The newer reply lands first and names the current symbol.
       calls[ calls.length - 1 ].cb({ def: { name: 'newSymbol',
                                             uri: 'file:///tmp/a.txt',
                                             range: { start: { line: 0 } } },
                                      callers: [] })
       calls[ calls.length - 1 ].cbSig({ sig: { signatures: [ { label: 'newSig' } ] } })
       await waitFor(() => sidebar.view.ele.querySelector('.assist-def').textContent.includes('newSymbol'))

       // The older request answers last; it must not paint its stale symbol.
       calls[ calls.length - 2 ].cb({ def: { name: 'oldSymbol',
                                             uri: 'file:///tmp/a.txt',
                                             range: { start: { line: 0 } } },
                                      callers: [] })
       calls[ calls.length - 2 ].cbSig({ sig: { signatures: [ { label: 'oldSig' } ] } })

       equal(sidebar.view.ele.querySelector('.assist-def').textContent.includes('newSymbol'), true,
             'the stale callers reply overwrote the newer def')
       equal(sidebar.view.ele.querySelector('.assist-def').textContent.includes('oldSymbol'), false,
             'the stale callers reply painted the old def')
       equal(sidebar.view.ele.querySelector('.assist-sig').textContent, 'newSig',
             'the stale signature reply overwrote the newer signature')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
