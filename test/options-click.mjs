import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Opt from '../js/opt.mjs'
import * as OptUi from '../js/opt-ui.mjs'
import * as Pane from '../js/Pane.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// Every cell of an Options row is the click that toggles it.
//
// The Options page is one flat three-column grid (`css/options.css`'s
// `.options-all`): `js/opt-ui.mjs`'s `viewInit` returns a row's name, value and
// type as *siblings*, with no element wrapping the row. Only the value cell
// carried `data-run` `toggle option` (and the `data-name` the command reads), so
// `js/Em.mjs`'s `weRun` -- `closest('[data-run]')` from the cell clicked -- found
// no command under the name or the type and the row answered over one column of
// three. The same three classes are drawn for the Help: Buffer by `js/about.mjs`,
// so the rule is the markup's, not the page's.

let tests, inited

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// `OptUi.init` registers the mode and the command and gives the shared state the
// `options` slot its `Opt.onSet` handler keeps an open page current through, so
// it runs after the panes are up rather than at import time, the way the app's
// own init does. The declared rows are one bool (a toggle) and one string (a
// row with nothing to run).
function boot
() {
  setupPanes()
  if (inited)
    return
  inited = 1
  OptUi.init()
  Opt.declare('optionsclick.on', 'bool', 0)
  Opt.declare('optionsclick.text', 'string', 'x')
}

async function openOptions
() {
  let p

  boot()
  Cmd.run('options')
  await waitFor(() => Pane.current()?.buf?.name == 'Options', 2000)
  p = Pane.current()
  await waitFor(() => p.view.ele?.querySelector('.options-all'), 2000)
  return p
}

// A row's three cells in `viewInit`'s order: name, value, type.
function cellsOf
(p, name) {
  let kids, i

  kids = [ ...p.view.ele.querySelector('.options-all').children ]
  i = kids.findIndex(el => (el.className == 'options-name') && (el.innerText == name))
  equal(i >= 0, true, 'the row for ' + name + ' was drawn')
  return kids.slice(i, i + 3)
}

// A left click at the cell: `weRun` climbs from `e.target` for the command and
// hands the command the raw event, so the cell clicked is what the command reads
// its `data-name` off. `elementsFromPoint` answers the cell because the point
// handlers and the hover view ask it, and happy-dom answers neither.
function click
(cell, p) {
  let saved

  saved = globalThis.document.elementsFromPoint
  globalThis.document.elementsFromPoint = () => [ cell ]
  try {
    Em.handle({ mouse: 1,
                name: 'click',
                e: { button: 0, clientX: 1, clientY: 1, target: cell },
                buf: p.buf },
              p.view)
  }
  finally {
    globalThis.document.elementsFromPoint = saved
  }
}

tests = {}

test('options', 'a click on a bool row\'s name cell toggles that option',
     async () => {
       let cells, p

       p = await openOptions()
       cells = cellsOf(p, 'optionsclick.on')
       Opt.set('optionsclick.on', 0)
       click(cells[ 0 ], p)
       equal(Opt.get('optionsclick.on'), true, 'the option the name belongs to was toggled')
       equal(cells[ 1 ].innerText, 'true', 'the value cell the option watcher writes was updated')
     })

test('options', 'a click on a bool row\'s type cell toggles that option',
     async () => {
       let cells, p

       p = await openOptions()
       cells = cellsOf(p, 'optionsclick.on')
       Opt.set('optionsclick.on', 0)
       click(cells[ 2 ], p)
       equal(Opt.get('optionsclick.on'), true, 'the option the type belongs to was toggled')
     })

// The value cell is the one that worked, and it keeps working: this is the
// other half of the rule, not a restatement of the fix.
test('options', 'a click on a bool row\'s value cell still toggles that option',
     async () => {
       let cells, p

       p = await openOptions()
       cells = cellsOf(p, 'optionsclick.on')
       Opt.set('optionsclick.on', 0)
       click(cells[ 1 ], p)
       equal(Opt.get('optionsclick.on'), true, 'the value cell still toggles')
     })

// A string has nothing to run, so its row must stay inert: giving every cell of
// every row the command would make `toggle option` read no `data-name` off a
// row's name cell and `Mess.toss('missing name')` at the user.
test('options', 'a click on a string row\'s name cell runs nothing',
     async () => {
       let cells, p

       p = await openOptions()
       cells = cellsOf(p, 'optionsclick.text')
       click(cells[ 0 ], p)
       equal(Opt.get('optionsclick.text'), 'x', 'the string row was left alone')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
