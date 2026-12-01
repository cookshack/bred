import { equal } from 'node:assert/strict'
import * as Recent from '../js/recent.mjs'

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

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
