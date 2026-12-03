import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Prompt from '../js/prompt.mjs'
import { setupPanes, wait } from './pane-helpers.mjs'

// The float prompt's event map decides which keys reach a running prompt, so
// these tests drive the real dispatch rather than calling the command.
//
// `Prompt.choose` opens a list, not a yes/no question, but its map was a copy
// of the yes/no one: `chooseEm.on('y', 'yes')`, `n`, and `c` reached
// `close yes/no`. The yes/no commands run the module-level `ynCb` left by the
// previous `Prompt.yn`, and nothing cleared it after it answered, so one stray
// `y` at a model chooser re-ran the last confirm's action while the chooser
// closed having chosen nothing -- a second "delete" for one reflex keypress.
// A chooser has no yes/no answer, and a callback that has fired is no longer
// pending.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// bred.mjs registers this; tests don't load it
Cmd.add('close demand', () => Prompt.close())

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

// A float prompt has no pane of its own, so its keys are handed to the view the
// prompt was opened from, which is what the app does.
async function confirmThenChoose
() {
  let answers, choices, view

  view = setupPanes().pB.view
  answers = []
  choices = []
  Prompt.yn('Delete everything?', {}, yes => answers.push(yes))
  await wait(50)
  press(view, 'y', 'KeyY')
  await wait(50)
  Prompt.choose('Pick a model', [ 'a', 'b' ], {}, choice => choices.push(choice))
  await wait(50)
  return { answers, choices, view }
}

test('prompt choose', 'y does not answer the previous yes/no prompt',
     async () => {
       let answers, choices, view

       ({ answers, choices, view } = await confirmThenChoose())
       equal(answers.length, 1, 'y answered the yes/no prompt once')
       press(view, 'y', 'KeyY')
       await wait(50)
       equal(answers.length, 1, 'y at the chooser did not answer the earlier yes/no prompt')
       equal(choices.length, 0, 'y at the chooser chose nothing')
       press(view, 'c', 'KeyC')
       await wait(50)
     })

test('prompt choose', 'n does not answer the previous yes/no prompt',
     async () => {
       let answers, choices, view

       ({ answers, choices, view } = await confirmThenChoose())
       press(view, 'n', 'KeyN')
       await wait(50)
       equal(answers.length, 1, 'n at the chooser did not answer the earlier yes/no prompt')
       equal(choices.length, 0, 'n at the chooser chose nothing')
       press(view, 'c', 'KeyC')
       await wait(50)
     })

test('prompt choose', 'y and n choose nothing and c cancels the chooser',
     async () => {
       let choices, view

       view = setupPanes().pB.view
       choices = []
       Prompt.choose('Pick a model', [ 'a', 'b' ], {}, choice => choices.push(choice))
       await wait(50)
       press(view, 'y', 'KeyY')
       await wait(50)
       press(view, 'n', 'KeyN')
       await wait(50)
       equal(choices.length, 0, 'y or n chose nothing')
       press(view, 'c', 'KeyC')
       await wait(50)
       equal(choices.length, 0, 'c cancelled instead of choosing')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
