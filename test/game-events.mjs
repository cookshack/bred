import { equal } from 'node:assert/strict'
import { Window } from 'happy-dom'
import * as Cmd from '../js/cmd.mjs'
import * as Pane from '../js/Pane.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// Both bundled web components dispatch bare `game-won` and `game-lost` events
// on their element (`new Event('game-won')` in the lib). The extensions listened
// for prefixed names (`minesweeper:game-won`, `2048:game-won`), which nothing
// ever dispatches, so the restart button stayed 🙂 no matter how the game ended.
//
// The modules are imported in `before` because the bundled components read
// `document` and `CSSStyleSheet` while they evaluate.

let Game2048, Minesweeper, saved

function installDom
() {
  let keys, window

  window = new Window()
  saved = { values: {}, added: [] }
  Object.getOwnPropertyNames(window).forEach(key => {
                                               try {
                                                 if (globalThis[key] == undefined) {
                                                   globalThis[key] = window[key]
                                                   saved.added.push(key)
                                                 }
                                               }
                                               catch {
                                               }
                                             })
  keys = [ 'window', 'document', 'customElements' ]
  keys.forEach(key => {
                 saved.values[key] = globalThis[key]
                 globalThis[key] = window[key]
               })
}

function stripDom
() {
  saved.added.forEach(key => delete globalThis[key])
  Object.entries(saved.values).forEach(([ key, val ]) => {
                                         if (val == undefined)
                                           delete globalThis[key]
                                         else
                                           globalThis[key] = val
                                       })
}

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function openGame
(init, command, modeKey) {
  let area, p

  setupPanes()
  area = globalThis.bredWin.areas[0]
  if (area.el.parentNode == null)
    globalThis.document.body.appendChild(area.el)
  init()
  p = Pane.current()
  Cmd.run(command)
  return waitFor(() => p.buf?.mode.key == modeKey)
}

async function checkRestart
(init, command, modeKey, elementId, restartId) {
  let el, restart

  await openGame(init, command, modeKey)
  await waitFor(() => globalThis.document.getElementById(restartId))
  el = globalThis.document.getElementById(elementId)
  restart = globalThis.document.getElementById(restartId)
  equal(restart.innerHTML, '🙂', 'the game starts with the neutral face')
  el.dispatchEvent(new globalThis.Event('game-won'))
  equal(restart.innerHTML, '😎', 'winning sets the sunglasses face')
  el.dispatchEvent(new globalThis.Event('game-lost'))
  equal(restart.innerHTML, '😑', 'losing sets the flat face')
}

test('game-events', 'minesweeper reacts to the event its component dispatches',
     () => checkRestart(Minesweeper.init, 'minesweeper', 'minesweeper', 'minesweeper', 'minesweeper-restart'))

test('game-events', '2048 reacts to the event its component dispatches',
     () => checkRestart(Game2048.init, '2048', '2048', 'two048', 'two048-restart'))

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => {
                                                             globalThis.before(async () => {
                                                                                 installDom()
                                                                                 Minesweeper = await import('../ext/minesweeper/minesweeper.mjs')
                                                                                 Game2048 = await import('../ext/2048/2048.mjs')
                                                                               })
                                                             globalThis.afterEach(() => {
                                                                                    Minesweeper.free()
                                                                                    Game2048.free()
                                                                                  })
                                                             globalThis.after(() => stripDom())
                                                             group[1].forEach(t => globalThis.it(t.name,
                                                                                                 t.cb))
                                                           }))
