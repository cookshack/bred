import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Query from '../ext/query/query.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// Cmd.add('llm') asks for a string in a prompt and then hands it to
// Shell.spawn1('llm', [ model, prompt ], ...), where `prompt` is the module's
// own `prompt(type, model)` function rather than the `message` the prompt
// answered. So the spawned llm receives a function as its prompt argument and
// the buffer's header line prints that function's source instead of the text
// the reader typed.
//
// The pin submits the real command through its nested prompt and reads the
// argument list Shell hands to Tron, so it fails on the wrong binding rather
// than on a name or a source spelling.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function ensureInit
() {
  if (Cmd.get('llm') == undefined)
    Query.init()
}

test('llm', 'sends the typed prompt to llm and prints it in the header',
     async () => {
       let answers, buf, calls, p, promptBuf, text, view

       setupPanes()
       ensureInit()
       calls = []
       globalThis.tron.cmd = async (name, args) => {
                               if (name == 'shell.run') {
                                 calls.push(args)
                                 return args[0]
                               }
                               return { err: 0, ch: 0 }
                             }

       Cmd.run('llm')
       await waitFor(() => Pane.current()?.buf?.vars('prompt')?.nest?.promptBuf, 3000)
       p = Pane.current()
       promptBuf = p.buf.vars('prompt').nest.promptBuf
       view = (p.view.nestedViews || []).find(nv => nv.buf == promptBuf)
       await waitFor(() => view?.ready, 3000)
       promptBuf.append('hi there')
       await wait(50)
       Cmd.run('submit', promptBuf)
       await waitFor(() => calls.length, 3000)
       answers = calls[0][3]
       equal(typeof answers[1], 'string', 'llm received a ' + typeof answers[1] + ' as its prompt')
       equal(answers[1], 'hi there', 'the llm command did not pass the typed prompt')
       buf = Buf.find(b => b.name.startsWith('SC: llm'))
       equal(buf ? 1 : 0, 1, 'llm opened a shell buffer')
       text = buf.views?.[0]?.ed?.state?.doc?.toString() || ''
       equal(text.includes('hi there'), true, 'the output header did not show the typed prompt')
       equal(text.includes('function prompt'), false,
             'the output header printed the prompt function instead of the typed text')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
