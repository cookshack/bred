import { equal } from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import * as CMState from '@codemirror/state'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

import { setupDom } from './dom-help.mjs'
import * as MainLsp from '../js/main-lsp.mjs'
import * as MainPeer from '../js/main-peer.mjs'

setupDom()

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function sleep
(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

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

// The frames the fake server has read so far: one JSON line each.
function frames
(file) {
  if (existsSync(file) == 0)
    return []
  return readFileSync(file, 'utf8').split('\n').filter(l => l.length > 0).map(l => JSON.parse(l))
}

async function until
(want, ms) {
  let i

  i = 0
  while ((want() == 0) && ((i * 10) <= (ms || 5000))) {
    i += 1
    await sleep(10)
  }
  if (want() == 0)
    throw new Error('timed out waiting for the fake language server')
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

// LSP document URIs are percent-encoded. The client built them as `'file://' +
// file`, so a space in a path reached the server as a raw space and a literal
// `%` was read as an escape, naming a different document.
test('uri', 'callers sends an encoded document URI for a path with a space or %',
     async () => {
       let Lsp, state, req

       state = rig()
       Lsp = await setup()
       Lsp.callers('javascript', '/tmp/My File.js', 1, { row: 0, col: 0, text: 'f' },
                   () => {}, () => {})
       req = state.pending[ 0 ]
       equal(req.args[ 5 ].textDocument.uri, 'file:///tmp/My%20File.js')

       Lsp.callers('javascript', '/tmp/a%b.js', 1, { row: 0, col: 0, text: 'f' },
                   () => {}, () => {})
       req = state.pending[ 1 ]
       equal(req.args[ 5 ].textDocument.uri, 'file:///tmp/a%25b.js')
     })

test('uri', 'the server sees encoded workspace and didOpen URIs',
     async () => {
       let dir, oldPath, prevReport, proxy, report

       dir = mkdtempSync(Path.join(Os.tmpdir(), 'bred-lsp-uri-'))
       report = Path.join(dir, 'report.jsonl')
       proxy = Path.join(dir, 'clangd')

       copyFileSync(Url.fileURLToPath(new URL('./fixtures/lsp/fake-clangd', import.meta.url)), proxy)
       chmodSync(proxy, 0o755)
       writeFileSync(report, '')

       oldPath = process.env.PATH
       prevReport = process.env.LSP_FAKE_REPORT
       process.env.PATH = dir + ':' + oldPath
       process.env.LSP_FAKE_REPORT = report

       try {
         let lsp, i, sent

         MainPeer.get(1).text = CMState.Text.of([ 'int x;' ])
         lsp = MainLsp.make('c', '/tmp/My Dir')
         await until(() => frames(report).length >= 1)

         i = 0
         sent = 0
         while ((sent == 0) && (i < 500)) {
           lsp.open('c', '/tmp/My Dir/My File.c', 1)
           await sleep(10)
           sent = (frames(report).length >= 2) ? 1 : 0
           i += 1
         }
         await until(() => frames(report).length >= 2)
       }
       finally {
         process.env.PATH = oldPath
         if (prevReport == undefined)
           delete process.env.LSP_FAKE_REPORT
         else
           process.env.LSP_FAKE_REPORT = prevReport
       }

       {
         let got

         got = frames(report)

         equal(got[ 0 ].roots[ 0 ], 'file:///tmp/My%20Dir', 'workspaceFolders.url was not encoded')
         equal(got[ 1 ].method, 'textDocument/didOpen')
         equal(got[ 1 ].uri, 'file:///tmp/My%20Dir/My%20File.c', 'didOpen uri was not encoded')

         rmSync(dir, { recursive: true, force: true })
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
