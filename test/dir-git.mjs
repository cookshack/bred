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

// `dir.get` answers with the names, and every command the listing sends is
// recorded, so a test can say what a fill does to the machine. A `shell` call
// is answered the way main answers one -- the listener registered for its
// channel gets the output and then a close -- so a probe that does run fills
// the vars a real git would fill.
function mockDirGet
(namesIn, calls) {
  let base, data, listeners

  base = globalThis.tron
  listeners = {}
  data = namesIn.map((name, i) => ({ name,
                                     stat: { mode: 0o100644, size: i, mtimeMs: i },
                                     hidden: 0,
                                     bak: 0 }))
  globalThis.tron = { ...base,
                      cmd: async (name, args) => {
                        calls.push({ name, args })
                        if (name == 'dir.get')
                          return 'dir-get-ch'
                        if (name == 'shell') {
                          let ch, args2, reply

                          // `Tron.cmd1('shell', [ ch, dir, sc, args ])` --
                          // the listener is already on `ch`, so the output goes
                          // there, the way main answers it.
                          ch = args[ 0 ]
                          args2 = args?.[ 3 ] || []
                          reply = { err: 0,
                                    stdout: args2[ 0 ] == 'branch' ? 'main\n' : 'abcdef0\n',
                                    close: 1,
                                    code: 0 }
                          setTimeout(() => listeners[ ch ]?.(reply), 0)
                          return ch
                        }
                        return base.cmd(name, args)
                      },
                      receive: (ch, cb) => (ch == 'dir-get-ch' ? cb({ err: 0, data }) : base.receive(ch, cb)),
                      on: (ch, cb) => {
                            listeners[ ch ] = cb
                            return () => delete listeners[ ch ]
                          } }
}

// The shell commands a fill sent, as `git <args>` strings. `Tron.cmd1('shell')`
// carries `[ ch, dir, sc, args, runInShell ]`, so the command is `args[2]` and
// its arguments are `args[3]`.
function gitCalls
(calls) {
  return calls.filter(c => c.name == 'shell')
    .map(c => String(c.args?.[ 2 ]) + ' ' + (Array.isArray(c.args?.[ 3 ]) ? c.args[ 3 ].join(' ') : ''))
}

async function filled
(namesIn) {
  let buf, calls, panes

  calls = []
  panes = setupPanes()
  buf = fakeDirBuf('/tmp/dir-git/')
  pinBuf(panes.pA, buf, '/tmp/dir-git/')
  mockDirGet(namesIn, calls)
  Dir.refreshKeep(panes.pA, { sort: 'name-asc', file: 'c.txt' })
  await waitFor(() => (buf.vars('dir').lines?.length || 0) > 0, 2000)
  // A probe is sent during the fill and its callback lands after it, so give
  // one time to arrive before saying none was sent.
  await new Promise(r => setTimeout(r, 300))
  return { buf, calls }
}

// Listing a directory is a read of the directory. It was also spawning two
// `git` processes per fill -- `branch --show-current`, then `rev-parse
// --short HEAD` -- and storing them in `vars('dir').branch`/`.hash` for the
// assist sidebar's branch line. `7506c251` gave the sidebar its own `setBranch`
// and deleted the `dir-git` extra that read these vars, which left the probe
// and its `js/shell.mjs` import behind: nothing reads the two vars now, so the
// only observable effect of the fill is two subprocesses per directory.
//
// The rule the test pins: a directory listing sends no command but `dir.get`.
test('dir git', 'a dir fill spawns no git subprocess',
     async () => {
       let calls

       ({ calls } = await filled([ 'a.txt', 'b.txt', 'c.txt' ]))
       equal(gitCalls(calls).length, 0,
             'a fill spawned: ' + (gitCalls(calls).join(', ') || 'nothing'))
     })

// And the vars it filled have no reader, so they are not written at all.
test('dir git', 'a fill leaves no branch or hash var behind',
     async () => {
       let buf, vars

       ({ buf } = await filled([ 'a.txt', 'b.txt', 'c.txt' ]))
       vars = buf.vars('dir')
       equal(vars.branch, undefined, 'vars("dir").branch has no reader')
       equal(vars.hash, undefined, 'vars("dir").hash has no reader')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[ 0 ],
                                                           () => group[ 1 ].forEach(t => globalThis.it(t.name,
                                                                                                       t.cb))))
