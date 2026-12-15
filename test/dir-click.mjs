import { equal } from 'node:assert/strict'

import * as Bred from '../js/bred.mjs'
import * as Dir from '../js/dir.mjs'
import * as Em from '../js/Em.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Scroll from '../js/scroll.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// A Dir row is a flat grid of sibling cells: a tick, the mode, the owner, the
// group, the size, the date and the name column, with no element wrapping the
// row. Only the tick (`mark`), the mode (`chmod`) and the name (`open link`)
// carried a `data-run`, so `weRun` (js/Em.mjs) climbed from a click on the
// owner, group, size or date cell and found no command: the click ran nothing,
// while the same click on the name opened the entry. It is the shape ch388,
// ch393 and ch394 had in the switch, buffers and Code Sessions lists.
//
// The cells also need their own `data-path`, because `open link` reads
// `closest('[data-path]')` and the nearest one above a cell is the `.dir-ww`'s
// own path -- the directory being listed. Without it the fix would reopen the
// listing instead of the entry.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The Dir mode and its options, initialised before any test runs, the way
// test/dir-hover.mjs does it: `Dir.init` declares the `dir.*` options and a
// shared process whose table gains them mid-run sorts them ahead of another
// file's.
Scroll.init()
Dir.init()

let tronCalls

function mockTron
() {
  let entries

  async function cmd
  (name, args) {
    tronCalls.push({ name, args })
    if (name == 'dir.get')
      return 'dir-get-ch'
    if (name == 'file.stat')
      return 'file-stat-ch'
    return { err: 0, ch: 0 }
  }

  function receive
  (ch, cb) {
    if (ch == 'dir-get-ch')
      cb({ err: 0, data: entries })
    else if (ch == 'file-stat-ch')
      // `open link` on a directory ends in Pane.open, which stats the path to
      // learn whether it is one: every entry this listing opens is a directory.
      cb({ err: 0, data: { mode: 0o040755 } })
    else
      cb({ err: 0 })
  }

  tronCalls = []
  entries = [ { name: 'sub',
                stat: { mode: 0o040755, size: 1, mtimeMs: 1 },
                hidden: 0,
                bak: 0 },
              { name: 'note.txt',
                stat: { mode: 0o100644, size: 2, mtimeMs: 2 },
                hidden: 0,
                bak: 0 } ]

  globalThis.tron.cmd = cmd
  globalThis.tron.receive = receive
  globalThis.tron.on = () => () => {}
  globalThis.tron.acmd = async () => ({})
  globalThis.tron.cmd1 = () => {}
}

// Open `path` as a real Dir buffer in the current pane, the way the UI does, so
// the listing under test is the one `fill` built and not a fake. `open link`
// lives in js/bred.mjs and is registered by `Bred.initCmds`, which is
// idempotent: without it a click on the name would warn `run missing` and the
// test would pass for a reason that has nothing to do with the fix.
async function openDir
(path) {
  let p

  setupPanes()
  Bred.initCmds()
  mockTron()
  p = Pane.current()
  Dir.add(p, path)
  await waitFor(() => (p.buf?.mode?.key == 'dir') ? 1 : 0, 3000)
  await wait(50)
  return p
}

function nameCell
(p, name) {
  return p.view.ele.querySelector('.dir-name[data-name="' + name + '"]')
}

// Every cell of the row whose name cell is `el`, left to right: the cells are
// siblings, and the tick is the row's first, so walking back from the row's
// last cell (`.dir-name-w`, the parent of the name) to the `.dir-mark`
// collects the row without counting children of `.dir-w`.
function rowOf
(el) {
  let cells, cell

  cells = []
  cell = el.parentNode
  while (cell) {
    cells.unshift(cell)
    if (cell.classList.contains('dir-mark'))
      break
    cell = cell.previousElementSibling
  }
  return cells
}

function trimSlash
(path) {
  while (path.length > 1 && path.endsWith('/'))
    path = path.slice(0, -1)
  return path
}

// A left click as the app delivers one: `weRun` (js/Em.mjs) reads the elements
// under the point, so `elementsFromPoint` is what names the cell, and the click
// is handed to `Em.handle` the way js/bred.mjs's `handleMouse` does.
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

test('click', 'every cell of a dir row is a click that runs the row\'s command',
     async () => {
       let cells, p, seen, i

       p = await openDir('/tmp/probe')
       cells = rowOf(nameCell(p, 'note.txt'))
       equal(cells.length, 7, 'a dir row draws seven cells')
       seen = []
       for (i = 0; i < cells.length; i++) {
         let cell

         cell = cells[i]
         if (cell.classList.contains('dir-mark')) {
           equal(cell.dataset.run, 'mark', 'the tick still marks')
           continue
         }
         if (cell.classList.contains('dir-mode')) {
           equal(cell.dataset.run, 'chmod', 'the mode still chmods')
           continue
         }
         equal(cell.dataset.run, 'open link',
               'cell .' + cell.className + ' runs no command')
         equal(cell.dataset.path, '/tmp/probe/note.txt',
               'cell .' + cell.className + ' names no path to open')
         seen.push(cell.className)
       }
       equal(seen.length, 5, 'the owner, group, size, date and name cells run the row\'s command')
     })

test('click', 'a click on a row\'s size cell opens that entry',
     async () => {
       let cells, p, size

       p = await openDir('/tmp/probe')
       cells = rowOf(nameCell(p, 'sub'))
       size = cells.find(cell => cell.classList.contains('dir-size'))
       equal(Boolean(size), true, 'the row draws a size cell')
       await realClick(size)
       equal(trimSlash(Pane.current().buf.dir || ''), '/tmp/probe/sub',
             'the entry under the pointer did not open')

       // The same click on the name, which was the row's only link: if this
       // one does not open the entry either, the harness is the failure above.
       p = await openDir('/tmp/probe')
       await realClick(nameCell(p, 'sub'))
       equal(trimSlash(Pane.current().buf.dir || ''), '/tmp/probe/sub',
             'a click on the name does not open the entry either')
     })

// The mode cell is a `data-run="chmod"` shortcut, but `chmod` resolved its
// target from the point overlay, not from the click. With the point on one
// entry, clicking another row's mode cell opened the prompt for the point's
// entry (and answered with the clicked row's mode).
test('click', 'a click on a row\'s mode cell chmods that row, not the point\'s row',
     async () => {
       let p, savedElementFromPoint

       p = await openDir('/tmp/probe')
       Dir.selectFile(p.view, 'sub')
       // The point sits on `sub`'s row; elementFromPoint is what point.over()
       // asks for the element under the overlay, and happy-dom has no layout.
       savedElementFromPoint = globalThis.document.elementFromPoint
       globalThis.document.elementFromPoint = () => nameCell(p, 'sub')
       try {
         let cells, mode, promptVars

         cells = rowOf(nameCell(p, 'note.txt'))
         mode = cells.find(cell => cell.classList.contains('dir-mode'))
         equal(Boolean(mode), true, 'the row draws a mode cell')
         tronCalls.length = 0
         await realClick(mode)
         promptVars = p.buf.vars('prompt')
         await waitFor(() => promptVars.nest?.cb ? 1 : 0, 3000)
         promptVars.nest.cb('755')
         await wait(50)
         equal(tronCalls.some(c => (c.name == 'file.chmod')
                                   && (c.args[0] == '755')
                                   && (c.args[1] == '/tmp/probe/note.txt')), true,
               'chmod targeted the clicked row, got ' + JSON.stringify(tronCalls))
       }
       finally {
         globalThis.document.elementFromPoint = savedElementFromPoint
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name, t.cb))))
