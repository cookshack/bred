import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Hist from '../js/hist.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// The prompt-nesting sweep moved most prompts out of the float and into the
// pane, but it took only the history *commands* with them: `initNest` binds
// A-p/A-n and not the ArrowUp/ArrowDown that the float prompt (`initPrompt2`)
// binds, so Up in `flush lines`, `goto line`, `copy file`, `save as`, `js expr`,
// a commit message and the rest no longer recalls history. The two prompts are
// supposed to agree about those keys -- that is the contract
// test/prompt-history.mjs states -- and the nested one is the shape a user now
// meets everywhere.
//
// The pin drives the real dispatch on the nested view, not the command: an
// unbound ArrowUp still reaches the ed map as `previous line` and leaves a
// single-line prompt's text alone, which is exactly the symptom.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function press
(view, key, code, ctrl) {
  Em.handle({ mouse: 0,
              buf: view.buf,
              e: { key,
                   code,
                   ctrlKey: ctrl ? 1 : 0,
                   altKey: 0,
                   preventDefault: () => {} } },
            view)
}

// Open a nested prompt whose history holds `older`, put `typed` in it, and
// return the buffer and the nested view the keys are dispatched on.
async function nestedPrompt
(typed, cb) {
  let hist, p, promptBuf, view

  setupPanes()
  // A float demand replaces the whole active map (`Em.replace`), and a test
  // file that opens a chooser and leaves it open leaves the dispatcher pointing
  // at that chooser's map: test/prompt-log.mjs's `choose` case does exactly
  // that, and then no key reaches this prompt's mode. Put the main maps back
  // the way closing the demand does, so the pin is about this prompt's keys and
  // not about which test file ran before it.
  Em.replace()
  hist = Hist.make('test-nested-keys', 1)
  hist.add('older')
  Prompt.ask({ nest: 1,
               text: 'Probe:',
               hist },
             cb || (() => {}))
  await waitFor(() => Pane.current()?.buf?.vars('prompt')?.nest?.promptBuf, 3000)
  p = Pane.current()
  promptBuf = p.buf.vars('prompt').nest.promptBuf
  view = (p.view.nestedViews || []).find(nv => nv.buf == promptBuf)
  await waitFor(() => view?.ready, 3000)
  promptBuf.append(typed)
  await wait(50)
  return { promptBuf, view }
}

test('nested prompt', 'Up recalls the previous history entry',
     async () => {
       let promptBuf, view

       ({ promptBuf, view } = await nestedPrompt('typed'))
       press(view, 'ArrowUp', 'ArrowUp')
       await wait(100)
       equal(promptBuf.text(), 'older',
             'Up did not show the previous history entry')
       Cmd.run('cancel', promptBuf)
     })

test('nested prompt', 'Down goes forward through the history',
     async () => {
       let promptBuf, view

       ({ promptBuf, view } = await nestedPrompt('typed'))
       // Move onto the older entry through the command, so this pin is about
       // Down alone: an unbound Down leaves 'older' in place.
       Cmd.run('previous history item', promptBuf)
       await wait(50)
       press(view, 'ArrowDown', 'ArrowDown')
       await wait(100)
       equal(promptBuf.text(), 'typed', 'Down did not return to the typed line')
       Cmd.run('cancel', promptBuf)
     })

test('nested prompt', 'C-c C-c submits it like the float prompt',
     async () => {
       let got, promptBuf, view

       ({ promptBuf, view } = await nestedPrompt('typed', text => got = text))
       // `initPrompt2` binds C-c C-c to `ok`, the Emacs submit key, and the
       // nested prompt binds it nowhere: the two agree about Enter, the arrows,
       // A-p/A-n and C-n/C-p, so the same key has to submit both.
       press(view, 'c', 'KeyC', 1)
       press(view, 'c', 'KeyC', 1)
       await wait(100)
       equal(got, 'typed', 'C-c C-c did not submit the nested prompt')
       Cmd.run('cancel', promptBuf)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
