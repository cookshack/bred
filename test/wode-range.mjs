import { equal } from 'node:assert/strict'
import { EditorState } from '../lib/@codemirror/state.js'
import * as WodeRange from '../js/wode-range.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function viewFor
(doc, dispatch) {
  return { ed: { state: EditorState.create({ doc }),
                 dispatch: dispatch || (() => {}) } }
}

tests = {}

test('make', 'from and to getters',
     () => {
       let r

       r = WodeRange.make(viewFor('a\nbb\nccc'), 2, 4)
       equal(r.from, 2)
       equal(r.to, 4)
     })

test('make', 'text slices doc',
     () => {
       let r

       r = WodeRange.make(viewFor('a\nbb\nccc'), 2, 4)
       equal(r.text, 'bb')
     })

test('make', 'empty when from equals to',
     () => {
       let r

       r = WodeRange.make(viewFor('a\nbb\nccc'), 3, 3)
       equal(r.empty, true)
     })

test('make', 'not empty when different',
     () => {
       let r

       r = WodeRange.make(viewFor('a\nbb\nccc'), 2, 4)
       equal(r.empty, false)
     })

test('make', 'order swaps from and to',
     () => {
       let r

       r = WodeRange.make(viewFor('a\nbb\nccc'), 4, 2)
       // Read the ends before `.text`: that getter calls order(), so a test that
       // slices first passes whether or not the range was ever normalised.
       equal(r.from, 2)
       equal(r.to, 4)
       equal(r.text, 'bb')
     })

test('make', 'start and end are positions',
     () => {
       let r

       r = WodeRange.make(viewFor('a\nbb\nccc'), 2, 4)
       equal(r.start.row, 1)
       equal(r.start.column, 0)
       equal(r.end.row, 1)
       equal(r.end.column, 2)
     })

test('make', 'startBep and endBep',
     () => {
       let r

       r = WodeRange.make(viewFor('a\nbb\nccc'), 2, 4)
       equal(r.startBep, 2)
       equal(r.endBep, 4)
     })

test('make', 'contains within range',
     () => {
       let r

       r = WodeRange.make(viewFor('a\nbb\nccc'), 2, 4)
       equal(r.contains({ row: 1, column: 0 }), true)
       equal(r.contains({ row: 2, column: 0 }), false)
     })

test('make', 'remove dispatches ordered change',
     () => {
       let got, r

       got = 0
       r = WodeRange.make(viewFor('a\nbb\nccc', tr => got = tr), 4, 2)
       r.remove()
       equal(got.changes.from, 2)
       equal(got.changes.to, 4)
       equal(got.changes.insert, '')
     })

// A range built with its ends the other way round still names the same stretch
// of text, so every accessor has to report the same stretch. `order()` was
// called only by the `text` getter and by `remove()`, so the other accessors
// read the raw ends and disagreed with those two -- and with themselves, since
// reading `.text` mutated the range under the other reads. `makeSearcher`
// (js/wode-complete.mjs) asks `opts.range.contains(range.start)` on a range
// built by `fromPoints`, so a reversed one answered false for a position it
// held.
test('make', 'reversed range reports ordered ends on a fresh read',
     () => {
       let r

       r = WodeRange.make(viewFor('a\nbb\nccc'), 4, 2)
       equal(r.from, 2)
       equal(r.to, 4)
       equal(r.startBep, 2)
       equal(r.endBep, 4)
       equal(r.start.column, 0)
       equal(r.end.column, 2)
     })

test('make', 'contains does not depend on reading text first',
     () => {
       let r

       r = WodeRange.make(viewFor('a\nbb\nccc'), 4, 2)
       equal(r.contains({ row: 1, column: 1 }), true)
       equal(r.contains({ row: 0, column: 0 }), false)
     })

test('fromPoints', 'converts both positions',
     () => {
       let r

       r = WodeRange.fromPoints(viewFor('a\nbb\nccc'), { row: 0, column: 0 }, { row: 1, column: 0 })
       equal(r.from, 0)
       equal(r.to, 2)
     })

// The shape `makeSearcher` builds for a backwards search: the two points are
// handed over in the order they were read, so a selection made upwards gives a
// reversed range. `contains` is what that caller asks of it.
test('fromPoints', 'reversed points still contain a position between them',
     () => {
       let r

       r = WodeRange.fromPoints(viewFor('a\nbb\nccc'), { row: 1, column: 2 }, { row: 1, column: 0 })
       equal(r.from, 2)
       equal(r.to, 4)
       equal(r.contains({ row: 1, column: 1 }), true)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
