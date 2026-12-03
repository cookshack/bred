import { equal } from 'node:assert/strict'

import * as Mess from '../js/mess.mjs'
import './pane-helpers.mjs'
import * as Lint from '../ext/core/lint.mjs'

// The message log is what the user reads when something goes wrong, so an
// ordinary language-server message must add nothing to it. `d()` is not
// silent: it pushes a 'debug' message that js/about.mjs draws like any other.
// ext/core/lint.mjs imported `d` straight from mess.mjs, and its
// Tron.on('lsp') handler logged 'LINT lsp' plus the whole `{ data }` object for
// every message js/main-lsp.mjs forwards from the language server -- so an
// edit, which makes the server push textDocument/publishDiagnostics, added
// 'LINT diags' and the diagnostics array as well, and makeCmDiag added
// 'LINT diag' and the diagnostic object for each one.
//
// The same shape as the prompt, dir, shell, ed, view and lsp logs
// (ch151-ch175, ch207).

let savedTron, handlers, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// pane-helpers restores the globals it stubs, and Mess.push's isElement()
// needs Element to log an object without throwing.
savedTron = globalThis.tron
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}

// The fake bridge keeps the handler Lint.init registers, which is how an lsp
// message arrives.
handlers = {}
globalThis.tron = { on: (ch, cb) => {
                      handlers[ ch ] = cb
                      return () => {}
                    },
                    cmd: async () => ({ err: 0, ch: 0 }),
                    acmd: async () => ({}) }

Lint.init()

// Element stays stubbed: Mess.push's isElement() runs when a debug message
// logs an object, which is what these tests provoke at base.
globalThis.tron = savedTron

// The debug messages ext/core/lint.mjs added since `before`, as text, so a
// failure names the line rather than only its count.
function lintDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('ext/core/lint.mjs'))
    .map(m => m.text)
}

function tick
() {
  return new Promise(resolve => setTimeout(resolve, 50))
}

// makeCmDiag's doc, the way test/lint.mjs builds one.
function makeDoc
(lines) {
  let lineObjs, offset

  lineObjs = []
  offset = 0
  for (let i = 0; i < lines.length; i++) {
    lineObjs.push({ from: offset,
                    number: i + 1 })
    offset += lines[i].length + 1
  }
  return { lines: lines.length,
           line
           (n) {
             return lineObjs[n - 1]
           } }
}

test('log', 'a language-server message writes no LINT debug line',
     async () => {
       let before, debris

       await tick()
       before = Mess.messages().length
       handlers.lsp({ err: 0, response: { method: 'textDocument/foo' } })
       await tick()
       debris = lintDebris(before)
       equal(debris.length, 0, 'an lsp message wrote: ' + debris.join(' | '))
     })

test('log', 'a diagnostics push writes no LINT debug line',
     async () => {
       let before, debris

       await tick()
       before = Mess.messages().length
       handlers.lsp({ err: 0,
                      response: { method: 'textDocument/publishDiagnostics',
                                  params: { uri: 'file:///none/none.js', diagnostics: [] } } })
       await tick()
       debris = lintDebris(before)
       equal(debris.length, 0, 'a diagnostics push wrote: ' + debris.join(' | '))
     })

test('log', 'turning a diagnostic into a range writes no LINT debug line',
     () => {
       let doc, view, diag, before, debris

       doc = makeDoc([ 'const a = 1;' ])
       view = { ed: { state: { doc } } }
       diag = { range: { start: { line: 0, character: 6 },
                         end: { line: 0, character: 7 } },
                severity: 1,
                message: 'unused',
                source: 'eslint' }
       before = Mess.messages().length
       Lint._internals.makeCmDiag(view, diag)
       debris = lintDebris(before)
       equal(debris.length, 0, 'makeCmDiag wrote: ' + debris.join(' | '))
     })

// initEslint dynamically imports the vendored linter at init and logged
// 'Loaded eslint' through Mess.log when it arrived, so every boot added an
// informational line to the Messages buffer -- the log the user opens when
// something is wrong. ch259 cleared the same debris from js/bred.mjs and
// js/ed.mjs, ch262 from js/ext.mjs; Ext.loadAll loads ext/core unconditionally,
// so this is on the ordinary start path. A successful load is not news: the
// failure path is what a user would act on.
//
// The pin awaits the same import the module makes (so a broken linter throws
// here rather than passing by writing nothing) and then lets the module's own
// `.then` run, so a load that never happened cannot pass it silently.
test('log', 'loading eslint writes no plain log line',
     async () => {
       let debris

       await import('../lib/eslint-linter-browserify.mjs')
       await tick()
       await tick()
       debris = Mess.messages()
         .filter(m => m.type == 'log' && String(m.file).endsWith('ext/core/lint.mjs'))
         .map(m => m.text)
       equal(debris.length, 0, 'loading eslint wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
