import { equal } from 'node:assert/strict'
import * as Css from '../js/css.mjs'
import * as Frame from '../js/frame.mjs'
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

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
