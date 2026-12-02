import { deepEqual, equal } from 'node:assert/strict'
import * as Buf from '../js/buf.mjs'
import * as BufCommon from '../js/buf-common.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import Mk from '../js/mk.mjs'
import * as Mode from '../js/mode.mjs'

// The message log is what the user reads when something goes wrong, so an
// ordinary mode change on a buffer must add nothing to it. `d()` is not
// silent: it pushes a 'debug' message that js/about.mjs draws like any other.
// js/buf.mjs imported `d` straight from mess.mjs, so setting `b.mode` -- every
// file open and every mode switch goes through that setter -- pushed
// 'BUF setMode', and every on-disk change pushed 'modifiedOnDisk: <n>'.
//
// The same shape as the lsp, view, ed, dir, shell, prompt and wode logs
// (ch151-ch175).

let tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} } }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {}, types: {}, onSets: {}, onSetAlls: [], onSetBufs: {}, onSetBufAlls: [] }
_shared.buf = _shared.buf || {}
_shared.buf.buffers = Mk.array
_shared.buf.ring = Mk.array
_shared.buf.id = _shared.buf.id || 1
_shared.win = _shared.win || { wins: [] }
globalThis.bred = { _shared: () => _shared }

Cmd.init()
BufCommon.init()
Mode.getOrAdd('log-a')
Mode.getOrAdd('log-b')

tests = {}

// The debug messages js/buf.mjs added since `before`, as text.
function bufDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/buf.mjs'))
    .map(m => m.text)
}

function makeBuf
() {
  return Buf.make({ name: 'log.txt', dir: '/tmp/x/', modeKey: 'log-a' })
}

test('log', 'setting a buffer\'s mode writes no BUF debug line',
     () => {
       let b, before, debris

       b = makeBuf()
       before = Mess.messages().length
       b.mode = 'log-b'
       debris = bufDebris(before)
       equal(b.mode.key, 'log-b')
       deepEqual(debris, [])
     })

test('log', 'setting the on-disk flag writes no BUF debug line',
     () => {
       let b, before, debris

       b = makeBuf()
       before = Mess.messages().length
       b.modifiedOnDisk = 1
       debris = bufDebris(before)
       equal(b.modifiedOnDisk, 1)
       deepEqual(debris, [])
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
