import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Query from '../ext/query/query.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// The Go prompt's suggest() asks profile.hist.suggest on every buffer change
// and paints the urls under the line. Replies cross IPC asynchronously, so a
// request started for an earlier keystroke can land after the newer one. With
// no sequence guard its callback clears .bred-prompt-under and redraws the old
// suggestions over the newer list, the stale-reply race js/man.mjs guards with
// sugSeq, js/dir.mjs with fillSeq and js/switch.mjs with refreshSeq.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// Query.init builds its mini-panel icons, which need a document, so it has to
// run after setupPanes has installed the test DOM.
function ensureInit
() {
  if (Cmd.get('agent') == undefined)
    Query.init()
}

function hrefs
(p) {
  return [ ...p.view.ele.querySelectorAll('.bred-prompt-sug') ]
    .map(el => el.dataset.path)
}

test('suggest', 'an older hist.suggest reply does not repaint the suggestions',
     async () => {
       let baseTron, pending, promptBuf

       setupPanes()
       ensureInit()
       baseTron = globalThis.tron
       pending = []
       // Hold every suggest promise so the test decides when and in what order
       // the replies run.
       globalThis.tron = { ...baseTron,
                           acmd: (name, args) => {
                                  if (name == 'profile.hist.suggest')
                                    return new Promise(r => {
                                                      pending.push({ args, resolve: r })
                                                    })
                                  return baseTron.acmd(name, args)
                                } }
       promptBuf = 0
       try {
         let p, view, under

         Cmd.run('go')
         await waitFor(() => Pane.current()?.buf?.vars('prompt')?.nest?.promptBuf, 3000)
         p = Pane.current()
         promptBuf = p.buf.vars('prompt').nest.promptBuf
         view = (p.view.nestedViews || []).find(nv => nv.buf == promptBuf)
         await waitFor(() => view?.ready, 3000)
         await waitFor(() => pending.length >= 1, 3000)

         view.ed.dispatch({ changes: { from: 0, insert: 'a' } })
         await waitFor(() => pending.length >= 2, 3000)

         // Answer the newest keystroke first, then the older request after it.
         pending[ pending.length - 1 ].resolve({ urls: [ { item: { href: 'http://new' } } ] })
         await waitFor(() => hrefs(p).includes('http://new'), 3000)

         pending[ pending.length - 2 ].resolve({ urls: [ { item: { href: 'http://old' } } ] })
         await wait(50)

         under = p.view.ele.querySelector('.bred-prompt-under')
         equal(under ? 1 : 0, 1, 'the suggestion list went missing')
         equal(hrefs(p).join(','), 'http://new',
               'the stale suggest reply repainted over the newer list')
       }
       finally {
         globalThis.tron = baseTron
         if (promptBuf)
           Cmd.run('cancel', promptBuf)
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
