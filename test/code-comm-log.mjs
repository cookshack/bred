import { equal } from 'node:assert/strict'
import * as Comm from '../ext/code/comm.mjs'
import * as Mess from '../js/mess.mjs'

// The message log is what the user reads when something goes wrong, so opening
// a Code buffer must add nothing to it. `d()` is not silent: it pushes a
// 'debug' message that js/about.mjs draws like any other. ext/code/comm.mjs
// imported `d` live, so ensureClient's `code.spawn` callback pushed 'CODE COMM
// code.spawn message' and the whole spawn reply ({ data: <object> }, carrying
// the server url and its auth header) on every reply from the server, and its
// status handler pushed a second copy of each server log line that
// Ui.appendServerLog already puts in the buffer's own server log. The same
// shape as the pane, about and ext log debris (ch207-ch212).
//
// The pins also assert the spawn still works: a test that only counts messages
// would pass if ensureClient stopped connecting at all.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function makeBuf
() {
  let state

  state = {}
  return { vars: () => state, views: [], state }
}

// Every debug message ext/code/comm.mjs added since `before`, as text, so a
// failure names the line rather than only its count.
function commDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => m.type == 'debug' && String(m.file).endsWith('ext/code/comm.mjs'))
    .map(m => String(m.text))
}

// A tron whose code.spawn answers on a channel we drive: one status reply
// (the server's log, container name and workspace) and one command reply (the
// server's url, which is what ensureClient resolves on).
function fakeTron
(url) {
  let status

  return { tron: { cmd: async () => 'ch-1',
                   receive: (ch, cb) => cb({ url,
                                             auth: 'Basic c2VjcmV0',
                                             containerID: 'c1' }),
                   on: (ch, cb) => {
                     status = cb
                     return () => {}
                   },
                   acmd: async () => ({}) },
           status: () => status }
}

async function withGlobals
(cb) {
  let saved

  // mess.isElement asks these about every object logged; without them the
  // base's `d({ data })` throws instead of pushing the line under test.
  saved = [ globalThis.tron, globalThis.bred, globalThis.Element, globalThis.HTMLDocument ]
  globalThis.Element = globalThis.Element || class {}
  globalThis.HTMLDocument = globalThis.HTMLDocument || class {}
  // ensureClient reads the `code.mounts.extra` option on the spawn, so the
  // shared opt store has to exist even in a test with no app around it.
  globalThis.bred = globalThis.bred || { _shared: () => ({ opt: { values: {} } }) }
  try {
    // Await here, not just return: a plain `return cb()` restores the globals
    // as the promise is handed back, before the spawn reply has arrived.
    return await cb()
  }
  finally {
    [ globalThis.tron, globalThis.bred, globalThis.Element, globalThis.HTMLDocument ] = saved
  }
}

function settle
() {
  return new Promise(resolve => setTimeout(resolve, 20))
}

async function spawnLog
() {
  let before, buf, client, debris, fake

  buf = makeBuf()
  fake = fakeTron('http://127.0.0.1:9999')
  globalThis.tron = fake.tron

  before = Mess.messages().length
  client = await Comm.ensureClient(buf)
  await settle()

  debris = commDebris(before)
  // The spawn still answered: the client is built and the buffer records its
  // server.
  equal(client ? 1 : 0, 1, 'ensureClient resolved no client')
  equal(buf.vars('code').serverUrl, 'http://127.0.0.1:9999')
  equal(debris.length, 0, 'opening a Code buffer wrote: ' + debris.join(' | '))
}

async function statusLog
() {
  let before, buf, debris, fake

  buf = makeBuf()
  fake = fakeTron('http://127.0.0.1:9999')
  globalThis.tron = fake.tron

  before = Mess.messages().length
  await Comm.ensureClient(buf)
  // The server log, container and workspace arrive on the status channel; the
  // log has its own place in the buffer and must not also be a message.
  fake.status()({ err: 0,
                  log: 'opencode version outdated',
                  containerName: 'bred-container',
                  workspaceID: 'ws-1' })
  await settle()

  debris = commDebris(before)
  equal(buf.vars('code').containerName, 'bred-container')
  equal(buf.vars('code').workspaceID, 'ws-1')
  equal(debris.length, 0, 'a server status line wrote: ' + debris.join(' | '))
}

// A cold location answers plugin.list empty until its activation pass has run
// and registered the providers and models. A one-shot caller such as the model
// picker has to wait for that pass; taking the empty answer as the catalog left
// the picker empty until the first prompt had warmed the server.
async function pluginsAppear
() {
  let calls, seen, c, buf

  calls = 0
  seen = []
  c = { plugin: { list: async input => {
                                seen.push(input)
                                calls++
                                return calls < 3
                                  ? { data: [] }
                                  : { data: [ { id: 'p', state: { status: 'active' } } ] }
                              } } }
  buf = { dir: '/tmp/here' }
  await Comm.waitForPlugins(c, buf, { timeout: 1000, interval: 5 })
  equal(calls, 3, 'it stopped as soon as the inventory appeared')
  equal(seen[0].location.directory, '/tmp/here', 'it asks for the buffer\'s location')
}

async function pluginsNeverAppear
() {
  let calls, c, buf, start

  calls = 0
  c = { plugin: { list: async () => {
                                calls++
                                return { data: [] }
                              } } }
  buf = { dir: '/tmp/here' }
  start = Date.now()
  await Comm.waitForPlugins(c, buf, { timeout: 25, interval: 5 })
  equal(calls > 1 ? 1 : 0, 1, 'it polled before giving up')
  equal((Date.now() - start) >= 25 ? 1 : 0, 1, 'it waited until the deadline')
}

test('plugins', 'waitForPlugins waits for the inventory instead of taking an empty one',
     pluginsAppear)

test('plugins', 'waitForPlugins gives up at its deadline',
     pluginsNeverAppear)

test('log', 'opening a Code buffer writes no COMM debug lines',
     () => withGlobals(spawnLog))

test('log', 'a server status line writes no COMM debug line and still names the container',
     () => withGlobals(statusLog))

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
