import { equal } from 'node:assert/strict'

let Cmd, Dir, Em, tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

function delay
(ms) {
  return new Promise(r => setTimeout(r, ms))
}

// The renderer side of the bridge: `cmd` resolves with the channel main made for
// the request, `receive` collects the one-shot reply, `on` registers a listener
// and returns its off.
function fakeTron
() {
  let f

  f = { cmds: [],
        receives: [],
        ons: new Map(),
        offs: 0,
        next: 0 }
  f.tron = { cmd: (name, args) => {
                     f.cmds.push({ name, args })
                     return Promise.resolve('watchCh' + (f.next++))
                   },
             receive: (ch, cb) => f.receives.push({ ch, cb }),
             on: (ch, cb) => {
                   f.ons.set(ch, cb)
                   return () => {
                     f.offs++
                     f.ons.delete(ch)
                   }
                 } }
  return f
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} },
                        createElement: () => ({ style: {} }) }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {},
                               types: {},
                               onSets: {},
                               onSetAlls: [],
                               onSetBufs: {},
                               onSetBufAlls: [] }
globalThis.bred = { _shared: () => _shared }

Em = await import('../js/Em.mjs')
Em.init()
Cmd = await import('../js/cmd.mjs')
Cmd.init()
Dir = await import('../js/dir.mjs')
Dir.init()

tests = {}

// A fake tron whose watch reply can be held back, so the window between the
// request and main's answer is observable. `Tron.cmd1` answers on a timeout, so
// the reply always lands after the call returns; a real main answers from an
// IPC round trip, which is the same window.
function heldTron
() {
  let f

  f = fakeTron()
  f.held = []
  f.answer = (i, ch) => f.held[ i ](ch)
  f.tron.cmd = (name, args) => {
                 f.cmds.push({ name, args })
                 if (name == 'dir.watch')
                   return new Promise(resolve => f.held.push(resolve))
                 return Promise.resolve('otherCh' + f.cmds.length)
               }
  return f
}

// The renderer's off removes only its IPC listener. Nothing told main to close
// the `Fs.watch`, so every directory ever listed kept an inotify watch, and the
// channel it sent changes to, until the window closed.
test('watch', 'closing a directory buffer tells main which watch to close',
     async () => {
       let f, prev

       f = fakeTron()
       prev = globalThis.tron
       globalThis.tron = f.tron
       try {
         Dir.watch('/tmp/watched-dir')
         await delay(20)
         equal(f.cmds.length, 1, 'no watch was asked for')
         equal(f.cmds[0].name, 'dir.watch')

         Dir.stopWatching('/tmp/watched-dir')
         await delay(20)
         equal(f.offs, 1, 'the renderer listener survived the buffer')
         equal(f.cmds.length, 2, 'main was not told that the watch is no longer wanted')
         equal(f.cmds[1].name, 'dir.unwatch')
         equal(f.cmds[1].args[0], 'watchCh0', 'main was not told which watch to close')
       }
       finally {
         globalThis.tron = prev
       }
     })

// The record of a watch was written only in main's reply, so between the
// request and the answer `watching` said the directory was not watched. Both
// things that guard against are then lost in that window: a close finds no
// record to stop, and a second open sees no watch and asks for another.
//
// The close is the one ch87 fixed for the ordinary path -- the renderer's
// listener is installed by the reply, so a buffer closed before it lands is
// never unlistened and main's `Fs.watch` lives until the window closes, which
// is the inotify leak ch87 exists to remove. The second open is the same defect
// on the other side: main makes a second `Fs.watch` for a directory it is
// already watching, and `stopWatching` closes only the channel of the second.
test('watch', 'a close before main answers still stops the watch',
     async () => {
       let f, prev

       f = heldTron()
       prev = globalThis.tron
       globalThis.tron = f.tron
       try {
         Dir.watch('/tmp/held-dir')
         // One tick: the request is out, main has not answered.
         await delay(5)
         equal(f.cmds.length, 1, 'no watch was asked for')
         Dir.stopWatching('/tmp/held-dir')
         f.answer(0, 'heldCh0')
         await delay(20)

         equal(f.ons.size, 0, 'the reply installed a listener after the buffer closed')
         equal(f.cmds.some(c => (c.name == 'dir.unwatch') && (c.args[0] == 'heldCh0')), true,
               'main was never told to close the channel the late reply named: ' +
               JSON.stringify(f.cmds))
       }
       finally {
         globalThis.tron = prev
       }
     })

test('watch', 'two opens before main answers ask for one watch',
     async () => {
       let f, prev

       f = heldTron()
       prev = globalThis.tron
       globalThis.tron = f.tron
       try {
         Dir.watch('/tmp/held-dir2')
         Dir.watch('/tmp/held-dir2')
         await delay(5)
         equal(f.cmds.filter(c => c.name == 'dir.watch').length, 1,
               'the second open asked for a second watch: ' + JSON.stringify(f.cmds))
         f.answer(0, 'heldCh1')
         await delay(20)
         equal(f.offs, 0, 'a listener was dropped while the buffer is still open')
       }
       finally {
         globalThis.tron = prev
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
