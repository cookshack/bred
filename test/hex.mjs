import { deepEqual, equal } from 'node:assert/strict'

import { toU8s } from '../ext/hex/hex.mjs'

// The hex view opens a file with `file.get(..., 1)`, the raw read, and the reply
// is the bytes on disk: one column per byte means an invalid UTF-8 sequence has
// to arrive as itself, not as three replacement characters. `open` used to run
// every reply through a TextEncoder, which on a byte array stringifies it
// ("31,32,...") and on the old text reply re-encoded text -- either way the
// viewer drew something other than the file.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('toU8s', 'a raw reply is already bytes and is used as it is',
     () => {
       let bytes

       bytes = new Uint8Array([ 0x1f, 0x8b, 0xff ])
       // identity, not an equal copy: re-encoding a byte array is the bug
       equal(toU8s(bytes), bytes)
     })

test('toU8s', 'an ArrayBuffer reply is its bytes',
     () => {
       let buffer

       buffer = new Uint8Array([ 0xff, 0x00, 0x41 ]).buffer
       deepEqual([ ...toU8s(buffer) ], [ 0xff, 0x00, 0x41 ])
     })

// A main that cannot send bytes yet answers with text, which is still UTF-8.
test('toU8s', 'a text reply is encoded as UTF-8',
     () => {
       deepEqual([ ...toU8s('aé') ], [ 97, 195, 169 ])
     })

test('toU8s', 'no reply is no bytes',
     () => {
       equal(toU8s(undefined).length, 0)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
