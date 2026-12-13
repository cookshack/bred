import { equal } from 'node:assert/strict'
import * as Code from '../ext/code/code.mjs'

// The quit confirm's rows: js/bred.mjs asks the code extension through
// `Ext.get('code')` on the way out, and `busyAgents` is the list it gets. Only a
// code buffer with work in flight is named, and the detail says what the reader
// would recognise the conversation by: the session's title, or the agent when
// the session has not been titled yet.

let tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

_shared = globalThis.bred?._shared?.() || {}
_shared.buf = _shared.buf || {}
globalThis.bred = { _shared: () => _shared }

tests = {}

function codeBuf
(name, state) {
  return { name,
           mode: { key: 'code' },
           opts: { get: () => 'build' },
           vars: key => key ? state : { code: state } }
}

function setBufs
(bufs) {
  _shared.buf.buffers = bufs
}

test('busyAgents', 'names only code buffers with work in flight',
     () => {
       setBufs([ codeBuf('CO /a', { busy: 1, sessionTitle: 'Fix the parser' }),
                 codeBuf('CO /b', {}),
                 { name: 'notes.txt', mode: { key: 'text' }, vars: () => ({}) } ])
       equal(Code.busyAgents().length, 1)
       equal(Code.busyAgents()[0][0], 'CO /a')
       equal(Code.busyAgents()[0][1], 'Fix the parser')
     })

test('busyAgents', 'falls back to the agent when the session has no title',
     () => {
       setBufs([ codeBuf('CO /a', { promptSent: 1 }) ])
       equal(Code.busyAgents()[0][1], 'build')
     })

test('busyAgents', 'a live lane is work in flight',
     () => {
       setBufs([ codeBuf('CO /a', { subagents: new Map([ [ 's1', { status: 'running' } ] ]) }) ])
       equal(Code.busyAgents().length, 1)
     })

test('busyAgents', 'a buffer with nothing running is no row',
     () => {
       setBufs([ codeBuf('CO /a', { sessionTitle: 'Done' }) ])
       equal(Code.busyAgents().length, 0)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
