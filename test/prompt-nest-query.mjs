import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Win from '../js/win.mjs'
import * as Query from '../ext/query/query.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// The query extension's prompts ask for one string and have nothing to show
// under the line, so the rule test/prompt-nest.mjs states applies to them too:
// nest in the pane and leave the buffer you were reading alone. They were the
// remaining module calling `Prompt.ask` with no nest, so `agent`, `chat`, `llm`,
// `llm insert`, `fim` and `google` all opened as a float in `bred-float` and
// replaced the pane's buffer with `Prompt2` while you typed the question.
//
// The pin drives `agent` and `google`: one from an ordinary buffer, one from the
// prompt's own `Query` shape, so a fix on one call site cannot pass for both.
// `go` is the last of them still opening as a float: it is the Web Search link
// on the Welcome page and the mini panel, and it asks for one string with only
// its suggestion list under the line, which the nested prompt supports, so it
// belongs in the pane for the same reason `google` does.

// Query.init builds its mini-panel icons, which need a document, so it has to
// run after setupPanes has installed the test DOM.
function ensureInit
() {
  if (Cmd.get('agent') == undefined)
    Query.init()
}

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

// Either shape counts as "the prompt opened": the fixed one nests the prompt in
// the pane, the base one replaces the buffer with the float.
async function expectNested
(before) {
  let after, float, p, w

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
  return after
}

test('nest', 'agent asks in the pane instead of replacing its buffer',
     async () => {
       let after, before

       setupPanes()
       ensureInit()
       before = Pane.current().buf
       Cmd.run('agent')
       after = await expectNested(before)

       Cmd.run('cancel', after.nest.promptBuf)
     })

test('nest', 'google asks in the pane instead of replacing its buffer',
     async () => {
       let after, before

       setupPanes()
       ensureInit()
       before = Pane.current().buf
       Cmd.run('google')
       after = await expectNested(before)

       Cmd.run('cancel', after.nest.promptBuf)
     })

test('nest', 'go asks in the pane instead of replacing its buffer',
     async () => {
       let after, before

       setupPanes()
       ensureInit()
       before = Pane.current().buf
       Cmd.run('go')
       after = await expectNested(before)

       Cmd.run('cancel', after.nest.promptBuf)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
