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

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
