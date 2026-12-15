import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Pane from '../js/Pane.mjs'
import { init as switchInit, pick as switchPick } from '../js/switch.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// `refresh` runs on every keystroke and reads Recent asynchronously. It cleared
// `.switch-under` before issuing the read and then appended a fresh list in the
// callback without clearing again, so two keystrokes before the xbel reply gave
// two callbacks that both appended: the prompt drew every row once per pending
// read. A newer read answered first and an older one after it also repainted
// the stale, unfiltered listing on top of the current one.
test('refresh', 'an older Recent reply does not duplicate or repaint the listing',
     async () => {
       let savedTron, saved

       saved = globalThis.DOMParser
       savedTron = globalThis.tron
       globalThis.DOMParser = class {
         parseFromString
         () {
           return { querySelectorAll: () => [] }
         }
       }

       try {
         let baseTron, panes, pending

         panes = setupPanes()
         baseTron = globalThis.tron
         pending = []
         // Hold every xbel reply so the test decides when and in what order the
         // Recent callbacks run.
         globalThis.tron = { ...baseTron,
                             cmd: async (name, args) => name == 'file.get'
                                                       ? 'ch-xbel'
                                                       : baseTron.cmd(name, args),
                             receive: (ch, cb) => {
                                        if (ch == 'ch-xbel')
                                          pending.push(cb)
                                        else
                                          baseTron.receive(ch, cb)
                                      } }
         switchInit()
         await waitFor(() => panes.pB.view?.ready, 2000)
         await wait(50)

         Buf.add('one', 'div', globalThis.document.createElement('div'), '/tmp')
         Buf.add('two', 'div', globalThis.document.createElement('div'), '/tmp')
         switchPick()
         await waitFor(() => Pane.current()?.buf?.vars('switch'), 2000)
         await wait(150)

         Pane.current().buf.append('o')
         Pane.current().buf.append('n')
         await wait(100)
         equal(pending.length, 3, 'one Recent read per keystroke and the initial open')

         // Answer newest first, then the older reads, so a callback that only
         // clears the list would end on the stale unfiltered one.
         pending.slice().reverse().forEach(cb => cb({ err: 0, data: '<xbel/>' }))
         await wait(50)

         {
           let under, names

           under = Pane.current().view.ele.querySelector('.switch-under')
           names = [ ...under.querySelectorAll('.switch-name') ]
           equal(under.querySelectorAll('.switch-list').length, 1,
                 'the listing is drawn once, not once per pending read')
           equal(names.length, 1,
                 'only the newest needle ("on") is listed: ' + names.map(n => n.textContent.trim()).join(', '))
           equal(names[0].childNodes[0].textContent, 'one')
         }
       }
       finally {
         globalThis.tron = savedTron
         globalThis.DOMParser = saved
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
