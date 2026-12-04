import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Menu from '../js/menu.mjs'
import * as Place from '../js/place.mjs'
import * as Samples from '../ext/samples/samples.mjs'
import { setupDom } from './dom-help.mjs'

// An extension adds menu entries from its `init()`, and `Ext.unload` takes an
// extension out by calling its `free()` and then `Cmd.removeOwned`. `Menu.add`
// (js/menu.mjs) appends the spec to the `Menu.make` spec and rebuilds, and
// `Menu.make` returned no remove, so a removed extension's rows stayed: the row
// was still drawn, the command it named was gone, and `fill` disabled it, which
// is a menu item that can only say "not available". Worse, removing and
// re-adding compounded -- each load appended another copy -- so one extension
// could leave a growing column of identical rows.
//
// `ext/samples` is the only extension that adds a menu entry, so this drives
// that module's own `init`/`free` rather than a copy of them: the test keeps
// working if the entry is renamed, and it fails if `free` stops taking the row
// back. The menu's own `spec` is what `build` draws, so that is what is read.
//
// The rule is one sentence: **every menu entry an extension adds is gone once
// that extension has been unloaded.**
//
// The fake window is put back after every case. `Win.current()` answers
// `globalThis.bredWin`, and a value left there is read by the next test file
// that runs in this process -- the trap `test/clock-timer.mjs` records one
// layer over, where re-initialising Cmd and Em wiped state later files had
// installed at load and 21 tests in other groups went red with nothing in them
// changed. `Cmd` is not re-initialised here for the same reason: `Cmd.init`
// clears the registry, so a later file's commands, registered at load, would be
// gone. `Cmd.add` overwrites by name, so adding the one command this needs is
// safe and leaves the rest of the registry alone.

let tests, savedWin, savedBred

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}
savedWin = undefined
savedBred = undefined

// `Cmd.add` writes into the registry `Cmd.init` allocates, so it has to exist
// before `ext/samples`'s `init` runs. Initialising it here, once at load, is
// what every other file in this process expects anyway: many register commands
// at load, and `Cmd.init` in a `beforeEach` is what `test/clock-timer.mjs`
// records as wiping them. `Cmd.add` overwrites by name, so this test's one
// command enters a live registry and leaves the rest of it alone.
Cmd.init()

// `Menu`'s API reaches the menu through `Win.current()`.
function freshWin
() {
  let win

  setupDom()
  Place.init()
  win = { menu: Menu.make({}) }
  globalThis.bredWin = win
  return win
}

function namedItems
(win, top) {
  let entry

  entry = win.menu.spec.find(s => s.name == top)
  return (entry.items || [])
    .filter(it => ((typeof it == 'string') == 0) && it.name)
    .map(it => it.name)
}

// What `Ext.unload` does for an extension: `free` first, then the registry.
function unload
(name) {
  Samples.free()
  Cmd.removeOwned(name)
}

function run
(cb) {
  savedWin = globalThis.bredWin
  savedBred = globalThis.bred
  globalThis.bred = globalThis.bred || { _shared: () => ({}) }
  try {
    cb(freshWin())
  }
  finally {
    globalThis.bredWin = savedWin
    globalThis.bred = savedBred
  }
}

test('menu', 'an entry an extension added is gone after the extension is unloaded',
     () => {
       run(win => {
             let before, after

             before = namedItems(win, 'Help')
             Samples.init()
             equal(namedItems(win, 'Help').includes('Language Samples'), true,
                   'the extension did not add its row; the test would prove nothing')
             unload('samples')
             after = namedItems(win, 'Help')
             equal(after.includes('Language Samples'), false,
                   'the row outlived the extension that added it: ' + after.join(', '))
             equal(after.length, before.length,
                   'the menu grew by a row the unload did not take back: ' + after.join(', '))
           })
     })

test('menu', 'unloading then re-adding does not duplicate the entry',
     () => {
       run(win => {
             let rows

             Samples.init()
             unload('samples')
             Samples.init()
             rows = namedItems(win, 'Help').filter(n => n == 'Language Samples')
             equal(rows.length, 1,
                   'the re-add left ' + rows.length + ' copies of the row')
           })
     })

test('menu', 'a removed entry no longer names a live command',
     () => {
       run(win => {
             Samples.init()
             equal(Boolean(Cmd.get('samples')), true, 'the fixture registered no command')
             unload('samples')
             equal(Boolean(Cmd.get('samples')), false, 'the command outlived the unload')
             equal(namedItems(win, 'Help').filter(n => n == 'Language Samples').length, 0,
                   'a row is left for a command that no longer exists')
           })
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
