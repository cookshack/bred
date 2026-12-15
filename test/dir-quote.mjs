import { equal } from 'node:assert/strict'

import * as Dir from '../js/dir.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Scroll from '../js/scroll.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// A Dir entry whose name contains a double quote is a valid Linux filename, but
// js/dir.mjs built the selector that finds the row by path as
// `.dir-name[data-path="` + path + `"]`. The quote closes the attribute string,
// the selector is invalid, and querySelector throws a DOMException, so a scroll
// redraw or a next-line move on that row fails instead of keeping the cursor on
// it.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

Scroll.init()
Dir.init()

let entries, tronCalls

function mockTron
() {
  async function cmd
  (name, args) {
    tronCalls.push({ name, args })
    if (name == 'dir.get')
      return 'dir-get-ch'
    return { err: 0, ch: 0 }
  }

  function receive
  (ch, cb) {
    if (ch == 'dir-get-ch')
      cb({ err: 0, data: entries })
    else
      cb({ err: 0 })
  }

  tronCalls = []
  entries = [ { name: 'a"b',
                stat: { mode: 0o100644, size: 1, mtimeMs: 1 },
                hidden: 0,
                bak: 0 } ]

  globalThis.tron.cmd = cmd
  globalThis.tron.receive = receive
  globalThis.tron.on = () => () => {}
  globalThis.tron.acmd = async () => ({})
  globalThis.tron.cmd1 = () => {}
}

async function openDir
(path) {
  let p

  setupPanes()
  mockTron()
  p = Pane.current()
  Dir.add(p, path)
  await waitFor(() => (p.buf?.mode?.key == 'dir') ? 1 : 0, 3000)
  await wait(50)
  return p
}

test('redraw', 'keeps the cursor on a dir entry whose name holds a double quote',
     async () => {
       let cur, err, p

       p = await openDir('/tmp/probe')
       equal(Dir.selectFile(p.view, 'a"b'), 1, 'the listing has the quoted row')
       cur = p.view.buf.vars('dir').current
       equal(cur?.dataset?.name, 'a"b', 'the cursor is on the quoted row')
       err = undefined
       try {
         Dir.redraw(p.view)
       }
       catch (e) {
         err = e
       }
       equal(err, undefined, 'redraw must not throw an invalid-selector error')
       equal(p.view.buf.vars('dir').current?.dataset?.name, 'a"b',
             'the cursor stays on the quoted row')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
