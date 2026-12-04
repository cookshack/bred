import { equal } from 'node:assert/strict'
import { setupDom } from './dom-help.mjs'
import * as Point from '../js/point.mjs'

let tests

setupDom()

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A pane of block lines, and the point element beside a line element (sync
// writes the point's position to both).
function makePoint
(html) {
  let holder, pane, pt, line, point

  holder = globalThis.document.createElement('div')
  pt = globalThis.document.createElement('div')
  line = globalThis.document.createElement('div')
  holder.appendChild(pt)
  holder.appendChild(line)
  globalThis.document.body.appendChild(holder)

  pane = globalThis.document.createElement('div')
  pane.innerHTML = html
  globalThis.document.body.appendChild(pane)

  point = Point.make(pane, pt)
  point.init()
  return point
}

function at
(point) {
  let b

  b = point.bep()
  return { text: b?.node?.wholeText, offset: b?.offset }
}

tests = {}

// C-e moves to the last character of the line. Pressing it again on that
// character must not move: the old lineEnd stepped to the NEXT text node and
// put the point at its end, so a second C-e left the line.
test('lineEnd', 'stays at the end of the line',
     () => {
       let point

       point = makePoint('<div>alpha beta</div><div>gamma delta</div>')
       point.lineEnd()
       equal(at(point).text, 'alpha beta')
       equal(at(point).offset, 9)
       point.lineEnd()
       equal(at(point).text, 'alpha beta')
       equal(at(point).offset, 9)
     })

// C-a moves to the first character of the line. At that character it has to
// stay: the old lineStart stepped to the PREVIOUS text node and put the point
// at its start, so a second C-a left the line.
test('lineStart', 'stays at the start of the line',
     () => {
       let point, i

       point = makePoint('<div>alpha beta</div><div>gamma delta</div>')
       for (i = 0; i < 10; i++)
         point.forward()
       equal(at(point).text, 'gamma delta')
       equal(at(point).offset, 0)
       point.lineStart()
       equal(at(point).text, 'gamma delta')
       equal(at(point).offset, 0)
     })

// A line with inline elements is several text nodes: C-e has to reach the end
// of the visible line, not the end of the first run. The old lineEnd stopped at
// the end of the text node the point was in.
test('lineEnd', 'reaches the end of a line split by inline elements',
     () => {
       let point

       point = makePoint('<p>alpha <b>bold</b> omega</p>')
       point.lineEnd()
       equal(at(point).text, ' omega')
       equal(at(point).offset, 5)
     })

// And C-a has to reach its start, not the start of the run the point is in.
test('lineStart', 'reaches the start of a line split by inline elements',
     () => {
       let point, i

       point = makePoint('<p>alpha <b>bold</b> omega</p>')
       // Walk into the last run, so lineStart has to cross "bold" to get back.
       for (i = 0; i < 13; i++)
         point.forward()
       equal(at(point).text, ' omega')
       point.lineStart()
       equal(at(point).text, 'alpha ')
       equal(at(point).offset, 0)
     })

// A <br> ends a line inside one block. C-e must stop before it, not cross into
// the text after it (the old code crossed into the NEXT text node, which after a
// <br> is the next line).
test('lineEnd', 'does not cross a br',
     () => {
       let point

       point = makePoint('<p>alpha<br>beta</p>')
       point.lineEnd()
       equal(at(point).text, 'alpha')
       equal(at(point).offset, 4)
       point.lineEnd()
       equal(at(point).text, 'alpha')
       equal(at(point).offset, 4)
     })

// The one rectangle every stubbed range answers with, so `sync` computes a
// non-zero delta and asks a scroller to move.
function fakeRange
(rect) {
  return { setStart
           () {},
           setEnd
           () {},
           getBoundingClientRect
           () {
             return rect
           } }
}

// `sync` scrolls the container it thinks the point is in, and `scrollerOf`
// answers "nearest scrollable container between the text and the pane". A view's
// DOM can hold two: the Code buffer's transcript scrolls in `.code-w`, and a
// fenced block inside it is a read-only CodeMirror editor `.code-code-ed
// .cm-editor` with `overflow: auto` too. Climbing from the text and assigning on
// every match returns the OUTERMOST one, so sync scrolled the transcript while
// the point was in the block, and the block's own scroller never moved.
//
// The nested editor is the nearer one, so it is the one `sync` has to scroll.
test('sync', 'scrolls the nearest scrollable ancestor, not the outermost',
     () => {
       let point, scrolled, holder, pane, outer, inner, pt, line, rect

       scrolled = []
       holder = globalThis.document.createElement('div')
       // The view's pane, then a far scrollable container, then the near one,
       // then the text.
       pane = globalThis.document.createElement('div')
       outer = globalThis.document.createElement('div')
       inner = globalThis.document.createElement('div')
       pt = globalThis.document.createElement('div')
       line = globalThis.document.createElement('div')
       outer.style.overflowY = 'auto'
       inner.style.overflowY = 'auto'
       globalThis.document.body.appendChild(holder)
       holder.appendChild(pane)
       pane.appendChild(outer)
       outer.appendChild(inner)
       inner.innerHTML = 'alpha'
       inner.appendChild(pt)
       inner.appendChild(line)
       globalThis.document.body.appendChild(holder)

       // Record which of the two gets scrolled: `sync` reads the current value
       // and adds its delta, so a set means that one was the answer.
       Object.defineProperty(outer, 'scrollTop', { get: () => 0,
                                                   set: () => scrolled.push('outer') })
       Object.defineProperty(inner, 'scrollTop', { get: () => 0,
                                                   set: () => scrolled.push('inner') })

       point = Point.make(pane, pt)
       point.init()
       // The point is below the middle of both scrollers, so the delta is not
       // zero: geometry comes from a range, which the nearest scroller is then
       // asked to move by.
       rect = { y: 500, x: 0, top: 500, bottom: 520, left: 0, right: 10, height: 20, width: 10 }
       globalThis.document.createRange = () => fakeRange(rect)
       scrolled.length = 0
       point.sync()
       equal(scrolled.includes('inner'), true,
             'the near scroller moves, not the outer one: [' + scrolled.join() + ']')
       equal(scrolled.includes('outer'), false,
             'and the outer scroller is left alone: [' + scrolled.join() + ']')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
