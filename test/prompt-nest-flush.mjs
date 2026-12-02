import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Win from '../js/win.mjs'
import { fileBuf, setBuf, setupPanes, waitFor, wait } from './pane-helpers.mjs'

// Flush lines asks for a string the way every other single-string prompt does:
// with nothing to show under the line. A float prompt in the `bred-float` area
// takes the pane's buffer, so the text the command is about to filter
// disappeared behind the question -- and the whole point of typing `drop` is to
// watch which lines go. The prompts with an `under` element (dir-ops' marked
// copy/rename/chmod lists their files) stay in the float for it; the ones that
// ask for one string nest in the pane and leave the buffer alone. `goto line`
// in the same module already nests, and so do Make Dir, single-entry
// Chmod/Copy/Rename/Link and JS Expr.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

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

test('nest', 'flush lines asks in the pane instead of replacing its buffer',
     async () => {
       let after, before, float, p, panes, w

       panes = setupPanes()
       await setBuf(panes.pB, fileBuf('a.txt'))
       await wait(200)
       before = Pane.current().buf
       Cmd.run('flush lines', before)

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
