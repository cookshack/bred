import { deepEqual, equal } from 'node:assert/strict'
import Path from 'node:path'
import Url from 'node:url'

import * as Cmd from '../js/cmd.mjs'
import * as Ext from '../js/ext.mjs'
import * as Place from '../js/place.mjs'
import * as Mess from '../js/mess.mjs'

// An extension whose `init()` throws did NOT load: the module imported, but
// half of it never ran. The load path registered it anyway, before calling
// `init`, so `Ext.get` answered with a broken module and `unload` could never
// take it out properly. The throw escaped the import's success handler too, so
// the reason reached the window as an unhandled rejection and the caller's
// "loaded, carry on" callback never ran (bred's assist hook is one of those
// callers).
//
// The rule the fixtures pin: a failed `init` leaves the registry as it found
// it, takes back the commands the partial init added, does not call the load
// callback, and says why. The fixtures are test/fixtures/ext-bad; `bad` adds a
// command and throws, `good` adds one and returns.

let tests, _shared, dir

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function cede
(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// The dynamic import resolves on its own turn, so wait for the fixture's flag
// and then let the rejection-and-rollback turn finish. Bounded, so a load that
// never runs fails the assertions instead of hanging the file.
async function waitFor
(pred) {
  let i

  for (i = 0; i < 200; i++) {
    if (pred())
      return
    await cede(5)
  }
}

// Tron is the preload bridge. A load only uses it to probe for the extension's
// stylesheet (`file.exists`), which this answers by never replying -- the same
// as finding no file. Installed inside a test and restored after, so the file
// does not change the bridge under tests that load after it.
function fakeTron
() {
  return { cmd: () => Promise.resolve('ch-ext-load'),
           receive: () => {},
           on: () => () => {},
           send: () => {},
           acmd: () => Promise.resolve({}) }
}

function yells
() {
  return Mess.messages().filter(m => m.type == 'yell').map(m => m.text)
}

// A `log` line from this module, as text: the type js/about.mjs draws in the
// Messages buffer and that ch259 cleared from js/bred.mjs and js/ed.mjs. A
// successful load must add none, the same rule the start's own log follows.
function logs
() {
  return Mess.messages()
    .filter(m => m.type == 'log' && String(m.file).endsWith('js/ext.mjs'))
    .map(m => m.text)
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} } }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {}, types: {} }
globalThis.bred = { _shared: () => _shared }

// `Ext.init` would also register a mode, two commands and a key binding, and
// `Cmd.init`/`Em.init` would wipe whatever another test file registered at load
// (one mocha process, all files loaded before any test). The fixtures call
// `Cmd.add`, so initialise that registry only if nothing else has.
if (Cmd.hist == undefined)
  Cmd.init()
// The fixture's init adds a place, and `Place`'s list is a module-level `let` that
// is undefined until `Place.init` -- which `start2` calls in the app. Initialise it
// only when nothing else has (the same rule as `Cmd.init` above).
Place.init()
Ext._internals.reset()

dir = Path.join(Path.dirname(Url.fileURLToPath(import.meta.url)), 'fixtures', 'ext-bad') + '/'

test('load', 'a failed init is not loaded, is reported, and its commands are taken back',
     async () => {
       let called, onLoad, onRejection, prev, rejections

       called = 0
       rejections = []
       onLoad = () => called++
       onRejection = err => rejections.push(err)
       prev = globalThis.tron
       globalThis.tron = fakeTron()
       // Without this the base code's failure is an unhandled rejection, which
       // would end the whole run instead of failing this one test. The test
       // asserts the list is empty, so handling it here hides nothing.
       process.on('unhandledRejection', onRejection)
       try {
         Ext.load(dir, 'bad', onLoad)
         await waitFor(() => globalThis.__extBadInit == 1)
         await cede(30)
       }
       finally {
         process.removeListener('unhandledRejection', onRejection)
         globalThis.tron = prev
       }

       equal(Ext.get('bad'), undefined,
             'a module whose init threw is not a loaded extension')
       equal(Cmd.get('bad ext command'), undefined,
             'the command its partial init added is taken back')
       equal(called, 0,
             'the load callback is the "loaded, carry on" signal and does not run')

       equal(yells().some(text => text.includes('bad')), true,
             'the failure is reported to the user')
       equal(yells().some(text => text.includes('boom: init failed')), true,
             'the report carries the reason init gave')
       deepEqual(rejections, [],
                 'the failure is handled, not an unhandled rejection')
     })

// `ext/init` is loaded by name like any other extension (`js/bred.mjs`'s
// `loadInit`), so the fixture for it is one whose `init` makes a binding, a place
// and a command -- the three things a personal init does -- and whose `free`
// takes the first two back. `Cmd` is the loader's own rollback and is covered
// above; this is the part the registry cannot know about.
test('load', 'an init extension can take back the bindings and places it made',
     async () => {
       let called, onLoad, prev

       called = []
       onLoad = name => called.push(name)
       prev = globalThis.tron
       globalThis.tron = fakeTron()
       try {
         // `Ext.load` takes the directory the extension sits in, then the name.
         Ext.load(Path.join(Path.dirname(Url.fileURLToPath(import.meta.url)), 'fixtures') + '/',
                  'init', onLoad)
         await waitFor(() => globalThis.__extInitDone == 1)
         await cede(30)
       }
       finally {
         globalThis.tron = prev
       }

       equal(Ext.get('init') == undefined, false, 'the extension is registered')
       equal(Cmd.get('init ext command') == undefined, false, 'its command exists')
       equal(Place.map(p => p.name).includes('init-place'), true, 'its place exists')
       equal(called.join(','), 'init', 'its load callback ran')
       equal(globalThis.__extInitFreed, undefined, 'and it is not freed while it is loaded')

       Ext._internals.unload('init')
       equal(Cmd.get('init ext command'), undefined,
             'the command owner took its command back without `free` naming it')
       equal(globalThis.__extInitFreed, 1, 'free() ran')
       equal(Place.map(p => p.name).includes('init-place'), false, 'and the place is gone')
     })

test('load', 'a good init still registers, keeps its command, and calls the callback',
     async () => {
       let called, onLoad, prev

       called = []
       onLoad = name => called.push(name)
       prev = globalThis.tron
       globalThis.tron = fakeTron()
       try {
         Ext.load(dir, 'good', onLoad)
         await waitFor(() => globalThis.__extGoodInit == 1)
         await cede(30)
       }
       finally {
         globalThis.tron = prev
       }

       equal(typeof Ext.get('good')?.init, 'function',
             'the extension that loaded is registered')
       equal(Boolean(Cmd.get('good ext command')), true,
             'the command its init added stays')
       deepEqual(called, [ 'good' ],
                 'the load callback runs with the extension name')
     })

// The clobbered log lines: `Ext.load` printed 'Loading extension <name> JS...'
// before the import and 'Loading extension <name> JS... done' after `init`, both
// through `Mess.log`, so a boot with the 25 extensions this checkout has added
// 50 informational lines to the buffer the user opens when something is wrong.
// A successful load is not news: the start is the ordinary path, and the
// yells already report the one case that is not.
test('load', 'a successful load writes no log line',
     async () => {
       let beforeLogs, prev

       prev = globalThis.tron
       globalThis.tron = fakeTron()
       beforeLogs = logs().length
       try {
         Ext.load(dir, 'good', () => {})
         await waitFor(() => globalThis.__extGoodInit == 1)
         await cede(30)
       }
       finally {
         globalThis.tron = prev
       }

       // Without this the load could have failed to run at all and passed.
       equal(typeof Ext.get('good')?.init, 'function',
             'the fixture did not load, so the log proves nothing')
       // Only the lines this load wrote: an earlier test in this file loads a
       // fixture too, and its debris would still be in the log.
       equal(logs().length - beforeLogs, 0,
             'a load wrote: ' + logs().slice(beforeLogs).join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
