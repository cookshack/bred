import { equal } from 'node:assert/strict'
import * as Bred from '../js/bred.mjs'
import * as Cmd from '../js/cmd.mjs'
import { setupPanes, wait, setBuf, fileBuf } from './pane-helpers.mjs'

// A click runs the command of the element it lands on. `js/Em.mjs`'s `weRun`
// asked `document.elementsFromPoint(clientX, clientY)` for that element and took
// the first answer carrying `data-run`. The list holds *every* element whose box
// contains the point, in paint order, including the ones drawn underneath the
// element that was clicked, so the command of a covered element ran too: the
// app's case is the menu, whose dropdown (`.bred-context.bred-open`) has a
// 0.3rem padding-top and a 1px border with no `data-run` and sits over a pane's
// listing, so a click on that strip ran whatever row of the listing was there.
//
// The rule the rest of the app already keeps is the click target's own
// ancestry: `js/bred.mjs`'s hover takes `e.target.closest('[data-run],
// [data-hover]')`, and the middle-button branch below `weRun` takes
// `e.target.closest('[data-runaux]')`. These pin that `weRun` does the same --
// a covered element's command never runs, and a click on the row or on a child
// of it still does.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Dispatch a left click on `at`, whose point also hits every element in
// `under`. happy-dom answers neither elementFromPoint nor elementsFromPoint, and
// the real handlers ask both, so both are answered here: `elementsFromPoint` is
// given the paint order Chromium gives, the clicked element first and the
// covered ones after it.
async function click
(at, under) {
  let restore

  restore = [ globalThis.document.elementFromPoint,
              globalThis.document.elementsFromPoint ]
  globalThis.document.elementFromPoint = () => at
  globalThis.document.elementsFromPoint = () => [ at, ...under ]
  try {
    Bred.handleMouse('click',
                     { button: 0, clientX: 0, clientY: 0, target: at })
  }
  finally {
    globalThis.document.elementFromPoint = restore[0]
    globalThis.document.elementsFromPoint = restore[1]
  }
  await wait(20)
}

// The whole gesture a window sees: a press at `from` and the click the browser
// fires at `to` when it lets go. The handler above starts at `handleMouse` and
// so never sees the press, which is the point of this one.
async function dragClick
(at, under, from, to) {
  let restore

  restore = [ globalThis.document.elementFromPoint,
              globalThis.document.elementsFromPoint ]
  globalThis.document.elementFromPoint = () => at
  globalThis.document.elementsFromPoint = () => [ at, ...under ]
  try {
    Bred.mouseDown({ clientX: from.x, clientY: from.y })
    Bred.handleClick({ button: 0, type: 'click', target: at, clientX: to.x, clientY: to.y })
  }
  finally {
    globalThis.document.elementFromPoint = restore[0]
    globalThis.document.elementsFromPoint = restore[1]
  }
  await wait(20)
}

// The panes with a ready view in the current one, so the click is handled now
// rather than buffered until the view finishes initializing.
async function setup
() {
  let panes

  panes = setupPanes()
  await setBuf(panes.pA, fileBuf('click.txt'))
  return panes
}

// The row a listing draws: one element carrying the command.
function addRow
(pane) {
  let row

  row = globalThis.document.createElement('div')
  row.dataset.run = 'em-click-row'
  pane.view.ele.append(row)
  return row
}

test('em click', 'a click on an element drawn over a data-run row does not run the row',
     async () => {
       let cover, panes, ran, row

       ran = 0
       panes = await setup()
       row = addRow(panes.pA)
       Cmd.add('em-click-row', () => ran++)
       // the menu dropdown's own shape: a box with no data-run over the listing
       cover = globalThis.document.createElement('div')
       cover.className = 'bred-context bred-open'
       panes.pA.view.ele.append(cover)
       await click(cover, [ panes.pA.view.ele, row ])

       equal(ran, 0, 'the covered row\'s command did not run')
     })

test('em click', 'a click on the row itself still runs its command',
     async () => {
       let panes, ran, row

       ran = 0
       panes = await setup()
       row = addRow(panes.pA)
       Cmd.add('em-click-row', () => ran++)
       await click(row, [ panes.pA.view.ele ])

       equal(ran, 1, 'the row\'s command ran')
     })

test('em click', 'a click on a child of the row runs the row\'s command',
     async () => {
       let panes, ran, row, span

       ran = 0
       panes = await setup()
       row = addRow(panes.pA)
       span = globalThis.document.createElement('span')
       row.append(span)
       Cmd.add('em-click-row', () => ran++)
       await click(span, [ row, panes.pA.view.ele ])

       equal(ran, 1, 'the row\'s command ran from a click on its child')
     })

// A press and release that share an ancestor is a click however far the mouse
// travelled between them. Selecting text in the top bar therefore ran the bar's
// own command (its `data-run` is `messages`) on mouseup, so reading the error
// there opened the message log and lost what was highlighted. A gesture that
// moved is a drag: it selected, it did not pick anything.
test('em click', 'a mouseup far from the press runs no command',
     async () => {
       let panes, ran, row

       ran = 0
       panes = await setup()
       row = addRow(panes.pA)
       Cmd.add('em-click-row', () => ran++)
       await dragClick(row, [ panes.pA.view.ele ], { x: 10, y: 10 }, { x: 220, y: 12 })

       equal(ran, 0, 'the drag\'s mouseup ran the row\'s command')
     })

test('em click', 'a press and release in the same place still runs the command',
     async () => {
       let panes, ran, row

       ran = 0
       panes = await setup()
       row = addRow(panes.pA)
       Cmd.add('em-click-row', () => ran++)
       await dragClick(row, [ panes.pA.view.ele ], { x: 10, y: 10 }, { x: 11, y: 11 })

       equal(ran, 1, 'a one pixel wobble was taken for a drag')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => {
                                                             group[1].forEach(t => globalThis.it(t.name,
                                                                                                 t.cb))
                                                           }))
