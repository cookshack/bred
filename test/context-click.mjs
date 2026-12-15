import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as View from '../js/view.mjs'
import * as Step from '../ext/step/step.mjs'
import { fileBuf, setBuf, setupPanes } from './pane-helpers.mjs'

// A context menu near the edge of the window is clamped to stay on screen:
// `win.lastContextClick` is where the user clicked, `win.lastContext` is where
// the menu was drawn. A menu-run command that needs the point under the click
// must read the click, not the clamped menu: the spell check and the step
// element pickers read `lastContext`, so near an edge they checked or inspected
// whatever sat under the menu instead -- and with only a click recorded they
// fell back to (0, 0).

let tests
let fetchBefore, wasmBefore

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

fetchBefore = globalThis.fetch
wasmBefore = globalThis['spellchecker-wasm']

tests = {}

test('spell', 'spell check word at click uses the click, not the clamped menu position',
     async () => {
       let f, panes, Spell

       panes = setupPanes()
       f = fileBuf('a.txt')
       await setBuf(panes.pB, f)
       globalThis.fetch = () => new Promise(() => {})
       globalThis['spellchecker-wasm'] = { SpellcheckerWasm: class {} }
       Spell = await import('../ext/spell/spell.mjs')
       try {
         let seen, view

         function goXY
         (x, y) {
           seen = { x, y }
         }

         panes.pB.focus()
         Spell.init()
         view = View.current()
         view.goXY = goXY
         globalThis.bredWin.lastContextClick = { x: 11, y: 22 }
         globalThis.bredWin.lastContext = { x: 11, y: 77 }

         Cmd.run('spell check word at click', f, 0, { mouse: 1, e: { button: 0 } })

         equal(seen?.x, 11, 'x must come from the click')
         equal(seen?.y, 22, 'y must come from the click, not the menu')
       }
       finally {
         Spell.free()
         globalThis.fetch = fetchBefore
         globalThis['spellchecker-wasm'] = wasmBefore
       }
     })

test('step', 'a step menu command uses the click, not the clamped menu position',
     () => {
       let panes

       panes = setupPanes()
       panes.pB.focus()
       Step.init()
       try {
         let seen

         function pick
         (x, y) {
           seen = { x, y }
           return null
         }

         globalThis.document.elementFromPoint = pick
         globalThis.bredWin.lastContextClick = { x: 11, y: 22 }
         globalThis.bredWin.lastContext = { x: 11, y: 77 }

         Cmd.run('Dom Right', 0, 0, { mouse: 1, e: { button: 0 } })

         equal(seen?.x, 11, 'x must come from the click')
         equal(seen?.y, 22, 'y must come from the click, not the menu')
       }
       finally {
         Step.free()
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
