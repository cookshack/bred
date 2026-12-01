import { deepEqual, equal } from 'node:assert/strict'

import { ringOrder } from '../js/switch.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function mbuf
(id, name) {
  return { id, name: name || 'Makefile' }
}

tests = {}

// The switcher lists the buffer ring with the buffer it was opened from last, so
// the first entry (the selected one) is somewhere else and Enter does not land
// back where the prompt started.
test('ringOrder', 'moves the current buffer to the end',
     () => {
       let a, b, c

       a = mbuf(1, 'a')
       b = mbuf(2, 'b')
       c = mbuf(3, 'c')
       deepEqual(ringOrder([ a, b, c ], b), [ a, c, b ])
     })

test('ringOrder', 'moves a first-place current buffer to the end',
     () => {
       let a, b

       a = mbuf(1, 'a')
       b = mbuf(2, 'b')
       deepEqual(ringOrder([ a, b ], a), [ b, a ])
     })

// The bug: the old inline filter compared names, so two buffers called Makefile
// -- one per directory -- both matched, both were removed, and only one came
// back. The buffer that was not the current one became unreachable for the
// whole prompt.
test('ringOrder', 'keeps a same-named twin of the current buffer',
     () => {
       let cur, twin, out

       cur = mbuf(1, 'Makefile')
       twin = mbuf(2, 'Makefile')
       out = ringOrder([ twin, cur ], cur)
       equal(out.length, 2)
       deepEqual(out, [ twin, cur ])
     })

test('ringOrder', 'keeps a twin that follows the current buffer',
     () => {
       let cur, twin, out

       cur = mbuf(1, 'Makefile')
       twin = mbuf(2, 'Makefile')
       out = ringOrder([ cur, twin ], cur)
       equal(out.length, 2)
       deepEqual(out, [ twin, cur ])
     })

test('ringOrder', 'leaves the ring alone when the current buffer is absent',
     () => {
       let a, b, gone

       a = mbuf(1, 'a')
       b = mbuf(2, 'b')
       gone = mbuf(3, 'gone')
       deepEqual(ringOrder([ a, b ], gone), [ a, b ])
     })

test('ringOrder', 'leaves the ring alone without a current buffer',
     () => {
       let a, b

       a = mbuf(1, 'a')
       b = mbuf(2, 'b')
       deepEqual(ringOrder([ a, b ]), [ a, b ])
     })

test('ringOrder', 'returns a copy and does not reorder the caller\'s ring',
     () => {
       let a, b, all, out

       a = mbuf(1, 'a')
       b = mbuf(2, 'b')
       all = [ a, b ]
       out = ringOrder(all, a)
       deepEqual(all, [ a, b ])
       deepEqual(out, [ b, a ])
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
