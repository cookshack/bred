import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as View from '../js/view.mjs'
import * as Vc from '../js/vc.mjs'
import { fileBuf, setBuf, setupPanes } from './pane-helpers.mjs'

// The Stash buffer holds `git stash list` lines like `stash@{0}: ...`. The
// three stash commands below it guarded only an empty line, then indexed the
// regex exec result directly, so any nonempty line with no `@{n}` threw a
// TypeError out of the command instead of the intended warning that no stash
// number could be extracted.

let tests, inited

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function boot
() {
  setupPanes()
  if (inited)
    return
  inited = 1
  Vc.init()
}

function setText
(p, text) {
  let v

  v = View.current(p)
  v.ed.dispatch({ changes: { from: 0, to: v.ed.state.doc.length, insert: text },
                  selection: { anchor: 0 } })
}

tests = {}

for (let cmd of [ 'stash open', 'stash apply', 'stash drop' ])
  test(cmd, 'a nonempty line with no stash@{n} does not throw',
       async () => {
         let buf, panes, threw

         boot()
         panes = setupPanes()
         buf = fileBuf('a.txt')
         await setBuf(panes.pB, buf)
         setText(panes.pB, 'hello\n')

         threw = null
         try {
           Cmd.exec(cmd, buf, 0)
         }
         catch (e) {
           threw = e
         }
         equal(threw?.message || '', '',
               cmd + ' threw on a non-stash line: ' + (threw?.message || threw))
       })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
