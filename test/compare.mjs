import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import { init as compareInit } from '../js/compare.mjs'
import { divCl } from '../js/dom.mjs'
import { init as switchInit } from '../js/switch.mjs'
import { fileBuf, setBuf, setupPanes, wait, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// 'compare buffers' opens the switch prompt for the buffer to diff against, so
// these drive the real prompt: type the name, press Enter. `Recent.get` parses
// the xbel with `DOMParser`, which happy-dom does not copy to the global, and
// `test/switch.mjs` stubs it for the same reason.
function stubParser
() {
  let saved

  saved = globalThis.DOMParser
  globalThis.DOMParser = class {
    parseFromString
    () {
      return { querySelectorAll: () => [] }
    }
  }
  return () => globalThis.DOMParser = saved
}

function isPrompt
() {
  return Pane.current()?.buf?.mode?.key == 'switch'
}

function selectedName
(p) {
  let sel

  sel = p.view.ele.querySelector('.switch-name.selected')
  return sel ? String(sel.textContent) : ''
}

function enter
() {
  let p

  p = Pane.current1()
  Em.handle({ mouse: 0,
              buf: p.buf,
              e: { key: 'Enter',
                   code: 'Enter',
                   ctrlKey: 0,
                   altKey: 0,
                   preventDefault: () => {} } },
            p.view)
}

// Type into the switch prompt and wait for the entry whose name starts the
// needle to be the selected one, so Enter picks it and not whatever was first.
async function pickNamed
(name) {
  let p

  await waitFor(isPrompt, 2000)
  await wait(200)
  p = Pane.current()
  p.buf.append(name)
  await waitFor(() => selectedName(p).startsWith(name), 2000)
  enter()
  await wait(200)
}

function compared
() {
  return Buf.getRing().filter(b => b.name.startsWith('Compare: '))
}

// The command guards the buffer it was run from and not the one the user picks,
// and `text()` answers '' for a buffer whose view has no editor: the diff then
// says the whole file was deleted, in a Compare buffer the user can read and act
// on. Every div buffer is one Enter away in the switch list -- Messages, About,
// Help, Dir -- so the refusal the first guard gives has to cover the picked
// buffer too.
test('compare', 'a buffer with no editor is refused, not diffed as an empty file',
     async () => {
       let restore

       restore = stubParser()
       try {
         let panes, p, a, msg, before, after

         panes = setupPanes()
         compareInit()
         switchInit()

         p = panes.pA
         a = fileBuf('a.txt')
         await setBuf(p, a)
         a.append('one\ntwo\n')

         // A Messages-shaped buffer: a div view and no editor.
         msg = Buf.add('Messages', 'div', divCl('messages-ww'), '/tmp')
         await setBuf(panes.pB, msg)
         panes.pA.focus()
         await wait(100)

         before = Mess.messages().length
         Cmd.run('compare buffers')
         await pickNamed('Messages')

         equal(compared().length, 0,
               'compare buffers made a Compare buffer against a buffer with no editor')
         after = Mess.messages().slice(before).map(m => m.text || '')
         equal(after.includes('Compare: not a text buffer'), true,
               'and it did not say why: ' + after.join(' | '))
       }
       finally {
         restore()
       }
     })

// The guard must not over-refuse: two editor buffers still compare, and the
// patch is the real diff between them.
test('compare', 'two editor buffers still compare',
     async () => {
       let restore

       restore = stubParser()
       try {
         let panes, p, a, b, patch

         panes = setupPanes()
         compareInit()
         switchInit()

         p = panes.pA
         a = fileBuf('a.txt')
         await setBuf(p, a)
         a.append('one\ntwo\n')

         b = fileBuf('b.txt')
         await setBuf(panes.pB, b)
         b.append('one\nthree\n')
         panes.pA.focus()
         await wait(100)

         Cmd.run('compare buffers')
         await pickNamed('b.txt')

         equal(compared().length, 1, 'a text buffer still compares')
         patch = compared()[0].text()
         equal(patch.includes('@@'), true, 'and the patch has a hunk')
         equal(patch.includes('-two'), true, 'with the old line removed')
         equal(patch.includes('+three'), true, 'and the new one added')
       }
       finally {
         restore()
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
