import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Win from '../js/win.mjs'
import { setupPanes, waitFor, wait } from './pane-helpers.mjs'

// The rule test/prompt-nest.mjs states, applied to the spell extension: a prompt
// that asks for one string and has nothing to show under it nests in the pane and
// leaves the buffer alone. `spell check word` asks for a word and has nothing to
// put under the line, so it belongs in the pane; the float it used took the
// buffer you were checking and put the question in its place.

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

let fetchBefore, wasmBefore, tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The extension loads its dictionary from local files; this test is about where
// the question is drawn, not the dictionary, so the load is stubbed out. The
// real fetch is put back before the next file runs. The wasm bundle only exports
// itself to `window` when it is loaded as a classic script, so a Node import
// leaves the global the extension reads unset; a stub class is enough because
// the dictionary never loads here.
fetchBefore = globalThis.fetch
wasmBefore = globalThis['spellchecker-wasm']

test('nest', 'spell check word asks in the pane instead of replacing its buffer',
     async () => {
       let Spell

       setupPanes()
       globalThis.fetch = () => new Promise(() => {})
       globalThis['spellchecker-wasm'] = { SpellcheckerWasm: class {} }
       Spell = await import('../ext/spell/spell.mjs')
       try {
         let after, before

         Spell.init()
         before = Pane.current().buf
         Cmd.run('spell check word', before)
         after = await expectNested(before)

         Cmd.run('cancel', after.nest.promptBuf)
       }
       finally {
         Spell.free()
         globalThis.fetch = fetchBefore
         globalThis['spellchecker-wasm'] = wasmBefore
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
