import { equal } from 'node:assert/strict'
import * as Dir from '../js/dir.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// A dir buf with just what fill reads: the dir it lists, the file it started
// on, the options it stores the sort in, and the vars it keeps the listing in.
function fakeDirBuf
(dir) {
  let opts, vars

  opts = {}
  vars = {}
  return { mode: { key: 'dir' },
           dir,
           file: 'a.txt',
           views: [],
           opt: key => opts[ key ],
           opts: { set
                   (key, val) {
                     opts[ key ] = val
                   } },
           vars: key => {
             vars[ key ] = vars[ key ] || {}
             return vars[ key ]
           } }
}

function pinBuf
(p, buf, dir) {
  Object.defineProperty(p, 'buf', { value: buf, configurable: 1 })
  Object.defineProperty(p, 'dir', { value: dir, configurable: 1 })
}

// `dir.get` answers with the names in readdir order, each with a local mtime.
function mockDirGet
(entries) {
  let base, data

  base = globalThis.tron
  data = entries.map(entry => ({ name: entry.name,
                                 stat: { mode: 0o100644,
                                         size: 0,
                                         mtimeMs: new Date(2026, 11, 3, entry.hour, entry.minute).getTime() },
                                 hidden: 0,
                                 bak: 0 }))
  globalThis.tron = { ...base,
                      cmd: async (name, args) => (name == 'dir.get' ? 'dir-get-ch' : base.cmd(name, args)),
                      receive: (ch, cb) => (ch == 'dir-get-ch' ? cb({ err: 0, data }) : base.receive(ch, cb)),
                      on: (ch, cb) => base.on(ch, cb) }
}

async function fillWith
(entries) {
  let buf, panes

  panes = setupPanes()
  buf = fakeDirBuf('/tmp/dir-date/')
  pinBuf(panes.pA, buf, '/tmp/dir-date/')
  mockDirGet(entries)
  Dir.refreshKeep(panes.pA, { sort: 'name-asc', file: 'a.txt' })
  await waitFor(() => (buf.vars('dir').lines?.length || 0) > 0)
  return buf
}

// The date cell of each line, by name, as shown.
function dates
(buf) {
  let out, lines

  out = {}
  lines = buf.vars('dir').lines
  for (let i = 0; i < lines.length; i++) {
    let name, cell

    name = lines[ i ][ 6 ].querySelector('.dir-name')?.dataset.name
    // the cell itself is `.dir-date`, not a child
    cell = lines[ i ][ 5 ]
    out[ name ] = cell.textContent
  }
  return out
}

// The mtime column is a fixed `Mon DD, HHhMM` layout, so its hour must be the
// 24-hour hour whatever clock the host locale defaults to. js/dir.mjs built it
// with `hour: 'numeric'` and no hourCycle, so an en-US host answered 12-hour
// hours and the AM/PM part was discarded: a file modified at 15:45 read
// 'Dec 03,  3h45', exactly like 03:45, and midnight read '12h05' like noon.
// Same shape as ch29 (a formatted time read off the wrong clock).
test('date', 'the mtime column shows the 24-hour hour',
     async () => {
       let buf, shown

       buf = await fillWith([ { name: 'a.txt', hour: 15, minute: 45 } ])
       shown = dates(buf)['a.txt']
       equal(shown, 'Dec 03, 15h45', 'the afternoon file reads as its own hour, got ' + JSON.stringify(shown))
     })

test('date', 'midnight and noon do not share a column',
     async () => {
       let buf, shown

       buf = await fillWith([ { name: 'midnight.txt', hour: 0, minute: 5 },
                              { name: 'noon.txt', hour: 12, minute: 5 } ])
       shown = dates(buf)
       equal(shown['midnight.txt'], 'Dec 03, 00h05', 'midnight reads as 00h05, got ' + JSON.stringify(shown['midnight.txt']))
       equal(shown['noon.txt'], 'Dec 03, 12h05', 'noon reads as 12h05, got ' + JSON.stringify(shown['noon.txt']))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
