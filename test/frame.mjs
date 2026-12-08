import { equal } from 'node:assert/strict'
import * as Css from '../js/css.mjs'
import * as Frame from '../js/frame.mjs'
import * as Tab from '../js/tab.mjs'
import { setupPanes } from './pane-helpers.mjs'

// Dragging a frame's separator moves that frame by the pointer delta and takes
// the same delta from the ACTIVE frames to its right: together they keep the
// layout's width. The dragged frame is not one of them, and a retracted frame
// is skipped rather than ending the drag.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function widthOf
(fr) {
  return Number(fr.el.dataset.width)
}

// Three frames to the right of frame1, each 30% wide. innerWidth and the
// dragged frame's right edge are fixed so a 100px move is exactly 10%.
function rightFrames
() {
  let tab, frames

  tab = setupPanes().frame.tab
  frames = [ Frame.add(tab, { width: 30 }),
             Frame.add(tab, { width: 30 }),
             Frame.add(tab, { width: 30 }) ]
  tab.framesRight = frames
  return { tab, frames }
}

function noop
() {
}

function ev
(spec) {
  spec.preventDefault = noop
  return spec
}

function drag
(fr, fromX, toX) {
  globalThis.innerWidth = 1000
  fr.el.getBoundingClientRect = () => ({ right: fromX })
  fr.sep.onmousedown(ev({ button: 0 }))
  globalThis.onmousemove(ev({ clientX: toX }))
  globalThis.onmouseup(ev({}))
}

tests = {}

test('drag', 'the dragged frame takes the delta and the active frames right of it share it',
     () => {
       let frames

       frames = rightFrames().frames
       drag(frames[0], 300, 400)
       equal(widthOf(frames[0]), 40)
       equal(widthOf(frames[1]), 25)
       equal(widthOf(frames[2]), 25)
     })

test('drag', 'a retracted frame right of the dragged one is skipped, not the end of the drag',
     () => {
       let frames

       frames = rightFrames().frames
       Css.retract(frames[2].el)
       frames[2].el.dataset.width = 0
       drag(frames[0], 300, 400)
       equal(widthOf(frames[0]), 40)
       equal(widthOf(frames[1]), 20)
       equal(widthOf(frames[2]), 0)
     })

test('drag', 'the last frame has nothing to the right, so its width does not change',
     () => {
       let frames

       frames = rightFrames().frames
       drag(frames[2], 300, 400)
       equal(widthOf(frames[2]), 30)
     })

// A tab the way Tab.add builds one: a left frame, frame1 and three right
// frames, each 25% wide. Retracting the whole right column gives its width to
// frame1 and leaves frame1's separator visible, because the left frame is still
// active -- so the right edge of the window is frame1's separator and a reader
// can drag it.
function fullTab
() {
  let s, tab

  s = setupPanes()
  tab = Tab.add(s.frame.tab.area, { buf: s.frame.panes[0].buf })
  return tab
}

test('drag', 'frame1 keeps its width when every frame to the right is retracted',
     () => {
       let tab, before

       tab = fullTab()
       tab.framesRight.forEach(fr => fr.retract())
       equal(widthOf(tab.frame1), 100, 'the retracted right column goes to frame1')
       equal(tab.frame1.sep.style.display, '', 'frame1 must keep a separator while frameLeft is active')
       before = widthOf(tab.frame1)
       drag(tab.frame1, 1000, 1100)
       equal(widthOf(tab.frame1), before, 'nothing to the right can give way, so frame1 must not grow')
     })

// The top bar's right toggle is placed from frame1's right edge, so every path
// that moves that edge must re-sync it. A spy stands in for the window method.
test('drag', 'dragging a frame re-syncs the top bar toggle',
     () => {
       let calls, frames

       frames = rightFrames().frames
       calls = 0
       frames[0].tab.area.win.syncDragSpacer = () => calls++
       drag(frames[0], 300, 400)
       equal(calls, 1, 'a drag moves frame1, so the toggle follows')
     })

test('drag', 'expanding and retracting a right frame re-syncs the toggle',
     () => {
       let calls, tab

       tab = fullTab()
       calls = 0
       tab.area.win.syncDragSpacer = () => calls++
       tab.framesRight[0].retract()
       equal(calls, 1, 'retracting gives the frame width to frame1')
       tab.framesRight[0].expand()
       equal(calls, 2, 'expanding takes it back')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
