import { equal } from 'node:assert/strict'
import Os from 'node:os'
import Path from 'node:path'
import * as MainFile from '../js/main-file.mjs'
import * as Mess from '../js/mess.mjs'
import * as Recent from '../js/recent.mjs'
import { setupPanes } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The shape `profile.hist.get` returns: `SELECT * FROM urls;` has no ORDER BY,
// so sqlite hands the rows back in rowid order, which is creation order.
function rows
() {
  let rs

  rs = []
  for (let i = 1; i <= 12; i++)
    rs.push({ href: '/dir/d' + i,
              last: i * 1000,
              count: 1 })
  return rs
}

// Resolve with what Recent.get passes its callback for the dirs branch.
function get
(dirList) {
  return new Promise(resolve => {
                       let prev

                       prev = globalThis.tron
                       globalThis.tron = { acmd: async () => dirList }
                       Recent.get(1, (err, recents) => {
                                       globalThis.tron = prev
                                       resolve({ err, recents })
                                     })
                     })
}

// A read that fails, in either shape the bridge produces: `Tron.acmd` rejects
// when the main handler throws (`hist.get` runs a synchronous sqlite read) and
// `onAcmd` answers `{ err }` for a name it does not know. Only the callback is
// observable, so wait a tick and collect both what it was given and whether the
// rejection escaped.
function getFailing
(acmd) {
  let caught, prev, onRej, got

  caught = []
  got = 0
  onRej = reason => caught.push(reason?.message || String(reason))
  process.on('unhandledRejection', onRej)
  prev = globalThis.tron
  globalThis.tron = { acmd }
  Recent.get(1, (err, recents) => got = { err, recents })
  return new Promise(r => setTimeout(r, 30))
    .then(() => {
            globalThis.tron = prev
            process.removeListener('unhandledRejection', onRej)
            return { got, caught }
          })
}

tests = {}

// The dirs branch asked the main process for the urls table and assumed the
// answer was a list: a rejected or payload-less read threw inside a discarded
// promise, so the window logged an unhandled rejection, its caller was never
// called, and the welcome page showed no recent dirs with nothing said about
// why. The xbel branch reports the same failure through the callback.
test('get', 'a rejected read is reported through the callback, not left unhandled',
     async () => {
       let g

       g = await getFailing(() => {
                              throw new Error('hist.db is unreadable')
                            })
       equal(g.caught.length, 0, 'the read raised an unhandled rejection: ' + g.caught.join(', '))
       equal(g.got?.err?.message, 'hist.db is unreadable')
     })

test('get', 'a response with no rows is an error, not an empty Recent list',
     async () => {
       let g

       g = await getFailing(async () => ({ err: { message: 'no such table: urls' } }))
       equal(g.caught.length, 0, 'the read raised an unhandled rejection: ' + g.caught.join(', '))
       equal(g.got?.err?.message, 'no such table: urls')
     })

test('get', 'dirs come back newest first, not in creation order',
     async () => {
       let got

       got = await get(rows())
       equal(got.err, null)
       equal(got.recents.length, 12)
       equal(got.recents[0].href, '/dir/d12')
       equal(got.recents[11].href, '/dir/d1')
     })

test('get', 're-visiting an old dir moves it to the front',
     async () => {
       let rs, got

       rs = rows()
       rs[5].last = 13000 // d6 visited again after d12
       got = await get(rs)
       equal(got.err, null)
       equal(got.recents[0].href, '/dir/d6')
     })

test('get', 'the first ten are the ten most recently visited',
     async () => {
       let rs, got, top

       rs = rows()
       rs[5].last = 13000 // d6 visited again after d12
       got = await get(rs)
       top = got.recents.slice(0, 10).map(r => r.href)
       equal(top.length, 10)
       equal(top[0], '/dir/d6')
       equal(top[1], '/dir/d12')
       // d1 and d2 are the two oldest: they must not be in the welcome page.
       equal(top.indexOf('/dir/d1'), -1)
       equal(top.indexOf('/dir/d2'), -1)
     })

// `add` records a directory by sending it to the profile db, and it cannot wait
// on the write: the directory has already been visited, and nothing can put it
// back. It used to keep neither the returned promise nor its rejection, so a
// handler that threw (better-sqlite3 INSERT on a locked or unwritable profile
// db) reached the window as an unhandled rejection with no message -- and the
// directory was silently missing from Recent, the only place it would have been
// listed.
function addFailing
(acmd) {
  let caught, onRej, prev, prevWarn, restore, warns

  caught = []
  warns = []
  onRej = reason => caught.push(reason?.message || String(reason))
  process.on('unhandledRejection', onRej)
  prevWarn = console.warn
  console.warn = msg => warns.push(String(msg))
  prev = globalThis.tron
  globalThis.tron = { acmd }
  Recent.add('/tmp/some-dir', 'inode/directory')
  restore = () => {
              globalThis.tron = prev
              console.warn = prevWarn
              process.removeListener('unhandledRejection', onRej)
              return { caught, warns }
            }
  return new Promise(r => setTimeout(r, 20)).then(restore)
}

test('add', 'a failed dir save is reported, not left as an unhandled rejection',
     async () => {
       let g

       g = await addFailing(async () => {
                              throw new Error('hist.db cannot be written')
                            })
       equal(g.caught.length, 0, 'the save raised an unhandled rejection: ' + g.caught.join(', '))
       equal(g.warns.length, 1)
       equal(g.warns[0], 'Error saving recent: hist.db cannot be written')
     })

// The xbel branch, which reads the desktop's recent-files store. It answers
// through `file.get`, so the fake below is the `cmd`/`receive` pair the real
// bridge uses rather than the `acmd` one the dirs branch takes. `reply` is the
// payload `receive` hands the branch -- `missingFileReply` builds the one the
// real handler sends.
function getFiles
(reply) {
  return new Promise(resolve => {
                       let prev

                       prev = globalThis.tron
                       globalThis.tron = { cmd: () => Promise.resolve('ch-get'),
                                           receive: (ch, cb) => setTimeout(() => cb(reply), 0) }
                       Recent.get(0, (e, recents) => {
                                       globalThis.tron = prev
                                       resolve({ err: e, recents })
                                     })
                     })
}

// What `file.get` answers for a path that is not there, before and after the
// structured clone the IPC boundary puts a payload through. The clone keeps an
// Error's message, stack and name and drops the rest, and `code` is the property
// this branch reads -- so the reply has to carry it in a plain object
// (js/main-err.mjs's `makeErr`), which is what `across` is asserted to hold.
function missingFileReply
(path) {
  let e, sends

  sends = []
  e = { sender: { send: (ch, data) => sends.push(data) } }
  MainFile.onGet(e, 'ch-get', [ path, 0 ])
  return new Promise(resolve => {
                       let poll

                       poll = setInterval(() => {
                                            if (sends.length) {
                                              clearInterval(poll)
                                              resolve({ raw: sends.at(-1),
                                                        across: structuredClone(sends.at(-1)) })
                                            }
                                          }, 5)
                     })
}

function recentDebris
(before) {
  return Mess.messages()
    .slice(before)
    .map(m => m.type + ' ' + String(m.file).replace(/^.*\/js\//, 'js/') + ': ' + m.text)
}

// An absent ~/.local/share/recently-used.xbel is the ordinary state of a machine
// that has never used a desktop recents store -- not every desktop keeps one and
// a fresh container has none, which is where this was seen. The branch answered
// every `file.get` error with `cb(err)`, so the welcome page's three Recent
// sections rendered 'could not be read: ENOENT' on a box where the correct answer
// is "no recents", and logged the path through Mess.log, which js/about.mjs draws
// in the user's Messages log.
//
// The reply here is the handler's own, cloned the way the bridge clones it. This
// test used to build `{ message, code }` by hand, which is a payload `file.get`
// never sent: it answered `{ err }` with the raw Error, the clone dropped `code`,
// and the ENOENT branch below could not fire on a real machine while this test
// passed.
test('get', 'a missing recent-files store is no recents, not a failed read',
     async () => {
       let before, debris, got, reply

       before = Mess.messages().length
       reply = await missingFileReply(Path.join(Os.tmpdir(), 'bred-no-recents-' + process.pid))
       equal(reply.raw.err.code, 'ENOENT', 'the read failed with ENOENT')
       equal(reply.across.err.code, 'ENOENT',
             'the clone drops code from an Error, so the handler has to send a plain one')
       got = await getFiles(reply.across)
       debris = recentDebris(before)
       equal(got.err, null, 'a missing store was reported as an error: ' + got.err?.message)
       equal(Array.isArray(got.recents), true, 'the answer was not a list: ' + got.recents)
       equal(got.recents.length, 0)
       equal(debris.length, 0, 'reading the store wrote: ' + debris.join(' | '))
     })

// Any other failure is a real one and still has to reach the caller, or the
// section says 'Loading...' forever (ch98).
test('get', 'a store that cannot be read for another reason is still an error',
     async () => {
       let got

       got = await getFiles({ err: { message: 'EACCES: permission denied',
                                     code: 'EACCES' } })
       equal(got.err?.message, 'EACCES: permission denied')
     })

// A file path is a literal name, not a URL: a file actually named
// `/tmp/a%20b` carries that name. Recent.add prepended `file://` without
// escaping the path's own `%`, so it recorded `file:///tmp/a%20b`, which the
// Recent list decodes to `/tmp/a b` -- a different file.
test('add', 'a file path with a percent escape keeps its percent in the recorded URL',
     () => {
       let calls, prevCmd, prevOn

       setupPanes()
       calls = []
       prevCmd = globalThis.tron.cmd
       prevOn = globalThis.tron.on
       globalThis.tron.cmd = (name, args) => {
                               if (name == 'shell.run')
                                 calls.push(args)
                               return Promise.resolve(args[0])
                             }
       globalThis.tron.on = () => () => {}
       try {
         Recent.add('/tmp/a%20b', 'text/plain')
       }
       finally {
         globalThis.tron.cmd = prevCmd
         globalThis.tron.on = prevOn
       }
       equal(calls.length, 1)
       equal(calls[0][3][0], 'file:///tmp/a%2520b', 'the recorded URL kept the literal path')
     })

// A directory takes the other branch of Recent.add: it goes to profile.hist.add
// rather than add-recent, and the profile store prepends `file://` to a literal
// path. Passing the path unescaped recorded `file:///tmp/a%20b`, which the
// Recent list decodes to `/tmp/a b` -- a different directory.
test('add', 'a directory path with a percent escape keeps its percent in the recorded URL',
     () => {
       let calls, prev

       calls = []
       prev = globalThis.tron
       globalThis.tron = { acmd: (name, args) => {
                                    calls.push([ name, args ])
                                    return Promise.resolve()
                                  } }
       try {
         Recent.add('/tmp/a%20b', 'inode/directory')
       }
       finally {
         globalThis.tron = prev
       }
       equal(calls.length, 1)
       equal(calls[0][0], 'profile.hist.add')
       equal(calls[0][1][0], '/tmp/a%2520b', 'the recorded directory path kept the literal percent')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
