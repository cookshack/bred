import { equal } from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import * as CMState from '@codemirror/state'
import Os from 'node:os'
import Path from 'node:path'
import Url from 'node:url'

import * as Lsp from '../js/main-lsp.mjs'
import * as MainPeer from '../js/main-peer.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function sleep
(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function mochaIt
(cb) {
  return function
         () {
           this.timeout(15000)
           return cb()
         }
}

// The frames the fake server has read so far: one JSON line each.
function frames
(file) {
  if (existsSync(file) == 0)
    return []
  return readFileSync(file, 'utf8').split('\n').filter(l => l.length > 0).map(l => JSON.parse(l))
}

// Poll, because the client and the server are two processes: the test can only
// ask the server's own report what it has read.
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

tests = {}

// Content-Length is a count of bytes. A JavaScript string length is a count of
// UTF-16 code units, so a header built from `str.length` names fewer bytes than
// the UTF-8 body holds, and the server reads a truncated message: every frame
// after it is offset by the leftover. The client spawns a server by name, so a
// fake `clangd` copied onto PATH is what lets the test read the wire.
test('frame', 'a non-ascii body is framed by its byte length',
     async () => {
       let dir, oldPath, prevReport, proxy, report

       dir = mkdtempSync(Path.join(Os.tmpdir(), 'bred-lsp-'))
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
         let i, lsp, sent

         // A file whose text is not ASCII is the ordinary case: a comment, a
         // string, a name. Peer is the client's own buffer store, so the server
         // is handed this text on open.
         MainPeer.get(1).text = CMState.Text.of([ 'x = "café ☕"' ])
         lsp = Lsp.make('c', dir)
         await until(() => frames(report).length >= 1)
         // open() is a no-op until the initialize response has been parsed, so
         // ask again until the didOpen frame arrives.
         i = 0
         sent = 0
         while ((sent == 0) && (i < 500)) {
           lsp.open('c', Path.join(dir, 'x.c'), 1)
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
         equal(got.length, 2, 'the server read two frames: ' + JSON.stringify(got))
         got.forEach((f, n) => equal(f.parsed, 1, 'frame ' + n + ' is not a whole message: ' + JSON.stringify(f)))
         equal(got[1].method, 'textDocument/didOpen')
       }

       rmSync(dir, { recursive: true, force: true })
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     mochaIt(t.cb)))))
