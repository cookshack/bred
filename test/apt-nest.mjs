import { equal } from 'node:assert/strict'

import * as Apt from '../js/apt.mjs'
import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Win from '../js/win.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// `apt search` asks for one string and has nothing to show under the line, so
// the rule every other single-string prompt already follows applies: it nests
// in the pane. js/apt.mjs called `Prompt.ask` with no nest, so the prompt
// opened as a float in the `bred-float` area and the pane's buffer became
// `Prompt2` -- the apt search results you were reading disappeared behind the
// question, and the same is true of any buffer you run it from. The marked-file
// dir-ops prompts show a file list through `under` and stay floats for it;
// this one has no list.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// Either shape counts as "the prompt opened": the fixed one nests the prompt
// in the pane, the base one replaces the buffer with a float.
function prompted
() {
  let p, vars

  p = Pane.current()
  vars = p.buf.vars('prompt')
  return (vars.nest && vars.nest.promptBuf) ? 1 : (vars.run ? 1 : 0)
}

test('nest', 'apt search asks in the pane instead of replacing its buffer',
     async () => {
       let after, before, float, p, w

       setupPanes()
       Apt.init()
       before = Pane.current().buf
       Cmd.run('apt search')
       await waitFor(prompted, 3000)
       await wait(100)

       p = Pane.current()
       after = p.buf.vars('prompt').nest
       float = Area.getByName(Win.current(), 'bred-float')
       w = p.view?.ele?.querySelector('.bred-prompt-ask-nest-w')

       equal(p.buf == before, true,
             'the pane kept its buffer: the prompt was ' + p.buf.name)
       equal(float ? 1 : 0, 0, 'the prompt went to a float area')
       equal(w ? 1 : 0, 1, 'the prompt has no nested container')
       equal(after?.promptBuf?.views?.some(v => v.ed) ? 1 : 0, 1,
             'the prompt buffer is not an editor view nested in the pane')

       Cmd.run('cancel', after.promptBuf)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
