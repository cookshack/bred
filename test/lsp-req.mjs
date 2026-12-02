import { equal } from 'node:assert/strict'

import { setupDom } from './dom-help.mjs'

// js/lsp.mjs keeps one callback per request id in `cbs`, and `id` is a
// module-level counter. The transport error path -- the one that runs when the
// main process gives up on a request -- deleted `cbs[id]` using that shared
// counter instead of the id the request was sent with. A request that fails can
// fail after a later one has been sent, so the delete landed on the *newer*
// request's callback; when that request's response arrived there was nothing to
// call it with, and the response was dropped. A callers view or a completion
// list that was waiting simply never filled.
//
// These pin the consequence the caller sees: an earlier request failing at the
// transport does not stop a request that was in flight from being answered, and
// the failed request still answers its own caller.

setupDom()

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function tick
() {
  return new Promise(resolve => setTimeout(resolve, 20))
}

// A fake bridge: `cmd` hands back a promise the test resolves when it wants the
// request to finish, so one can be left in flight while another fails; `on`
// keeps the handler `Lsp.init` registers, which is how a response arrives.
function rig
() {
  let handlers, pending, shared

  handlers = {}
  pending = []
  shared = { types: {}, values: {}, onSets: {}, onSetAlls: [], onSetBufs: {}, onSetBufAlls: [] }
  globalThis.bred = { _shared: () => ({ opt: shared }) }
  globalThis.tron = { cmd: (name, args) => new Promise(resolve => pending.push({ name, args, resolve })),
                      on: (ch, cb) => {
                        handlers[ ch ] = cb
                        return () => {}
                      },
                      send: () => {},
                      acmd: async () => ({}) }
  return { handlers, pending }
}

// `lsp.req` carries [ lang, path, bufId, method, id, params ].
function methodOf
(req) {
  return req.args[ 3 ]
}

function idOf
(req) {
  return req.args[ 4 ]
}

function find
(pending, method) {
  return pending.filter(req => methodOf(req) == method)[ 0 ]
}

async function setup
() {
  let Lsp, Timing

  Timing = await import('../js/timing.mjs')
  Timing.init()
  Lsp = await import('../js/lsp.mjs')
  Lsp.init()
  return Lsp
}

test('call', 'a request that fails at the transport still answers its own caller',
     async () => {
       let Lsp, state, first, answered

       state = rig()
       Lsp = await setup()
       answered = 0
       Lsp.callers('javascript', '/tmp/a.js', 1, { row: 0, col: 0, text: 'f' },
                   () => answered++, () => {})

       first = state.pending[ 0 ]
       equal(methodOf(first), 'textDocument/prepareCallHierarchy')
       first.resolve({ err: new Error('transport down') })
       await tick()
       equal(answered, 1, 'a request the transport failed left its caller waiting')
     })

test('call', 'a request that fails at the transport does not drop the answer to the next one',
     async () => {
       let Lsp, state, first, second, sig, answered, signed

       state = rig()
       Lsp = await setup()
       answered = 0
       signed = 0
       Lsp.callers('javascript', '/tmp/a.js', 1, { row: 0, col: 0, text: 'f' },
                   () => answered++, () => {})
       Lsp.callers('javascript', '/tmp/a.js', 1, { row: 0, col: 0, text: 'f' },
                   () => {}, () => signed++)

       first = state.pending[ 0 ]
       second = state.pending[ 1 ]
       equal(methodOf(second), 'textDocument/prepareCallHierarchy')

       // The first fails at the transport while the second is still in flight.
       first.resolve({ err: new Error('transport down') })
       await tick()

       // The second request's answer arrives and must still reach its callback.
       state.handlers.lsp({ response: { id: idOf(second), result: [ { name: 'f', kind: 12 } ] } })
       await tick()
       sig = find(state.pending, 'textDocument/signatureHelp')
       equal(sig == undefined, false,
             'the second request was dropped: its callback was deleted by the first one\'s failure')

       state.handlers.lsp({ response: { id: idOf(sig), result: { signatures: [] } } })
       await tick()
       equal(signed, 1, 'the second caller never got its signature')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
