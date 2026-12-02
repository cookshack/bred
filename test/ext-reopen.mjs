import { equal } from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import { setupPanes } from './pane-helpers.mjs'

// An extension's "open" command shows its one buffer, or makes it the first
// time. The lookup has to use the buffer's mode *key*, which is lowercase and
// is what the extension registered; `mode.name` is the capitalised display
// name (`Mode.add` runs it through `U.capitalize`), so a test against a
// lowercase literal never matches and every open adds a second buffer.
//
// The modules are imported in `before` because minesweeper's bundled web
// component reads `document` and `CSSStyleSheet` while the module evaluates,
// and this file has to be able to load in a plain node process.

let Ascii, Minesweeper, saved

function installDom
() {
  let keys, window

  window = new Window()
  saved = { values: {}, added: [] }
  Object.getOwnPropertyNames(window).forEach(key => {
                                               try {
                                                 if (globalThis[key] == undefined) {
                                                   globalThis[key] = window[key]
                                                   saved.added.push(key)
                                                 }
                                               }
                                               catch {
                                               }
                                             })
  keys = [ 'window', 'document', 'customElements' ]
  keys.forEach(key => {
                 saved.values[key] = globalThis[key]
                 globalThis[key] = window[key]
               })
}

function stripDom
() {
  saved.added.forEach(key => delete globalThis[key])
  Object.entries(saved.values).forEach(([ key, val ]) => {
                                         if (val == undefined)
                                           delete globalThis[key]
                                         else
                                           globalThis[key] = val
                                       })
}

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Minesweeper resolves its element with document.getElementById, so the area
// has to be in the document. ASCII does not, but appending is harmless.
function open
() {
  let area, panes

  panes = setupPanes()
  area = globalThis.bredWin.areas[0]
  if (area.el.parentNode == null)
    globalThis.document.body.appendChild(area.el)
  Ascii.init()
  Minesweeper.init()
  return panes
}

function buffers
(modeKey) {
  let n

  n = 0
  Buf.forEach(b => {
                if (b.mode?.key == modeKey)
                  n++
              })
  return n
}

test('ext-reopen', 'the ascii command returns to its buffer',
     () => {
       let first, p

       open()
       p = Pane.current()
       Cmd.run('ascii')
       first = p.buf
       equal(first?.mode.key, 'ascii', 'the first ascii opened an ASCII buffer')
       Cmd.run('ascii')
       equal(p.buf == first, true, 'the second ascii must show the same buffer')
       equal(buffers('ascii'), 1, 'one ASCII buffer exists')
     })

test('ext-reopen', 'the minesweeper command returns to its buffer',
     () => {
       let first, p

       open()
       p = Pane.current()
       Cmd.run('minesweeper')
       first = p.buf
       equal(first?.mode.key, 'minesweeper', 'the first minesweeper opened its buffer')
       Cmd.run('minesweeper')
       equal(p.buf == first, true, 'the second minesweeper must show the same buffer')
       equal(buffers('minesweeper'), 1, 'one minesweeper buffer exists')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => {
                                                             globalThis.before(async () => {
                                                                                 installDom()
                                                                                 Ascii = await import('../ext/ascii/ascii.mjs')
                                                                                 Minesweeper = await import('../ext/minesweeper/minesweeper.mjs')
                                                                               })
                                                             globalThis.after(() => stripDom())
                                                             group[1].forEach(t => globalThis.it(t.name,
                                                                                                 t.cb))
                                                           }))
