import { equal } from 'node:assert/strict'
import * as Code from '../ext/code/code.mjs'
import * as Ev from '../ext/code/event.mjs'
import * as Pacer from '../ext/code/pacer.mjs'
import * as PartCache from '../ext/code/part-cache.mjs'
import * as Stop from '../ext/code/stop.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A buf is a view holder and a bag of vars here: the stream code touches
// `views` to draw its status and `vars('code')` for everything else.
function makeBuf
(client) {
  let state

  state = { streamActive: 0,
            sendCtrl: new AbortController(),
            client }
  return { id: 'stream-test',
           views: [],
           vars: () => state }
}

function sleep
(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function waitFor
(cond, ms) {
  let t0

  t0 = Date.now()
  while (cond() == 0) {
    if ((Date.now() - t0) > (ms || 3000))
      throw new Error('waitFor: timed out')
    await sleep(10)
  }
}

tests = {}

test('stop', 'interrupts the session',
     async () => {
       let calls, client

       calls = []
       client = { session: { interrupt: async args => {
                                            calls.push(args)
                                            return {}
                                          } } }

       await Stop.cancel(client, 's1')
       equal(calls.length, 1)
       equal(calls[0].sessionID, 's1')
     })

test('stop', 'propagates an interrupt error',
     async () => {
       let client, err

       client = { session: { interrupt: async () => {
                                            throw new Error('nope')
                                          } } }
       err = 0
       try {
         await Stop.cancel(client, 's1')
       }
       catch (e) {
         err = e
       }
       equal(err?.message, 'nope')
     })

test('stop', 'missing session id does not interrupt',
     async () => {
       let calls, client, err

       calls = 0
       client = { session: { interrupt: async () => {
                                            calls++
                                            return {}
                                          } } }
       err = 0
       try {
         await Stop.cancel(client, null)
       }
       catch (e) {
         err = e
       }
       equal(calls, 0)
       equal(err?.message, 'missing sessionID')
     })

test('pacer', 'yields only at the budget',
     () => {
       let due

       due = Pacer.makePacer(16)
       equal(due(0), 0)
       equal(due(10), 0)
       equal(due(16), 1)
       equal(due(20), 0)
       equal(due(32), 1)
     })

test('parts', 'looks up once then reuses',
     () => {
       let cache, el, lookups, w

       lookups = 0
       el = { isConnected: 1 }
       w = { querySelector: () => {
                                lookups++
                                return el
                              } }
       cache = new Map()

       equal(PartCache.find(cache, w, 'p1', 'code-msg-assistant', 'msg'), el)
       equal(PartCache.find(cache, w, 'p1', 'code-msg-assistant', 'msg'), el)
       equal(lookups, 1)
     })

test('parts', 're-looks up when the element is gone',
     () => {
       let cache, el, lookups, w

       lookups = 0
       el = { isConnected: 1 }
       w = { querySelector: () => {
                                lookups++
                                return el
                              } }
       cache = new Map()

       PartCache.find(cache, w, 'p1', 'code-msg-assistant', 'msg')
       el.isConnected = 0
       PartCache.find(cache, w, 'p1', 'code-msg-assistant', 'msg')
       equal(lookups, 2)
     })

test('parts', 'keeps msg and thinking separate',
     () => {
       let cache, msg, think, w

       msg = { isConnected: 1 }
       think = { isConnected: 1 }
       w = { querySelector: sel => sel.includes('assistant') ? msg : think }
       cache = new Map()

       equal(PartCache.find(cache, w, 'p1', 'code-msg-assistant', 'msg'), msg)
       equal(PartCache.find(cache, w, 'p1', 'code-msg-thinking', 'think'), think)
     })

test('parts', 'missing element returns null',
     () => {
       let cache, w

       cache = new Map()
       w = { querySelector: () => null }
       equal(PartCache.find(cache, w, 'p1', 'code-msg-assistant', 'msg'), null)
     })

test('parts', 'separate parts do not collide',
     () => {
       let cache, el1, w

       cache = new Map()
       w = { querySelector: () => ({ isConnected: 1 }) }

       el1 = PartCache.find(cache, w, 'p1', 'x', 'msg')
       equal(PartCache.find(cache, w, 'p2', 'x', 'msg') == el1, false)
     })

// Subscribe calls: the first stream ends at once (so the lane reconnects), the
// second throws like a dead server's subscribe does, and the third is held open
// so the test can watch the held promise settle.
function fakeClient
(subs) {
  return { event: { subscribe: opts => {
                                        subs.push(opts)
                                        if (subs.length == 2)
                                          throw new Error('subscribe failed')
                                        if (subs.length == 1)
                                          return { [Symbol.asyncIterator]: () => ({
                                                                                    next: () => Promise.resolve({ done: 1 })
                                                                                  }) }
                                        return { [Symbol.asyncIterator]: () => ({
                                                                                  next: () => new Promise(() => {})
                                                                                }) }
                                      } } }
}

// A prompt waits for the stream with `buf.vars('code').streamReady`. Every
// retry used to build a new promise and overwrite the resolver, so a waiter
// that had captured the previous one was left on a promise nobody would settle:
// the stream came back and the send stayed on 'waiting on stream' forever.
test('stream', 'a reconnect keeps the promise a waiting prompt holds',
     async () => {
       let buf, client, subs, state, p0, held, settled

       subs = []
       client = fakeClient(subs)
       buf = makeBuf(client)
       state = buf.vars('code')

       Ev.startSub(buf, {})
       p0 = state.streamReady
       await waitFor(() => subs.length >= 1)
       await waitFor(() => (state.streamReady == p0) ? 0 : 1)
       held = state.streamReady

       await waitFor(() => subs.length >= 3, 5000)
       settled = await Promise.race([ held.then(() => 'settled'),
                                      sleep(300).then(() => 'pending') ])
       state.streamActive = 0
       equal(settled, 'settled')
       // The stream that ended is closed by aborting its subscription, not left
       // open beside the new one. (The signal's flag is a DOM boolean.)
       equal(subs[0].signal.aborted, true)
     })

// The stream step awaits `streamReady`, which knows nothing about the step's
// clock, so the limit and sendCtrl only bound it if the startup step races the
// wait. Without that a slow server holds the send on 'waiting on stream' with
// no timeout and no C-g.
test('startup', 'the stream step times out instead of hanging forever',
     async () => {
       let buf, err, t0

       buf = makeBuf(0)
       t0 = Date.now()
       err = 0
       try {
         await Code.startupStep(buf, 0, 'stream', () => new Promise(() => {}), 40)
       }
       catch (e) {
         err = e
       }
       equal(err?.startupStep, 'stream')
       equal(Date.now() - t0 < 2000, true)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
