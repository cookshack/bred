import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import { setupDom } from './dom-help.mjs'

// The message log is what the user reads when something goes wrong, so an
// ordinary language-server request must add nothing to it. `d()` is not
// silent: it pushes a 'debug' message that js/about.mjs draws like any other.
// js/lsp.mjs logged every request as `lsp.req <method> <lang> <path> <id>`
// plus the whole `{ params: ... }` object, and every response as `HANDLE`
// followed by the raw data -- so a completion keystroke or a callers view
// filled the log with the request and response payloads.
//
// The same shape as the prompt, dir, shell, ed and view logs (ch154-ch172).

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

// A fake bridge: `cmd` leaves each request pending so the test can see that
// the request was sent; `on` keeps the handler `Lsp.init` registers, which is
// how a response arrives.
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

// The debug messages js/lsp.mjs added since `before`, as text.
function lspDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('js/lsp.mjs'))
    .map(m => m.text)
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

test('log', 'a callers request writes no LSP debug lines',
     async () => {
       let Lsp, state, before, debris

       state = rig()
       Lsp = await setup()
       before = Mess.messages().length
       Lsp.callers('javascript', '/tmp/a.js', 1, { row: 0, col: 0, text: 'f' },
                   () => {}, () => {})
       debris = lspDebris(before)
       equal(state.pending.length > 0, true, 'no request was sent')
       equal(debris.length, 0, 'a callers request wrote: ' + debris.join(' | '))
     })

test('log', 'an LSP response writes no LSP debug lines',
     async () => {
       let state, before, debris

       state = rig()
       await setup()
       before = Mess.messages().length
       state.handlers.lsp({ response: { id: '1' } })
       await tick()
       debris = lspDebris(before)
       equal(debris.length, 0, 'a response wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
