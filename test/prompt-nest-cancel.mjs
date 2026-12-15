import { equal } from 'node:assert/strict'

import * as Em from '../js/Em.mjs'
import * as Hist from '../js/hist.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// A nested prompt reuses one prompt buffer per parent buffer. Submit clears it
// (`promptBuf.clear()`), but cancel only retracts the nested container and
// clears the suggestion list, so the text typed into a cancelled prompt stayed
// in that reused buffer and came back the next time any prompt nested in the
// same parent -- Make Dir after an abandoned Make Dir, for instance.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function press
(view, key, code) {
  Em.handle({ mouse: 0,
              buf: view.buf,
              e: { key,
                   code,
                   ctrlKey: 0,
                   altKey: 0,
                   preventDefault: () => {} } },
            view)
}

async function openNested
(cb) {
  let p, parent, promptBuf, view

  p = Pane.current()
  parent = p.buf
  Prompt.ask({ nest: 1, text: 'Probe:', hist }, cb || (() => {}))
  await waitFor(() => parent.vars('prompt')?.nest?.promptBuf, 3000)
  promptBuf = parent.vars('prompt').nest.promptBuf
  view = (p.view.nestedViews || []).find(nv => nv.buf == promptBuf)
  await waitFor(() => view?.ready, 3000)
  return { parent, promptBuf, view }
}

let hist

test('nested prompt', 'cancelling clears the text before the prompt is reopened',
     async () => {
       let first, second

       setupPanes()
       Em.replace()
       hist = Hist.make('test-nested-cancel', 1)

       first = await openNested()
       first.promptBuf.append('stale text')
       await wait(50)
       press(first.view, 'Escape', 'Escape')
       await wait(50)

       second = await openNested()
       equal(second.promptBuf.text(), '',
             'the reopened prompt kept the cancelled text')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
