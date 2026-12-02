import { equal } from 'node:assert/strict'
import * as Dir from '../js/dir.mjs'
import * as Mess from '../js/mess.mjs'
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
           file: 'c.txt',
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

// `dir.get` answers with the names in readdir order, which is the order the
// listing must not keep. Every other channel goes to the base fake.
function mockDirGet
(namesIn) {
  let base, data

  base = globalThis.tron
  data = namesIn.map((name, i) => ({ name,
                                     stat: { mode: 0o100644, size: i, mtimeMs: i },
                                     hidden: 0,
                                     bak: 0 }))
  globalThis.tron = { ...base,
                      cmd: async (name, args) => (name == 'dir.get' ? 'dir-get-ch' : base.cmd(name, args)),
                      receive: (ch, cb) => (ch == 'dir-get-ch' ? cb({ err: 0, data }) : base.receive(ch, cb)),
                      on: (ch, cb) => base.on(ch, cb) }
}

function names
(buf) {
  return buf.vars('dir').lines.map(line => line[ 6 ].querySelector('.dir-name').dataset.name)
}

async function fillSorted
(namesIn, sort) {
  let buf, panes

  panes = setupPanes()
  buf = fakeDirBuf('/tmp/dir-sort/')
  pinBuf(panes.pA, buf, '/tmp/dir-sort/')
  mockDirGet(namesIn)
  Dir.refreshKeep(panes.pA, { sort, file: 'c.txt' })
  await waitFor(() => (buf.vars('dir').lines?.length || 0) > 0)
  return buf
}

// The listing is filled from readdir order, so a sort that compares the
// entries rather than their names leaves that order untouched.
test('fill', 'sorts names for name-asc',
     async () => {
       let buf

       buf = await fillSorted([ 'c.txt', 'a.txt', 'b.txt' ], 'name-asc')
       equal(names(buf).join(' '), 'a.txt b.txt c.txt',
             'name-asc kept the order dir.get returned')
     })

test('fill', 'sorts names the other way for name-desc',
     async () => {
       let buf

       buf = await fillSorted([ 'c.txt', 'a.txt', 'b.txt' ], 'name-desc')
       equal(names(buf).join(' '), 'c.txt b.txt a.txt',
             'name-desc is not the reverse of readdir order')
     })

// Filling a directory is an ordinary action, and the message log is what the
// user reads when something goes wrong. `d()` writes a 'debug' message that the
// Messages view draws like any other, so the routine listing path must keep its
// development instrumentation off it: it used to add 'DIR refresh',
// 'DIR refresh go' and 'DIR fill' on every listing, and 'DIR viewInit' when the
// view was made.
test('fill', 'a listing writes no DIR debug lines',
     async () => {
       let before, buf, panes, texts

       panes = setupPanes()
       buf = fakeDirBuf('/tmp/dir-sort/')
       pinBuf(panes.pA, buf, '/tmp/dir-sort/')
       mockDirGet([ 'c.txt' ])
       before = Mess.messages().length
       Dir.refreshKeep(panes.pA, { file: 'c.txt' })
       await waitFor(() => (buf.vars('dir').lines?.length || 0) > 0)
       texts = Mess.messages().slice(before).map(m => m.text)
       equal(texts.filter(t => t.startsWith('DIR ')).length, 0,
             'a listing wrote debug lines: ' + texts.filter(t => t.startsWith('DIR ')).join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
