import { equal } from 'node:assert/strict'

import * as Bred from '../js/bred.mjs'
import * as Browse from '../js/browse.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// A file URL is percent-encoded when its path holds a character like a space:
// `new URL('file:///tmp/a%20b.txt').pathname` is still `/tmp/a%20b.txt`, not
// `/tmp/a b.txt`. `Loc.expand` decodes the URI only while the `file:` scheme is
// still on the string, so `Pane.open(url.pathname)` handed it a plain path and
// opened a literal file named `a%20b.txt`. Passing the URL's own href keeps
// the scheme through the expand.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

async function statFor
(command) {
  let calls, origCmd, origReceive, p, view

  setupPanes()
  Bred.initCmds()
  Browse.init()
  calls = []
  origCmd = globalThis.tron.cmd
  origReceive = globalThis.tron.receive
  globalThis.tron.cmd = async (name, args) => {
                          calls.push({ name, args })
                          if (name == 'file.stat')
                            return 'stat-ch'
                          return origCmd(name, args)
                        }
  globalThis.tron.receive = (ch, cb) => {
                              if (ch == 'stat-ch')
                                return
                              return origReceive(ch, cb)
                            }
  p = Pane.current()
  await setBuf(p, fileBuf('url.txt'))
  await waitFor(() => p.buf.views.some(v => v.ready && v.ed), 3000)
  view = p.buf.views.find(v => v.ready && v.ed)
  view.insert('file:///tmp/a%20b.txt\n')
  view.bep = 5
  await wait(50)
  Cmd.run(command)
  await waitFor(() => calls.some(c => c.name == 'file.stat'), 3000)
  return calls.find(c => c.name == 'file.stat').args
}

test('url path', 'view url at point decodes a file URL before opening it',
     async () => {
       equal(await statFor('view url at point'), '/tmp/a b.txt')
     })

test('url path', 'browse url at point decodes a file URL before opening it',
     async () => {
       equal(await statFor('browse url at point'), '/tmp/a b.txt')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
