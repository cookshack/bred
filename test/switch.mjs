import { deepEqual, equal } from 'node:assert/strict'

import * as Em from '../js/Em.mjs'
import * as Hist from '../js/hist.mjs'
import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import { init as switchInit, pick as switchPick, ringOrder } from '../js/switch.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function mbuf
(id, name) {
  return { id, name: name || 'Makefile' }
}

tests = {}

// The switcher lists the buffer ring with the buffer it was opened from last, so
// the first entry (the selected one) is somewhere else and Enter does not land
// back where the prompt started.
test('ringOrder', 'moves the current buffer to the end',
     () => {
       let a, b, c

       a = mbuf(1, 'a')
       b = mbuf(2, 'b')
       c = mbuf(3, 'c')
       deepEqual(ringOrder([ a, b, c ], b), [ a, c, b ])
     })

test('ringOrder', 'moves a first-place current buffer to the end',
     () => {
       let a, b

       a = mbuf(1, 'a')
       b = mbuf(2, 'b')
       deepEqual(ringOrder([ a, b ], a), [ b, a ])
     })

// The bug: the old inline filter compared names, so two buffers called Makefile
// -- one per directory -- both matched, both were removed, and only one came
// back. The buffer that was not the current one became unreachable for the
// whole prompt.
test('ringOrder', 'keeps a same-named twin of the current buffer',
     () => {
       let cur, twin, out

       cur = mbuf(1, 'Makefile')
       twin = mbuf(2, 'Makefile')
       out = ringOrder([ twin, cur ], cur)
       equal(out.length, 2)
       deepEqual(out, [ twin, cur ])
     })

test('ringOrder', 'keeps a twin that follows the current buffer',
     () => {
       let cur, twin, out

       cur = mbuf(1, 'Makefile')
       twin = mbuf(2, 'Makefile')
       out = ringOrder([ cur, twin ], cur)
       equal(out.length, 2)
       deepEqual(out, [ twin, cur ])
     })

test('ringOrder', 'leaves the ring alone when the current buffer is absent',
     () => {
       let a, b, gone

       a = mbuf(1, 'a')
       b = mbuf(2, 'b')
       gone = mbuf(3, 'gone')
       deepEqual(ringOrder([ a, b ], gone), [ a, b ])
     })

test('ringOrder', 'leaves the ring alone without a current buffer',
     () => {
       let a, b

       a = mbuf(1, 'a')
       b = mbuf(2, 'b')
       deepEqual(ringOrder([ a, b ]), [ a, b ])
     })

test('ringOrder', 'returns a copy and does not reorder the caller\'s ring',
     () => {
       let a, b, all, out

       a = mbuf(1, 'a')
       b = mbuf(2, 'b')
       all = [ a, b ]
       out = ringOrder(all, a)
       deepEqual(all, [ a, b ])
       deepEqual(out, [ b, a ])
     })

// The message log is what the user reads when something goes wrong, so an
// ordinary action must add nothing to it. `refresh` runs on every keystroke --
// that is how the prompt filters -- and it used to write `SW getRing`,
// `SW recents`, `SW got recents` and one `SW busy ...` per buffer on each pass.
// The names were greppable debris, not something the app meant to say (ch150
// removed the same shape from the view, pane and nest paths).
test('log', 'opening and typing in the switch prompt writes no SW debug lines',
     async () => {
       let saved

       // `Recent.get` parses the xbel with `DOMParser`, which happy-dom does
       // not copy to the global. One with no bookmarks is enough: the filtered
       // listing is what the prompt draws, not what this asserts.
       saved = globalThis.DOMParser
       globalThis.DOMParser = class {
         parseFromString
         () {
           return { querySelectorAll: () => [] }
         }
       }

       try {
         let before, buf, panes, texts

         panes = setupPanes()
         switchInit()
         await waitFor(() => panes.pB.view?.ready, 2000)
         await wait(50)

         before = Mess.messages().length
         switchPick()
         await waitFor(() => Pane.current()?.buf?.vars('switch'), 2000)
         await wait(300)

         // A keystroke: the buffer change is what calls refresh again.
         buf = Pane.current().buf
         buf.append('s')
         await wait(200)

         texts = Mess.messages()
           .slice(before)
           .map(m => m.text)
           .filter(text => text.startsWith('SW '))
         equal(texts.length, 0,
               'the switch prompt added: ' + texts.join(' | '))
       }
       finally {
         globalThis.DOMParser = saved
       }
     })

// The switcher keeps its buffer for reuse between openings, and it reset the
// history only when that buffer was created. So the walk position survived a
// close: after pressing A-p to the oldest entry, the next opening started at
// the top of the list, A-p said 'Start of history' instead of showing the
// newest entry, and `current` still held the text typed into the last prompt.
// Every other prompt resets its history on each open (js/prompt.mjs).
test('history', 'reopening the prompt starts at the newest entry',
     async () => {
       let saved

       function aP
       () {
         Em.handle({ mouse: 0,
                     buf: Pane.current().buf,
                     e: { key: 'p',
                          code: 'KeyP',
                          ctrlKey: 0,
                          altKey: 1,
                          preventDefault: () => {} } },
                   Pane.current().view)
       }

       // `Recent.get` parses the xbel with `DOMParser`, which happy-dom does
       // not copy to the global. An empty one lists no recents; the history
       // walk is what this asserts.
       saved = globalThis.DOMParser
       globalThis.DOMParser = class {
         parseFromString
         () {
           return { querySelectorAll: () => [] }
         }
       }

       try {
         let hist

         setupPanes()
         Em.replace()
         switchInit()
         hist = Hist.ensure('switch')
         hist.add('older')
         hist.add('newest')

         switchPick()
         await waitFor(() => Pane.current()?.buf?.vars('switch'), 2000)
         await wait(200)
         aP()
         await wait(50)
         equal(Pane.current().buf.text(), 'newest')
         aP()
         await wait(50)
         equal(Pane.current().buf.text(), 'older')

         // C-x b again, which is the same `sw` the closed prompt re-entered.
         switchPick()
         await waitFor(() => Pane.current()?.buf?.vars('switch'), 2000)
         await wait(200)
         equal(Pane.current().buf.text(), '',
               'the reopened prompt must be empty')
         aP()
         await wait(50)
         equal(Pane.current().buf.text(), 'newest',
               'the reopened prompt must start at the newest entry')
       }
       finally {
         globalThis.DOMParser = saved
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
