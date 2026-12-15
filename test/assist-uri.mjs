import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Assist from '../ext/assist/assist.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Tab from '../js/tab.mjs'
import * as View from '../js/view.mjs'
import { fileBuf, setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

// An LSP file URI is percent-encoded, so a path with a space arrives as `%20`.
// The Assist sidebar's Def and Callers labels show the URI's path; passing the
// encoded text through shows `/tmp/My%20File.js` instead of `/tmp/My File.js`.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('uri', 'assist def and caller labels decode a file URI path',
     async () => {
       let area, calls, main, panes, sidebar, tab

       panes = setupPanes()
       View.init()
       Assist.init()

       await setBuf(panes.pA, fileBuf('a.txt'))

       area = Area.getByName(globalThis.bredWin, 'bred-main')
       tab = Tab.add(area, { buf: panes.pA.buf })
       tab.frameRight.expand()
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

       calls[ calls.length - 1 ].cb({ def: { name: 'fn',
                                             uri: 'file:///tmp/My%20File.js',
                                             range: { start: { line: 0 } } },
                                      callers: [ { from: { name: 'caller',
                                                           uri: 'file:///tmp/My%20File.js',
                                                           selectionRange: { start: { line: 3 } } },
                                                   fromRanges: [ { start: { line: 3 },
                                                                   line: { text: 'fn()' } } ] } ] })
       calls[ calls.length - 1 ].cbSig({ sig: { signatures: [ { label: 'fn()' } ] } })
       await waitFor(() => sidebar.view.ele.querySelector('.assist-def').textContent.includes('fn'))

       equal([ ...sidebar.view.ele.querySelectorAll('.assist-uri') ].some(e => e.textContent.includes('My File.js')), true,
             'the def/caller labels kept the percent-encoded path')
       equal([ ...sidebar.view.ele.querySelectorAll('.assist-uri') ].some(e => e.textContent.includes('My%20File.js')), false,
             'the def/caller labels showed the encoded path')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
