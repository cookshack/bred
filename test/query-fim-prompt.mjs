import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Query from '../ext/query/query.mjs'
import Ollama from '../ext/query/lib/ollama.js'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

// Cmd.add('fim') asks for a description of what should be inserted, then calls
// fim(p.dir, p.view) without it. Inside fim, gen() passes the outer
// `prompt(type, model)` function as its prompt field, so Ollama receives a
// function instead of the typed description and the buffer prefix fim used to
// build. The pin submits the real command through its nested prompt and reads
// the request Ollama.generate is handed.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

async function* emptyStream
() {
  yield { response: '' }
}

test('fim', 'sends the typed description and buffer prefix to Ollama',
     async () => {
       let buf, calls, original, p, view

       setupPanes()
       if (Cmd.get('fim') == undefined)
         Query.init()

       p = Pane.current()
       buf = fileBuf('fim.txt')
       await setBuf(p, buf)
       await waitFor(() => buf.views.some(v => v.ready && v.ed), 3000)
       view = buf.views.find(v => v.ready && v.ed)
       view.insert('const a = 1\n')
       view.bep = view.ed.state.doc.length
       await wait(50)

       calls = []
       original = Ollama.generate
       Ollama.generate = async spec => {
                           calls.push(spec)
                           return emptyStream()
                         }

       try {
         let promptBuf, promptView

         Cmd.run('fim')
         await waitFor(() => Pane.current()?.buf?.vars('prompt')?.nest?.promptBuf, 3000)
         p = Pane.current()
         promptBuf = p.buf.vars('prompt').nest.promptBuf
         promptView = (p.view.nestedViews || []).find(nv => nv.buf == promptBuf)
         await waitFor(() => promptView?.ready, 3000)
         promptBuf.append('insert a greeting')
         await wait(50)
         Cmd.run('submit', promptBuf)
         await waitFor(() => calls.length, 3000)
         equal(typeof calls[0].prompt, 'string',
               'fim sent a ' + typeof calls[0].prompt + ' as the prompt')
         equal(calls[0].prompt.includes('insert a greeting'), true,
               'Ollama did not receive the typed description')
         equal(calls[0].prompt.includes('const a = 1'), true,
               'Ollama did not receive the buffer prefix')
       }
       finally {
         Ollama.generate = original
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
