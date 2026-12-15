import { deepEqual, equal } from 'node:assert/strict'

import * as Bred from '../js/bred.mjs'
import * as Em from '../js/Em.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Ext from '../js/ext.mjs'
import * as Cmd from '../js/cmd.mjs'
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

// The switch prompt over a ring holding `names` ahead of the boot buffer, and
// the list's name cells. The caller stubs DOMParser: `Recent.get` parses the
// xbel with it, the sandbox has none, and the buffer listing is what these
// tests need from the prompt.
async function switchWith
(names) {
  let panes

  panes = setupPanes()
  switchInit()
  await waitFor(() => panes.pB.view?.ready, 2000)
  await wait(50)
  names.forEach(name => Buf.add(name, 'div', globalThis.document.createElement('div'), '/tmp'))
  switchPick()
  await waitFor(() => Pane.current()?.buf?.vars('switch'), 2000)
  await wait(300)
  return [ ...Pane.current().view.ele.querySelectorAll('.switch-list .switch-name') ]
}

// A left click runs the clicked `data-run` ancestor's command (js/Em.mjs's
// `weRun`) and hands the event on with the element under the pointer, which is
// a cell or a node inside one -- never the row.
function clickAt
(el) {
  Cmd.run('select', Pane.current().buf, 0, { e: { target: el } })
}

// The list is one flat grid: `refresh` appends each row's five cells as
// siblings, so there is no row element and only the name cell carries the row's
// `data-id`. A click lands on the deepest node under the pointer, and `select`
// read the id off that node, so every other cell of a row (mode icon, mode,
// path) ran nothing: a row looked clickable while most of it was dead.
// js/Buf.mjs's `rowId` learned this for the Buffers list, which has the same
// shape.
test('click', 'a row\'s path cell selects that row\'s buffer',
     async () => {
       let saved

       saved = globalThis.DOMParser
       globalThis.DOMParser = class {
         parseFromString
         () {
           return { querySelectorAll: () => [] }
         }
       }

       try {
         let cells, path, row

         cells = await switchWith([ 'one', 'two' ])
         row = cells.find(c => c.textContent.trim() == 'one')
         equal(Boolean(row), true, 'the list shows the one buffer')
         path = row.nextElementSibling.nextElementSibling.nextElementSibling
         equal(path.classList.contains('switch-path'), true,
               'the cell after the mode is the path')
         clickAt(path)
         await wait(100)
         equal(Pane.current().buf.name, 'one',
               'the buffer of the row whose path cell was clicked is shown')
       }
       finally {
         globalThis.DOMParser = saved
       }
     })

// The needle -- the text being typed, drawn over the selected row's name -- is
// a child element of `.switch-name`, so a click on it reached `select` as an
// element with no id as well: the selected row, the one Enter takes, ran
// nothing when clicked on the very text the reader is typing.
test('click', 'the needle inside the selected name selects that row\'s buffer',
     async () => {
       let saved

       saved = globalThis.DOMParser
       globalThis.DOMParser = class {
         parseFromString
         () {
           return { querySelectorAll: () => [] }
         }
       }

       try {
         let cells, needle

         cells = await switchWith([ 'one', 'two' ])
         equal(cells.length, 3, 'the two added buffers and the boot buffer are listed')
         needle = Pane.current().view.ele.querySelector('.switch-name.selected .switch-needle')
         equal(Boolean(needle), true, 'the selected row draws the needle')
         clickAt(needle)
         await wait(100)
         equal(Pane.current().buf.name, 'two',
               'the selected row\'s buffer is shown')
       }
       finally {
         globalThis.DOMParser = saved
       }
     })

// A left click as the app delivers one: js/bred.mjs's `handleMouse` hangs on
// the document's click, and `weRun` (js/Em.mjs) reads the elements under the
// pointer and runs the command of the first one carrying `data-run`. The cells
// beside the name are neither under the point nor ancestors of what is there,
// so a row that carries `data-run` on its name cell alone answers only over its
// name: the rest of the row runs no command at all, which `clickAt` above
// cannot see because it calls `select` directly.
async function realClick
(el) {
  let p, saved

  p = Pane.current()
  saved = globalThis.document.elementsFromPoint
  globalThis.document.elementsFromPoint = () => [ el ]
  try {
    Em.handle({ mouse: 1,
                name: 'click',
                e: { button: 0, clientX: 1, clientY: 1, target: el },
                buf: p.buf },
              p.view)
    await wait(100)
  }
  finally {
    globalThis.document.elementsFromPoint = saved
  }
}

// The cells beside the name are the row too. `data-run` on the name alone left
// them dead: a click on the mode icon, the mode or the path reaches `weRun`
// with that cell, finds no command on it or above it, and the prompt stays open.
test('click', 'a click on the mode cell selects that row\'s buffer',
     async () => {
       let saved

       saved = globalThis.DOMParser
       globalThis.DOMParser = class {
         parseFromString
         () {
           return { querySelectorAll: () => [] }
         }
       }

       try {
         let cells, mode, row

         cells = await switchWith([ 'one', 'two' ])
         row = cells.find(c => c.textContent.trim() == 'one')
         equal(Boolean(row), true, 'the list shows the one buffer')
         mode = row.nextElementSibling.nextElementSibling
         equal(mode.classList.contains('switch-mode'), true,
               'the cell after the mode icon is the mode')
         await realClick(mode)
         equal(Pane.current().buf.name, 'one',
               'the buffer of the row whose mode cell was clicked is shown')
       }
       finally {
         globalThis.DOMParser = saved
       }
     })

// A Recent row's cells each carry the row's command, and `open link` reads the
// path off the nearest ancestor that carries `data-path`. Only the name cell
// carried one, so a click on the icon -- or on an empty mode cell, or on the
// path cell's padding -- ran a command with no path and said "Target missing
// path" instead of opening the file. The row was made clickable everywhere and
// still answered only over its name.
test('click', 'a click on a recent row\'s icon opens that file',
     async () => {
       let parser, saved, savedTron

       savedTron = globalThis.tron
       saved = globalThis.DOMParser
       parser = class {
         parseFromString
         () {
           let bookmark, info, meta, byType

           bookmark = { getAttribute: name => name == 'href'
                                                   ? 'file:///tmp/recent-one.txt'
                                                   : '2026-01-01T00:00:00Z' }
           info = { parentNode: bookmark }
           meta = { parentNode: info }
           byType = { getAttribute: () => 'text/plain', parentNode: meta }
           return { querySelectorAll: () => [ byType ] }
         }
       }

       try {
         let panes, row

         panes = setupPanes()
         // `open link` is the command a Recent row's cells carry, and the app
         // registers it with the rest of the core commands. The command asks the
         // extension registry for a rich view of the mime type, so give it the
         // empty registry a test uses instead of loading the real extensions.
         Ext._internals.reset()
         Bred.initCmds()
         switchInit()
         await waitFor(() => panes.pB.view?.ready, 2000)
         await wait(50)

         // The xbel store is read through `file.get`, so the fake is the
         // `cmd`/`receive` pair the bridge uses: the store's path answers the
         // document, and the file the click opens answers a file. DOMParser is
         // not in happy-dom, so the parser supplies the one recent row.
         globalThis.tron = { cmd: (name, args) => {
                                      if (name == 'file.get')
                                        return Promise.resolve(String(args?.[0]).endsWith('.xbel')
                                                                ? 'ch-xbel'
                                                                : 'ch-file')
                                      if (name == 'file.stat')
                                        return Promise.resolve('ch-stat')
                                      if (name == 'shell.run')
                                        return Promise.resolve(args[0])
                                      return Promise.resolve('ch-other')
                                    },
                             receive: (ch, cb) => setTimeout(() => cb(ch == 'ch-xbel'
                                                                      ? { err: 0,
                                                                          data: '<xbel/>' }
                                                                      : (ch == 'ch-file')
                                                                        ? { err: 0,
                                                                            data: 'the file content\n',
                                                                            stat: { mtimeMs: 1 },
                                                                            realpath: '/tmp/recent-one.txt' }
                                                                        : (ch == 'ch-stat')
                                                                          ? { err: 0,
                                                                              data: { mode: 0o100644,
                                                                                      link: 0 } }
                                                                          : { err: 0 }), 0),
                             acmd: async () => ({}),
                             on: () => () => {},
                             send: () => {} }
         globalThis.DOMParser = parser

         switchPick()
         await waitFor(() => Pane.current()?.buf?.vars('switch'), 2000)
         await wait(300)

         row = [ ...Pane.current().view.ele.querySelectorAll('.switch-name') ]
           .find(c => c.textContent.trim() == 'recent-one.txt')
         equal(Boolean(row), true, 'the recents list shows the file')
         await realClick(row.previousElementSibling)
         equal(Pane.current().buf.name, 'recent-one.txt',
               'the file of the row whose icon was clicked is shown')
       }
       finally {
         globalThis.tron = savedTron
         globalThis.DOMParser = saved
       }
     })

// The split-word filter matches a shortcut like `o t` against `one two`, but
// the needle overlay only knew prefix matching: when the typed needle is not a
// literal substring of the candidate name it sliced `name.indexOf(needle) + 1`
// (indexOf -1), so the displayed needle became the candidate's first word
// instead of the words that were typed.
test('needle', 'a split-word needle keeps the text that was typed',
     async () => {
       let saved

       saved = globalThis.DOMParser
       globalThis.DOMParser = class {
         parseFromString
         () {
           return { querySelectorAll: () => [] }
         }
       }

       try {
         let buf

         await switchWith([ 'one two' ])
         buf = Pane.current().buf
         buf.append('o t')
         await wait(200)
         equal(Pane.current().view.ele.querySelector('.switch-needle').textContent,
               'o t',
               'the matching needle is drawn as typed')
       }
       finally {
         globalThis.DOMParser = saved
       }
     })

// A Recent row is built from the entry's `file:` URL, whose path is
// percent-encoded. Without expanding it, the row shows `My%20File.txt` instead
// of the file's name, and opening the row passes the encoded text down.
test('recent', 'a Recent row decodes a percent-encoded file URL',
     async () => {
       let parser, saved

       saved = globalThis.DOMParser
       parser = class {
         parseFromString
         () {
           let bookmark, info, meta, byType

           bookmark = { getAttribute: name => name == 'href'
                                                   ? 'file:///tmp/My%20File.txt'
                                                   : '2026-01-01T00:00:00Z' }
           info = { parentNode: bookmark }
           meta = { parentNode: info }
           byType = { getAttribute: () => 'text/plain', parentNode: meta }
           return { querySelectorAll: () => [ byType ] }
         }
       }

       try {
         let panes, row, names

         panes = setupPanes()
         switchInit()
         await waitFor(() => panes.pB.view?.ready, 2000)
         await wait(50)

         globalThis.DOMParser = parser
         switchPick()
         await waitFor(() => Pane.current()?.buf?.vars('switch'), 2000)
         await wait(300)

         names = [ ...Pane.current().view.ele.querySelectorAll('.switch-name') ]
           .map(c => c.textContent.trim())
         row = [ ...Pane.current().view.ele.querySelectorAll('.switch-name') ]
           .find(c => c.textContent.trim() == 'My File.txt')
         equal(Boolean(row), true, 'the Recent row shows My File.txt, not ' + names.join(' | '))
         equal(row.dataset.path, '/tmp/My File.txt',
               'the row opens the decoded path')
       }
       finally {
         globalThis.DOMParser = saved
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
