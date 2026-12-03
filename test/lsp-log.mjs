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

// The plain log lines js/lsp.mjs added since `before`, as text. `Mess.log` is
// not the debug instrument: it pushes a 'log' entry that js/about.mjs draws
// like any other, so an ordinary server event that reaches it lands in the log
// the user opens when something is wrong.
function lspLogDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'log' && String(m.file).endsWith('js/lsp.mjs'))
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

// The same rule as the request bridge's, one branch further out: the handler
// that receives main's messages had two paths that were not responses at all.
// An unsolicited server notification (publishDiagnostics, window/logMessage,
// and everything else the server pushes on its own) arrives with no id, and the
// handler's else branch marked it and handed the whole object to `Mess.log`, so
// typing in a C file with clangd put a `log` entry holding the diagnostics
// array in the user's Messages buffer. ext/core/lint.mjs already handles
// publishDiagnostics, so the copy had no reader left either.
test('log', 'an unsolicited server notification writes no message-log line',
     async () => {
       let state, before, debris

       state = rig()
       await setup()
       before = Mess.messages().length
       state.handlers.lsp({ err: 0,
                            response: { method: 'textDocument/publishDiagnostics',
                                        params: { uri: 'file:///tmp/a.c',
                                                  diagnostics: [ { message: 'unused' } ] } } })
       await tick()
       debris = lspLogDebris(before)
       equal(debris.length, 0, 'a server notification wrote: ' + debris.join(' | '))
     })

// The other direction of the same defect, and the more frequent one: main's
// onEdit sends two 'MAIN LSP edit: ...' strings, and its `open` sends 'MAIN LSP
// <lang>: open file ...', on the ordinary path of opening a buffer with a
// language server. js/lsp.mjs's `if (data.log) Mess.log(data.log)` wrote every
// one of them into the user's message log, where main's own log already has
// them (js/main-log.mjs, which js/main-lsp.mjs uses for LSP STDERR).
test('log', 'an lsp.edit diagnostic from main writes no message-log line',
     async () => {
       let state, before, debris

       state = rig()
       await setup()
       before = Mess.messages().length
       state.handlers.lsp({ err: 0, log: 'MAIN LSP edit: c, /tmp/a.c' })
       state.handlers.lsp({ err: 0, log: 'MAIN LSP edit: project dir: /tmp' })
       state.handlers.lsp({ err: 0, log: 'MAIN LSP c: open file /tmp/a.c' })
       await tick()
       debris = lspLogDebris(before)
       equal(debris.length, 0, 'main-side lsp diagnostics wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
