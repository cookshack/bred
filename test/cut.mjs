import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Cut from '../js/cut.mjs'
import * as Em from '../js/Em.mjs'

let clipCb, tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function setRing
(items) {
  let ring

  ring = _shared.cut.ring
  ring.splice(0, ring.length, ...items)
  return ring
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} } }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {}, types: {}, onSets: {}, onSetAlls: [], onSetBufs: {}, onSetBufAlls: [] }
_shared.cut = _shared.cut || { ring: [] }
_shared.win = _shared.win || { wins: [] }
globalThis.bred = { _shared: () => _shared }
clipCb = 0
globalThis.tron = { cmd: async () => ({ err: 0, ch: 0 }),
                    receive: (ch, cb2) => cb2({ err: 0 }),
                    acmd: async () => ({}),
                    on: (ch, cb2) => {
                      clipCb = cb2
                    } }

Cmd.init()
Em.init()
Cut.init()

tests = {}

test('init', 'sets ring',
     () => {
       equal(Array.isArray(_shared.cut.ring), true)
     })

test('nth', 'nth(n) is the n-th entry, not the head',
     () => {
       setRing([ 'a', 'b', 'c' ])
       equal(Cut.nth(0), 'a')
       equal(Cut.nth(1), 'b')
       equal(Cut.nth(2), 'c')
     })

test('nth', 'out of range returns 0',
     () => {
       setRing([ 'a', 'b' ])
       equal(Cut.nth(2), 0)
       equal(Cut.nth(5), 0)
     })

// A negative index is not a ring index, and `ring[-1]` is `undefined`; the
// function documents 0 as its not-found answer, so say so.
test('nth', 'negative index returns 0',
     () => {
       setRing([ 'a', 'b' ])
       equal(Cut.nth(-1), 0)
     })

test('nth', 'no arg is the head',
     () => {
       setRing([ 'a', 'b' ])
       equal(Cut.nth(), 'a')
     })

test('roll', 'rotates ring',
     () => {
       let ring, t

       ring = setRing([ 'a', 'b', 'c' ])
       t = Cut.roll()
       equal(t, 'a')
       equal(ring.join(','), 'b,c,a')
     })

test('roll', 'empty ring returns undefined',
     () => {
       setRing([])
       equal(Cut.roll(), undefined)
     })

test('add', 'empty string no-op',
     () => {
       let ring

       ring = setRing([])
       Cut.add('')
       equal(ring.length, 0)
     })

test('add', 'unshifts to front',
     () => {
       let ring

       ring = setRing([])
       Cut.add('first')
       Cut.add('second')
       equal(ring.join(','), 'second,first')
     })

test('clip.new', 'adds clip text',
     async () => {
       let ring

       ring = setRing([])
       clipCb({ err: 0, text: 'clip-txt' })
       await new Promise(r => setTimeout(r, 0))
       equal(ring.join(','), 'clip-txt')
     })

// A copy made in another app arrives through `clip.new`, and switching apps
// runs no bred command, so `Cmd.last()` is still 'Cut Line' from the cut made
// before it. The merge rule read that as another line of the same cut: the copy
// was glued onto the previous entry and the system clipboard was rewritten with
// both, and every later copy kept joining the same head until another command
// ran.
test('clip.new', 'a copy after a cut line is its own entry',
     async () => {
       setRing([ 'base' ])
       Cmd.add('Cut Line', () => {})
       Cmd.exec('Cut Line', undefined, 1)
       clipCb({ err: 0, text: 'copied' })
       await new Promise(r => setTimeout(r, 0))
       equal(_shared.cut.ring.length, 2)
       equal(Cut.nth(0), 'copied')
       equal(Cut.nth(1), 'base')
     })

test('clip.new', 'error logs and returns',
     async () => {
       setRing([])
       clipCb({ err: 1, message: 'boom' })
       await new Promise(r => setTimeout(r, 0))
       equal(_shared.cut.ring.length, 0)
     })

test('add', 'Cut Line appends to first',
     () => {
       let ring

       setRing([ 'base' ])
       Cmd.add('Cut Line', () => {})
       Cmd.exec('Cut Line', undefined, 1)
       Cut.add('x')
       ring = _shared.cut.ring
       equal(ring[0], 'basex')
     })

test('add', 'Cut Line no ring still unshifts',
     () => {
       let ring

       ring = setRing([])
       Cmd.add('Cut Line', () => {})
       Cmd.exec('Cut Line', undefined, 1)
       Cut.add('y')
       equal(ring.join(','), 'y')
     })

test('add', 'Cut Line grows first view text',
     () => {
       let el, prev, view

       setRing([ 'base' ])
       Cmd.add('Cut Line', () => {})
       Cmd.exec('Cut Line', undefined, 1)
       el = { innerText: 'got', dataset: { cut: 'got' } }
       view = { ele: { firstElementChild: { firstElementChild: { firstElementChild: el } } } }
       prev = _shared.cut.buf
       _shared.cut.buf = { views: [ view ] }
       Cut.add('!')
       _shared.cut.buf = prev
       equal(el.innerText, 'got!')
     })

// The entry's `data-cut` is what `insert cut` puts back, and `prepend` writes it
// from the cut it creates. Growing a merged entry's text without growing the
// attribute left the two disagreeing, so the row showed both cuts and inserting
// it inserted only the first.
test('add', 'Cut Line keeps data-cut in step with the grown text',
     () => {
       let el, prev, view

       setRing([ 'base' ])
       Cmd.add('Cut Line', () => {})
       Cmd.exec('Cut Line', undefined, 1)
       el = { innerText: 'got', dataset: { cut: 'got' } }
       view = { ele: { firstElementChild: { firstElementChild: { firstElementChild: el } } } }
       prev = _shared.cut.buf
       _shared.cut.buf = { views: [ view ] }
       Cut.add('!')
       _shared.cut.buf = prev
       equal(el.innerText, 'got!')
       equal(el.dataset.cut, 'got!')
     })

test('add', 'Cut Line appends and rewrites the clipboard',
     () => {
       let ring, writes

       writes = []
       globalThis.tron.cmd = async (name, args) => {
                               if ('clip.write' == name)
                                 writes.push(args[0])
                               return { err: 0, ch: 0 }
                             }
       setRing([ 'base' ])
       Cmd.add('Cut Line', () => {})
       Cmd.exec('Cut Line', undefined, 1)
       Cut.add('x')
       ring = _shared.cut.ring
       globalThis.tron.cmd = async () => ({ err: 0, ch: 0 })
       equal(ring[0], 'basex')
       equal(writes.join(','), 'basex')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
