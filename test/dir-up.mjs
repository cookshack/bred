import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Dir from '../js/dir.mjs'
import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Scroll from '../js/scroll.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The Dir mode and the option watcher are initialised at module load, before
// any test runs, the way test/dir-watch.mjs does it: `Dir.init` declares the
// `dir.*` options, and a shared process whose option table gains them in the
// middle of a run sorts them ahead of another file's own names. Loading first
// keeps that out of every other file's window, because test/opt.mjs -- which
// loads after this one -- replaces the shared option table when it loads.
Scroll.init()
Dir.init()

// A dir.get answer with no entries: `up` reads only the pane's dir, and an
// empty listing keeps the fixture independent of the machine's root.
function mockTron
() {
  async function cmd
  (name) {
    if (name == 'dir.get')
      return 'dir-get-ch'
    if (name == 'file.stat')
      return { data: { mode: 0o040755 } }
    return { err: 0, ch: 0 }
  }

  function receive
  (ch, cb) {
    if (ch == 'dir-get-ch')
      cb({ err: 0, data: [] })
    else
      cb({ err: 0 })
  }

  globalThis.tron.cmd = cmd
  globalThis.tron.receive = receive
  globalThis.tron.on = () => () => {}
  globalThis.tron.acmd = async () => ({})
  globalThis.tron.cmd1 = () => {}
}

// Open `path` as a real Dir buffer in the current pane, the way the UI does:
// Dir.add adds the buffer and sets it, so the pane's dir and the buffer's dir
// agree by the time `up` reads them.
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

function up
(buf) {
  let cmd

  cmd = Cmd.get('up', buf)
  equal(cmd ? 1 : 0, 1, 'the Dir mode still binds up')
  cmd.cb()
}

// Everything `up` said, as text, so a failure names what the user would read.
function said
(before) {
  return Mess.messages().slice(before).map(m => m.type + ': ' + m.text)
}

test('up', 'at /tmp goes up to the root',
     async () => {
       let p

       p = await openDir('/tmp')
       up(p.buf)
       await wait(50)
       equal(p.buf.dir, '/', 'the pane is not on the root')
     })

// The defect: at the root there is no parent, and the old code emptied the path
// before asking for one, so the buffer it tried to open had no dir at all.
test('up', 'at the root stays on the root instead of opening a buffer with no dir',
     async () => {
       let before, p, threw

       p = await openDir('/')
       before = Mess.messages().length
       threw = 0
       try {
         up(p.buf)
       }
       catch {
         threw = 1
       }
       await wait(50)

       equal(threw, 0, '^ at the root threw')
       equal(p.buf.dir, '/', 'the pane left the root')
       equal(said(before).filter(t => t.startsWith('yell:')).length, 0,
             '^ at the root yelled: ' + said(before).join(' | '))
       equal(said(before).filter(t => t.startsWith('say: Backtrace')).length, 0,
             '^ at the root wrote a backtrace to the message log')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
