import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Dir from '../js/dir.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Scroll from '../js/scroll.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// A Dir entry's path is a literal file name, not a URL. js/dir-ops.mjs builds
// the file URL for shell.open and Browse.browse as `'file://' + el.dataset.path`,
// so a file named `a%20b.txt` opens as `a b.txt` (the percent escape is decoded
// by the URL) and a name with `#` is truncated as a fragment. Each segment of
// the literal path must be percent-encoded before the file:// URL is built.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

Scroll.init()
Dir.init()

let tronCalls

function mockTron
() {
  let entries

  async function cmd
  (name, args) {
    tronCalls.push({ name, args })
    if (name == 'dir.get')
      return 'dir-get-ch'
    if (name == 'file.stat')
      return 'file-stat-ch'
    return { err: 0, ch: 0 }
  }

  function receive
  (ch, cb) {
    if (ch == 'dir-get-ch')
      cb({ err: 0, data: entries })
    else if (ch == 'file-stat-ch')
      cb({ err: 0, data: { mode: 0o100644 } })
    else
      cb({ err: 0 })
  }

  tronCalls = []
  entries = [ { name: 'a%20b.txt',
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

test('extern', 'a literal percent in a dir entry name is escaped in shell.open',
     async () => {
       let call, p, saved

       p = await openDir('/tmp/probe')
       saved = globalThis.document.elementFromPoint
       globalThis.document.elementFromPoint =
         () => p.view.ele.querySelector('.dir-name[data-name="a%20b.txt"]')
       try {
         Cmd.run('open in external web browser', p.buf)
         await wait(30)
       }
       finally {
         globalThis.document.elementFromPoint = saved
       }
       call = tronCalls.find(c => c.name == 'shell.open')
       equal(call?.args?.[0], 'file:///tmp/probe/a%2520b.txt',
             'shell.open got a URL that decodes to the literal %20')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
