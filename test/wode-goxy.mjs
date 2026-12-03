import { equal } from 'node:assert/strict'
import * as CMState from '../lib/@codemirror/state.js'
import * as Wode from '../js/wode.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// `vgoXY` only needs the point lookup and a state to dispatch the selection
// into, so the view is a stub and the test stays clear of the DOM (the same
// shape as test/wode-token.mjs).
function viewAt
(state, pos) {
  let ed

  ed = { state,
         dispatch: tr => ed.state = ed.state.update(tr).state,
         posAtCoords: () => pos }
  return { ed }
}

function stateWithHead
(head) {
  return CMState.EditorState.create({ doc: 'hello world',
                                      selection: { anchor: head } })
}

tests = {}

test('goXY', 'a click at the first character moves the point to 0',
     () => {
       let view

       // The first position in the document is 0, which is a legitimate answer
       // from posAtCoords and must not read as "no position" (`if (bep)` does).
       view = viewAt(stateWithHead(5), 0)
       Wode.vgoXY(view, 1, 1)
       equal(view.ed.state.selection.main.head, 0, 'the point must move to the first character')
       equal(view.ed.state.selection.main.anchor, 0, 'the selection must start at the first character')
     })

test('goXY', 'a click with no position leaves the point alone',
     () => {
       let view

       // `posAtCoords` answers null when the click misses the document; the
       // guard must still refuse that.
       view = viewAt(stateWithHead(5), null)
       Wode.vgoXY(view, 1, 1)
       equal(view.ed.state.selection.main.head, 5, 'a missing position must not move the point')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name, t.cb))))
