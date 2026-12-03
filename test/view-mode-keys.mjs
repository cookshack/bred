import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Mode from '../js/mode.mjs'
import * as ViewMode from '../js/view-mode.mjs'

// The View minor mode is added to every div buffer -- About, Welcome, Messages,
// the dir listing, a man page, a VC log -- and it binds the four arrow keys.
// `Em.look` resolves a key against the minor maps first, so a binding here
// shadows the Div major mode's own arrows (js/bred.mjs's `initDivMode`).
//
// Two of the four named `forward character`/`backward character`, and nothing
// registers those names on a div buffer: `ext/hex/hex.mjs` adds both on its own
// Hex mode, and that is the only place they exist. So ArrowRight/ArrowLeft
// resolved to a command `Cmd.get` cannot find, `Cmd.run` only warned
// ('run missing: Forward Character') and the point did not move -- and the
// shadowing took the correct Div binding with it, since the minor map is asked
// first. The names the rest of the app uses for the same motion are `forward`
// and `backward` (js/bred.mjs for div views, js/ed.mjs for editors), so the
// arrows have to name those.
//
// The pin is the lookup, not a grep: it drives the real View map through
// `Em.look` with the stack a div buffer builds, and asserts the command each
// key lands on is one the app registers.

let tests, buf

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function press
(key) {
  return { e: { key,
                code: key,
                ctrlKey: 0,
                altKey: 0,
                shiftKey: 0,
                preventDefault: () => {} },
           mouse: 0 }
}

// The command `key` resolves to for a buffer carrying the View minor mode on
// top of Div, following the same stack `Em.handle` uses.
function lookTo
(key) {
  let found

  Em.look([ press(key) ], Em.mainGetActive(buf), buf, (map, to) => {
                                                        found = to
                                                      })
  return found
}

function registered
(name) {
  return Cmd.get(name, buf) ? 1 : 0
}

function emReady
() {
  try {
    return Em.get('Global') ? 1 : 0
  }
  catch {
    return 0
  }
}

// The suite loads files into one process, so nothing may be done here that a
// peer test file would miss: `Em.init()` and `Cmd.init()` replace the shared
// registries (the hazard ch129 recorded for test/clock-timer.mjs, and the reason
// test/em.mjs re-binds its root before each test instead of once at load), and
// creating a `bred` shared or a bare `opt` would leave a co-loaded pane suite
// holding this file's stub instead of its own. Everything a lone run needs is
// therefore built here, before each test, and only where it is missing.
function prepare
() {
  function missing
  () {
    let shared

    shared = { opt: { values: {},
                      types: {},
                      onSets: {},
                      onSetAlls: [],
                      onSetBufs: {},
                      onSetBufAlls: [] } }
    return { _shared: () => shared }
  }

  function stub
  (names) {
    names.forEach(name => {
                    if (Cmd.get(name) == undefined)
                      Cmd.add(name, () => {})
                  })
  }

  if (globalThis.document == undefined)
    globalThis.document = { dispatchEvent: () => {},
                            documentElement: { style: {} } }
  if (globalThis.Element == undefined)
    globalThis.Element = class Element {}
  if (globalThis.HTMLDocument == undefined)
    globalThis.HTMLDocument = class HTMLDocument {}
  if (globalThis.bred == undefined)
    globalThis.bred = missing()

  if (Cmd.hist == undefined)
    Cmd.init()
  if (emReady() == 0)
    Em.init()

  Mode.getOrAdd('div')
  // Harmless when the map is already there -- every key is written to the same
  // place -- and what puts the View map back after a peer's `Em.init()`.
  ViewMode.init()

  // The commands the arrows name, added where js/bred.mjs adds them: with no
  // mode, so every buffer reaches them. `forward character` and `backward
  // character` are deliberately absent -- they are Hex's, on Hex's own mode, and
  // a div buffer cannot see them. A co-loaded suite has the real ones, and
  // overwriting them with a no-op would change what a peer test sees.
  stub([ 'forward', 'backward', 'previous line', 'next line' ])

  buf = { name: 'View Mode Pins',
          mode: Mode.get('div'),
          minors: [ Mode.get('view') ] }
}

tests = {}

test('view keys', 'every arrow View mode binds resolves to a registered command',
     () => {
       prepare()
       ;[ 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown' ].forEach(key => {
                                                                        let msg, name

                                                                        name = lookTo(key)
                                                                        msg = key + ' resolves to ' + JSON.stringify(name) + ', not a command a div buffer can run'
                                                                        equal(registered(name), 1, msg)
                                                                      })
     })

// Naming the commands keeps the pin honest about *which* motion each arrow
// asks for: any other registered name would pass the test above while changing
// what the key does.
test('view keys', 'the horizontal arrows ask for forward and backward',
     () => {
       prepare()
       equal(Cmd.canon(lookTo('ArrowRight')), 'Forward')
       equal(Cmd.canon(lookTo('ArrowLeft')), 'Backward')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
