import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Dir from '../js/dir.mjs'
import * as Mess from '../js/mess.mjs'
import * as Scroll from '../js/scroll.mjs'
import { pointOf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// Shell Command on File fills its prompt from Prompt.ask's onReady, and onReady
// used to run as soon as the nested prompt opened: before the prompt view's
// editor existed. The view's editor is made after an async peer read, so the
// path append found no `view.ed` and was dropped, and the
// `Cmd.runMo('buffer start', 'Ed')` that followed reached wode-bep.mjs's
// vgetBep with no editor and threw "Cannot read properties of undefined
// (reading 'state')". The prompt then opened empty, so the command looked like
// plain Shell Command in Buffer.
//
// Only the first prompt in a buffer hit it: the prompt buffer and its view are
// reused, so a later invocation found the editor already there. A fresh dir is
// exactly that first time.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The Dir mode and the option watcher are initialised at module load, before
// any test runs, the way test/dir-up.mjs does it.
Scroll.init()
Dir.init()

// The Dir pane the command acts on: a real pane with a dir, and the
// elementFromPoint mock DirCommon.current reads.
function dirPane
() {
  let panes

  panes = setupPanes()
  Object.defineProperty(panes.pB, 'dir', { value: '/here', configurable: 1 })
  globalThis.document.elementFromPoint = () => ({ dataset: { path: '/here/a.txt', name: 'a.txt', type: 'f' } })
  return panes
}

function promptView
(p, buf) {
  return p.view?.nestedViews?.find(nv => nv.buf == buf)
}

tests = {}

test('scof', 'the first shell command on file in a dir puts the path in the prompt',
     async () => {
       let before, buf, dropped, panes, v

       panes = dirPane()
       before = Mess.messages().length
       Cmd.runMo('shell command on file', 'Dir')
       await waitFor(() => {
                       let nest

                       nest = panes.pB.buf.vars('prompt')?.nest
                       return nest && promptView(panes.pB, nest.promptBuf)?.ed
                     }, 3000)
       await wait(100)

       buf = panes.pB.buf.vars('prompt').nest.promptBuf
       v = promptView(panes.pB, buf)
       dropped = Mess.messages().slice(before).filter(m => m.text == 'ED append missing view.ed')

       equal(buf.text(), ' /here/a.txt', 'the prompt did not get the file path')
       equal(pointOf(v), 0, 'the point is not before the path')
       equal(dropped.length, 0, 'the path append was dropped: ' + dropped[0]?.text)

       Cmd.run('cancel', buf)
     })

function mochaIt
(cb) {
  return function
         () {
           this.timeout(20000)
           return cb()
         }
}

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     mochaIt(t.cb)))))
