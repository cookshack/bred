import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Hist from '../js/hist.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// Up and Down in a prompt move through the prompt history, and readline's
// contract is that the line being edited is kept: type `abc`, Up, Down and the
// prompt says `abc` again. The prompt's own keys called `hist.prev()` and
// `hist.next()` with no buffer and then wrote the item through the view, so
// `hist` never read the typed line into `current` -- its whole mechanism for
// restoring it. Down at the newest entry therefore emptied the prompt, and Down
// before any Up (where `next` answers null) cleared it outright.
//
// The nested prompt passes its buffer (`vars.nest.hist.prev(vars.nest.promptBuf)`)
// and does restore the line, so the two prompts disagreed about the same keys.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// Open a prompt whose history holds one older line, and return its buffer with
// `typed` in it.
async function promptWith
(typed) {
  let hist, p

  setupPanes()
  hist = Hist.make('test-prompt-history', 1)
  hist.add('older')
  Prompt.ask({ hist }, () => {})
  await waitFor(() => Pane.current()?.buf?.vars('prompt')?.hist, 3000)
  p = Pane.current()
  await waitFor(() => p.buf.views.length && p.buf.views[0].ready, 3000)
  p.buf.append(typed)
  await wait(50)
  return p.buf
}

test('prompt history', 'Down after Up restores the line that was being typed',
     async () => {
       let buf

       buf = await promptWith('typed')
       Cmd.run('previous history item', buf)
       await wait(50)
       equal(buf.text(), 'older', 'Up did not show the previous history item')
       Cmd.run('next history item', buf)
       await wait(50)
       equal(buf.text(), 'typed', 'Down lost the line that was being typed')
     })

test('prompt history', 'Down at the newest entry leaves the typed line alone',
     async () => {
       let buf

       buf = await promptWith('typed')
       Cmd.run('next history item', buf)
       await wait(50)
       equal(buf.text(), 'typed', 'Down cleared a line that was being typed')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
