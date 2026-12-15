import { deepEqual, equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Ed from '../js/ed.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Vc from '../js/vc.mjs'
import { setBuf, setupPanes, waitFor } from './pane-helpers.mjs'

// VC Annotate's `show` command is bound to `=` and Enter and is also listed by
// the Execute prompt. It has a fallback that shows the commit on the point line
// when the event carries no clicked hash, but the first line read
// `we.e.target.dataset.hash`, so running it from Execute (Cmd.exec passes no
// event) threw `Cannot read properties of undefined (reading 'e')` instead of
// calling showHash with the line's commit.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

test('annotate show', 'running show from Execute shows the commit on the line',
     async () => {
       let ann, buf, p, prev, spawned

       if (Mode.get('vc annotate') == undefined)
         Vc.init()
       setupPanes()
       p = Pane.current()
       ann = Buf.add('Annotate: x.txt', 'VC Annotate', Ed.divW(0, 0, { hideMl: 1 }), '/tmp')
       await setBuf(p, ann)
       await waitFor(() => p.view?.ready && p.view?.ed)
       ann.vars('vc annotate').rows = [ { commit: { hash: 'abc1234' } } ]
       p.view.insert('abc1234\tfirst line\n')
       p.view.bufStart()

       spawned = []
       prev = globalThis.tron
       globalThis.tron = { ...prev,
                           cmd: async (name, args) => {
                                  if (name == 'shell.run') {
                                    spawned.push(args)
                                    return args[0]
                                  }
                                  return prev.cmd(name, args)
                                } }
       try {
         Cmd.run('show', ann)
         await waitFor(() => spawned.length == 1)
       }
       finally {
         globalThis.tron = prev
       }
       equal(spawned.length, 1, 'show did not spawn git-show')
       equal(String(spawned[0][2]).endsWith('/bin/git-show'), true, 'show did not run git-show')
       deepEqual(spawned[0][3], [ '--no-prefix', 'abc1234' ], 'show did not ask for the line\'s commit')
       buf = Buf.find(b => b.name == 'SC: git-show --no-prefix abc1234')
       equal(buf == undefined ? 1 : 0, 0, 'the commit patch buffer was not opened')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
