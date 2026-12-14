import { equal } from 'node:assert/strict'
import Fs from 'node:fs'
import Os from 'node:os'
import Path from 'node:path'

import * as MainFile from '../js/main-file.mjs'
import * as Mess from '../js/mess.mjs'
import * as Watch from '../js/wode-watch.mjs'

// The watch a buffer opens on its file must die with the buffer. It used to
// outlive it on both sides: the renderer removed its listener and told main
// nothing, and main had no channel to close one with, so every file ever opened
// kept an inotify watch that sent changes on a dead channel until
// `max_user_watches` ran out. These tests pin the two ends of that: the message
// the renderer sends when its last user goes, and the close it lands on.
//
// `wode-watch` runs against a fake `tron`, as test/hist.mjs does: the point is
// which calls it makes and in what order, and no ipc is needed to see that.

let tests

tests = {}

function test
(group, name, cb, opts) {
  tests[ group ] = tests[ group ] || []
  tests[ group ].push({ name,
                        cb,
                        needsWatch: opts && opts.needsWatch })
}

function tick
(ms) {
  return new Promise(r => setTimeout(r, ms || 20))
}

async function until
(cb, ms) {
  let start

  start = Date.now()
  while ((Date.now() - start) < (ms || 4000)) {
    if (cb())
      return 1
    await tick(20)
  }
  return cb() ? 1 : 0
}

// A live watch needs an inotify instance, and the container's budget is shared
// with every other process in it (128 by default on this machine). When it is
// spent, `Fs.watch` throws EMFILE -- or ENOSPC for the watch-descriptor budget
// -- before any bred code runs. That is the environment failing, not the tree:
// failing the test reddens every lane's suite and every commit for a reason no
// change to bred can fix. The watch tests skip instead, once, with the code in
// the log so a skipped run says why it skipped.
//
// Probed lazily rather than at load: a suite that never touches a real watch
// should not spend an instance, and the answer is cached because the budget does
// not come back while the suite runs.
let watchSpent

function noInotify
() {
  if (watchSpent == undefined) {
    let w

    try {
      w = Fs.watch(Os.tmpdir(), () => {})
      watchSpent = ''
    }
    catch (e) {
      watchSpent = ((e.code == 'EMFILE') || (e.code == 'ENOSPC')) ? e.code : ''
    }
    if (w)
      w.close()
    if (watchSpent.length > 0)
      console.warn('inotify is spent (' + watchSpent + '); the watch tests are skipped')
  }
  return watchSpent.length > 0 ? watchSpent : 0
}

// A `tron` that records what was asked of it and answers `file.watch` with a
// channel name, the way `wrapOn` answers with the request's own channel.
function fakeTron
() {
  let tron, calls, offs, handlers, reply

  calls = []
  offs = []
  handlers = []
  reply = { ch: 'onCmd1' }
  tron = { cmd
           (name, args) {
             calls.push({ name, args })
             if (reply.err)
               return Promise.reject(reply.err)
             return Promise.resolve(name == 'file.watch' ? reply.ch : 'onCmd9')
           },
           acmd
           () {
             return Promise.resolve({})
           },
           receive
           () {
           },
           send
           () {
           },
           on
           (ch, cb) {
             handlers.push({ ch, cb })
             return () => offs.push(ch)
           } }
  return { tron, calls, offs, handlers, reply }
}

function unwatches
(calls) {
  return calls.filter(c => c.name == 'file.unwatch')
}

function bufWith
(removers) {
  return { onRemove: cb => removers.push(cb) }
}

test('watch', 'closing a buffer stops the watch and tells main which one',
     async () => {
       let f, removers

       f = fakeTron()
       globalThis.tron = f.tron
       Watch.init()
       removers = []
       Watch.watch(bufWith(removers), '/tmp/bred-watch-closing.mjs')
       await tick()

       equal(f.handlers.length, 1, 'the channel is subscribed: ' + JSON.stringify(f.calls))
       equal(f.handlers[ 0 ].ch, 'onCmd1', 'to the channel main answered with')

       removers.forEach(cb => cb())

       equal(f.offs.length, 1, 'the listener goes with the buffer')
       equal(unwatches(f.calls).length, 1, 'and main is told to close it: ' + JSON.stringify(f.calls))
       equal(unwatches(f.calls)[ 0 ].args[ 0 ], 'onCmd1', 'by the channel it watches on')
     })

test('watch', 'a second view during the reply gap shares the one watch',
     async () => {
       let before, f, removersA, removersB

       f = fakeTron()
       globalThis.tron = f.tron
       Watch.init()
       removersA = []
       removersB = []
       // Both ask before main has answered the first, which is the window the
       // map used to be written after: the second watch overwrote the first
       // one's off, and only one buffer ever got the change flag.
       Watch.watch(bufWith(removersA), '/tmp/bred-watch-same.mjs')
       Watch.watch(bufWith(removersB), '/tmp/bred-watch-same.mjs')
       await tick()

       equal(f.calls.filter(c => c.name == 'file.watch').length, 1,
             'one watch for one file: ' + JSON.stringify(f.calls))

       // The first user leaving does not close a watch the second still uses.
       before = f.offs.length
       removersA.forEach(cb => cb())
       equal(f.offs.length, before, 'still watching for the second view')
       equal(unwatches(f.calls).length, 0, 'and main is not told to close it')

       removersB.forEach(cb => cb())
       equal(f.offs.length, before + 1, 'the last view out closes it')
       equal(unwatches(f.calls).length, 1, 'once')
     })

test('watch', 'a buffer closed before main answers does not keep the watch',
     async () => {
       let f, removers

       f = fakeTron()
       globalThis.tron = f.tron
       Watch.init()
       removers = []
       Watch.watch(bufWith(removers), '/tmp/bred-watch-closed-early.mjs')
       removers.forEach(cb => cb())
       await tick()

       equal(f.handlers.length, 0, 'nothing is subscribed for a buffer that is gone')
       equal(unwatches(f.calls).length, 1, 'the watch main just made is handed back: ' + JSON.stringify(f.calls))
     })

test('watch', 'a failed watch is reported with its reason',
     async () => {
       let f, last

       f = fakeTron()
       f.reply.err = new Error('ENOSPC: System limit for number of file watchers reached')
       globalThis.tron = f.tron
       Watch.init()
       Watch.watch(bufWith([]), '/tmp/bred-watch-failing.mjs')
       await tick()

       last = Mess.messages().filter(m => m.text.includes('watch failed')).pop()
       equal(last == undefined, false, 'the failure is reported')
       equal(last?.text.includes('ENOSPC'), true, 'with its reason: ' + last?.text)
     })

// The message log is what the user reads when something goes wrong, so opening
// a watch must add nothing to it. `d()` is not silent: it pushes a 'debug'
// message that js/about.mjs draws like any other, and js/wode-watch.mjs's
// asked() called it with 'WODE 👀 watch <path>' for every acknowledged watch --
// so every file opened added a line to the log before anything was wrong. The
// failure path is `Mess.log` and stays; the import went with the stub, as
// js/lsp.mjs and js/view.mjs do.
test('watch', 'opening a watch writes no WODE debug line',
     async () => {
       let before, debris, f, path

       f = fakeTron()
       globalThis.tron = f.tron
       Watch.init()
       path = '/tmp/bred-watch-log.mjs'
       before = Mess.messages().length
       Watch.watch(bufWith([]), path)
       await tick()

       // The watch really opened, so the empty log below is not a path that
       // never ran.
       equal(f.handlers.length, 1, 'the channel is subscribed: ' + JSON.stringify(f.calls))

       debris = Mess.messages()
         .slice(before)
         .filter(m => m.type == 'debug' && String(m.file).endsWith('js/wode-watch.mjs'))
         .map(m => m.text)
       equal(debris.length, 0, 'opening a watch wrote: ' + debris.join(' | '))
     })

// The change listener is the other half of that rule: it runs on every save of
// every watched file, so it must not print either. `changed()` logged 'WODE 👀
// watch ev' and the whole event object to the console before it marked the
// buffers -- two lines per change in devtools, from the one function the
// module's own comment warns about doing *anything* in (with the log file open
// in a buffer, writing while handling a change is how a watch feeds itself).
//
// The message-log pin above reads `Mess.d`; this one reads `console.log`, which
// the ch183-ch226 sweep never looked at. Both are the same defect: a debug line
// on an ordinary path, where the path is "you saved a file".
test('watch', 'a change event writes nothing to the console',
     async () => {
       let debug, first, f, log, logged

       f = fakeTron()
       globalThis.tron = f.tron
       Watch.init()
       first = bufWith([])
       first.stat = { mtimeMs: 1 }
       Watch.watch(first, '/tmp/bred-watch-quiet.mjs')
       await tick()
       equal(f.handlers.length, 1, 'the watch really opened: ' + JSON.stringify(f.calls))

       log = console.log
       debug = console.debug
       logged = []
       console.log = (...args) => logged.push(args)
       console.debug = (...args) => logged.push(args)
       try {
         f.handlers[ 0 ].cb({ type: 'change', stat: { mtimeMs: 99 } })
         // `Tron.on` delivers on a timeout, so the listener has not run yet.
         await tick()
       }
       finally {
         console.log = log
         console.debug = debug
       }

       // The event really reached the listener, so the empty console below is
       // not an event that never arrived.
       equal(first.modifiedOnDisk, 1, 'the change did not reach the buffer')
       equal(logged.length, 0, 'a change event logged: ' + JSON.stringify(logged))
     })

// A watch is one per path, and the reason is the inotify budget, not the
// buffer: two buffers on one file (Rich holds a .md, then `e` opens the same
// file as an Ed buffer) share the one watch and each is told the file changed.
//
// The listener used to close over the buffer that asked first, so the second
// buffer counted as a user -- it kept the watch alive -- and was never told
// anything. The buffer on screen showed no 'Buffer modified on disk' bar while
// the one behind it, or one already closed, got the flag. The count is right;
// this is the delivery half.
test('watch', 'a shared watch reports a change to every buffer using it',
     async () => {
       let f, first, firstRm, second

       f = fakeTron()
       globalThis.tron = f.tron
       Watch.init()
       firstRm = []
       first = bufWith(firstRm)
       first.stat = { mtimeMs: 1 }
       second = bufWith([])
       second.stat = { mtimeMs: 1 }
       Watch.watch(first, '/tmp/bred-watch-shared.mjs')
       await tick()
       Watch.watch(second, '/tmp/bred-watch-shared.mjs')
       await tick()

       // One watch, so the premise is the shared case and not two watches.
       equal(f.calls.filter(c => c.name == 'file.watch').length, 1,
             'one watch for one file: ' + JSON.stringify(f.calls))
       equal(f.handlers.length, 1, 'one channel subscribed')
       equal(f.handlers[ 0 ].ch, 'onCmd1', 'to the channel main answered with')

       f.handlers[ 0 ].cb({ type: 'change', stat: { mtimeMs: 99 } })
       // `Tron.on` delivers on a timeout, so the listeners have not run yet.
       await tick()

       equal(first.modifiedOnDisk, 1, 'the buffer that opened the watch was not told')
       equal(second.modifiedOnDisk, 1, 'the second buffer for the file was not told')

       // The closed buffer is another user, not another view: Rich is replaced
       // by the Ed buffer, and a flag set on the buffer that is gone is a
       // dialog nobody can answer.
       firstRm.forEach(cb => cb())
       first.modifiedOnDisk = 0
       f.handlers[ 0 ].cb({ type: 'change', stat: { mtimeMs: 100 } })
       await tick()

       equal(first.modifiedOnDisk, 0, 'the closed buffer was still marked')
       equal(second.modifiedOnDisk, 1, 'the open buffer lost its flag with the closed one')
     })

// `onCmdCh` hands the watch its own request channel, so `onWatch` keys the
// live watch by that name and the renderer sends it back to unwatch.
test('file.watch', 'an unwatch closes the watch so the file goes quiet',
     async () => {
       let dir, e, got, path

       // The only test here that opens a real watch; the rest run against the
       // fake `tron` and need no inotify instance of their own.

       dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'bred-watch-'))
       path = Path.join(dir, 'f.txt')
       Fs.writeFileSync(path, 'a\n')
       got = []
       e = { sender: { send: (ch, d) => got.push({ ch, d }) } }

       try {
         MainFile.onWatch(e, 'onCmd1', [ path ])
         Fs.appendFileSync(path, 'b\n')
         equal(await until(() => got.some(g => (g.ch == 'onCmd1') && (g.d.type == 'change'))), 1,
               'the watch reports a change while it is live')

         got.length = 0
         MainFile.onUnwatch(e, 'onCmd2', [ 'onCmd1' ])
         equal(got.find(g => g.ch == 'onCmd2')?.d.ok, 1, 'main dropped a watch it had')

         got.length = 0
         Fs.appendFileSync(path, 'c\n')
         equal(await until(() => got.some(g => g.ch == 'onCmd1'), 1500), 0,
               'no change is sent after the unwatch')
       }
       finally {
         Fs.rmSync(dir, { recursive: true, force: true })
       }
     },
     { needsWatch: 1 })

test('file.watch', 'an unwatch for a watch main does not have answers 0',
     () => {
       let e, got

       got = []
       e = { sender: { send: (ch, d) => got.push({ ch, d }) } }
       MainFile.onUnwatch(e, 'onCmd3', [ 'onCmd-none' ])
       equal(got.length, 1)
       equal(got[ 0 ].ch, 'onCmd3')
       equal(got[ 0 ].d.ok, 0, 'nothing was closed because nothing was held')
     })

// The last assertion waits out a silence to prove a closed watch stopped
// reporting, so it spends its window rather than returning early; mocha's 2s
// default would call that a failure under load.
let timeout

timeout = 15000

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     function
                                                                                                     () {
                                                                                                       this.timeout(timeout)
                                                                                                       if (t.needsWatch && noInotify())
                                                                                                         return this.skip()
                                                                                                       return t.cb()
                                                                                                     }))))
