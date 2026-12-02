import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as DirOps from '../js/dir-ops.mjs'
import * as Open from '../js/open.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Win from '../js/win.mjs'
import { setupPanes, waitFor, wait } from './pane-helpers.mjs'

// Make Dir asked for a name the way every other prompt used to: a float in the
// `bred-float` area that took the pane's buffer, so the directory you were
// looking at disappeared behind the question. The prompts with something to
// show under the line (dir-ops' copy/move/rename list their files) stay in the
// float for that `under` element; the ones that ask for one string nest in the
// pane and leave the buffer alone. Make Dir has nothing to show, so it nests.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function nestOf
(p) {
  let nest, v

  nest = p.buf.vars('prompt').nest
  v = p.view
  return { nest,
           container: v?.ele?.querySelector('.bred-prompt-ask-nest-w'),
           promptView: nest ? v?.nestedViews?.find(nv => nv.buf == nest.promptBuf) : 0 }
}

function prompted
() {
  let p, vars

  p = Pane.current()
  vars = p.buf.vars('prompt')
  return (vars.nest && vars.nest.promptBuf) ? 1 : (vars.run ? 1 : 0)
}

test('nest', 'make dir asks in the pane instead of replacing its buffer',
     async () => {
       let after, before, float, p, w

       setupPanes()
       Open.init()
       before = Pane.current().buf
       Cmd.run('make dir')
       // Either shape counts as "the prompt opened": the fixed one nests the
       // prompt in the pane, the base one replaces the buffer with the float.
       await waitFor(prompted, 3000)
       await wait(100)

       p = Pane.current()
       after = nestOf(p)
       float = Area.getByName(Win.current(), 'bred-float')
       w = after.container

       equal(p.buf == before, true,
             'the pane kept its buffer: the prompt was ' + p.buf.name)
       equal(float ? 1 : 0, 0, 'the prompt went to a float area')
       equal(w ? 1 : 0, 1, 'the prompt has no nested container')
       equal(w && w.classList.contains('retracted') ? 1 : 0, 0,
             'the nested container is still retracted')
       equal(after.promptView?.ed ? 1 : 0, 1,
             'the prompt buffer is not a view nested in the pane')

       Cmd.run('cancel', after.nest.promptBuf)
     })

// Chmod asks for a mode the same way Make Dir asked for a name: one string,
// nothing to show under the line, so it belongs in the pane and must leave the
// directory listing in place. The marked-file variant is different -- it lists
// the files it will change through `under` -- and stays a float.
test('nest', 'chmod asks in the pane instead of replacing its buffer',
     async () => {
       let after, before, float, p, panes, w

       panes = setupPanes()
       Object.defineProperty(panes.pB, 'dir', { value: '/here', configurable: 1 })
       // DirCommon.current reads the entry under point; this is the mock the
       // dir-ops tests use.
       globalThis.document.elementFromPoint = () => ({ dataset: { path: '/here/mydir/',
                                                                  name: 'mydir',
                                                                  type: 'd' } })
       before = Pane.current().buf
       DirOps.chmod()
       // Either shape counts as "the prompt opened": the fixed one nests the
       // prompt in the pane, the base one replaces the buffer with the float.
       await waitFor(prompted, 3000)
       await wait(100)

       p = Pane.current()
       after = nestOf(p)
       float = Area.getByName(Win.current(), 'bred-float')
       w = after.container

       equal(p.buf == before, true,
             'the pane kept its buffer: the prompt was ' + p.buf.name)
       equal(float ? 1 : 0, 0, 'the prompt went to a float area')
       equal(w ? 1 : 0, 1, 'the prompt has no nested container')
       equal(w && w.classList.contains('retracted') ? 1 : 0, 0,
             'the nested container is still retracted')
       equal(after.promptView?.ed ? 1 : 0, 1,
             'the prompt buffer is not a view nested in the pane')

       Cmd.run('cancel', after.nest.promptBuf)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
