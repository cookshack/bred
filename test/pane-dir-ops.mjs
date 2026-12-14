import { equal } from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as DirCommon from '../js/dir-common.mjs'
import * as DirOps from '../js/dir-ops.mjs'
import * as Hist from '../js/hist.mjs'
import * as Loc from '../js/loc.mjs'
import * as Mess from '../js/mess.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Prompt from '../js/prompt.mjs'
import * as Win from '../js/win.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

let tests, repoRoot

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// a minimal dir-only buf, enough for dir-ops. `dir` and `nest` are here because
// the single-entry prompts (chmod, copy, rename, link) nest in the pane, which
// asks the parent buf for its dir and calls nest on it; the fake has no view to
// put the prompt in, so nest is a no-op and `submit` reaches the callback
// through the prompt buf. A nested confirm is a minor mode on its parent buf and
// reaches y/n through `Cmd.get`, which walks `minors`, so this fake keeps that
// stack; it has no mode machinery to start or stop.
function fakeDirBuf
(path) {
  let buf, vars

  vars = {}
  buf = { mode: { key: 'dir' },
          path,
          dir: path,
          views: [],
          minors: [],
          nest: () => {},
          addMode: key => {
            let mo

            mo = Mode.get(key)
            if (mo && (buf.minors.includes(mo) == 0))
              buf.minors.push(mo)
          },
          rmMode: key => {
            let mo

            mo = Mode.get(key)
            buf.minors = buf.minors.filter(m => (m == mo) == 0)
          },
          vars: key => {
            vars[key] = vars[key] || {}
            return vars[key]
          } }
  return buf
}

function pinBuf
(p, buf, dir) {
  Object.defineProperty(p, 'buf', { value: buf, configurable: 1 })
  Object.defineProperty(p, 'dir', { value: dir, configurable: 1 })
}

// A prompt that asks for one string (chmod, copy, rename, link) nests in the
// pane, and so does one with a file list to show under the line (marked
// copy/rename/chmod/delete): the list is drawn under the question.
function promptBuf
() {
  let p, vars

  p = Pane.current()
  vars = p.buf.vars('prompt')
  if (vars.nest?.promptBuf)
    return vars.nest.promptBuf
  return Area.getByName(Win.current(), 'bred-float')?.tab?.frame?.pane?.buf
}

function mark
(p, names, type) {
  let marked

  marked = DirCommon.getMarked(p.buf)
  names.forEach(name => marked.add(name, type || 'f'))
}

// make the cursor appear over the given entry
function selectEntry
(entry, name) {
  globalThis.document.elementFromPoint = () => ({ dataset: { path: entry, name, type: 'd' } })
}

// record tron calls; opts.dirs exist as dirs, opts.nonEmpty fail non-recursive rm,
// opts.reject names a cmd whose IPC invoke rejects (the main handler threw)
function mockTron
(opts) {
  let calls

  calls = []
  globalThis.tron = { cmd: async (name, args) => {
                        let ch

                        ch = 'mock-' + calls.length
                        calls.push({ ch, name, args })
                        if (opts.reject == name)
                          throw new Error('Error invoking remote method cmd: handler threw')
                        return ch
                      },
                      receive: (ch, cb) => {
                                 let call

                                 call = calls.find(c => c.ch == ch)
                                 if (call.name == 'file.stat')
                                   if (opts.dirs?.includes(call.args))
                                     cb({ err: 0, data: { mode: 0o040000 } })
                                   else
                                     cb({ err: { code: 'ENOENT', message: 'missing' } })
                                 else if (call.name == 'dir.rm') {
                                   let spec

                                   spec = call.args[1]
                                   if (opts.nonEmpty?.includes(call.args[0])
                                       && (spec?.recurse == undefined))
                                     cb({ err: { code: 'ENOTEMPTY', message: 'Directory not empty' } })
                                   else
                                     cb({ err: 0 })
                                 }
                                 else
                                   cb({ err: 0 })
                               },
                      acmd: async name => {
                              if (name == 'peer.get')
                                return { fresh: 1, text: '', version: 0 }
                              return {}
                            },
                      send: () => {},
                      on: () => () => {} }
  return calls
}

// submit the copy/rename prompt, defaulting to its placeholder. A nested
// prompt's callback is the value path; the fake parent buf has no view to put
// a prompt editor in, so going through its mode would ask the buf for text it
// cannot have.
function submit
(name) {
  let buf, vars

  buf = promptBuf()
  vars = Pane.current().buf.vars('prompt')
  if (vars.nest?.promptBuf == buf) {
    vars.nest.cb(name == undefined ? buf.placeholder : name)
    return
  }
  buf.vars('prompt').run(name == undefined ? buf.placeholder : name)
}

// bred.mjs registers this; tests don't load it
Cmd.add('close demand', () => Prompt.close())

repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

tests = {}

// A file must import cleanly on its own. This file imports js/dir-ops.mjs, whose
// graph reaches js/mode.mjs through many intermediate modules -- and `mode.mjs`'s
// own imports lead back to js/wode-mode.mjs. When something loads `mode.mjs`
// first, `wode-mode.mjs` is evaluated inside that pending cycle, so a top-level
// `Mode.setOnSeize()` there reached `setOnSeize` before `let _onSeize` had been
// initialised and threw a TDZ ReferenceError out of the importing module. In one
// mocha process another file happened to evaluate `mode.mjs` first, which is why
// the full suite was green while this file alone was not; the `_onSeize` hook is
// now registered from `WodeMode.init()`, after the cycle has settled.
//
// The child process is the point: importing the module in this process can only
// see the order this file was reached in. A cold `import('./js/mode.mjs')` is the
// case the assertion is about, and no in-process test can make it.
test('import', 'js/mode.mjs evaluates cleanly from a cold process',
     () => {
       let res

       res = spawnSync(process.execPath,
                       [ '--input-type=module', '-e',
                         'import ' + JSON.stringify(join(repoRoot, 'js', 'mode.mjs')) ],
                       { cwd: repoRoot, encoding: 'utf8', timeout: 60000 })
       equal(res.status, 0, res.stderr)
     })

test('nextDir', 'uses the dir shown in the next pane',
     () => {
       equal(DirCommon.nextDir({ next: { buf: fakeDirBuf('/other/dir') } }),
             '/other/dir/')
     })

test('nextDir', 'keeps a trailing slash',
     () => {
       equal(DirCommon.nextDir({ next: { buf: fakeDirBuf('/other/dir/') } }),
             '/other/dir/')
     })

test('nextDir', 'missing when there is no next pane',
     () => {
       equal(DirCommon.nextDir({ next: 0 }), undefined)
     })

test('nextDir', 'missing when the next pane is a file',
     () => {
       equal(DirCommon.nextDir({ next: { buf: { mode: { key: 'ed' } } } }),
             undefined)
     })

test('baseName', 'dir path without a trailing slash',
     () => {
       equal(DirCommon.baseName('/a/mydir'), 'mydir')
     })

test('baseName', 'dir path with a trailing slash',
     () => {
       equal(DirCommon.baseName('/a/mydir/'), 'mydir')
     })

test('baseName', 'file path',
     () => {
       equal(DirCommon.baseName('/a/f.txt'), 'f.txt')
     })

test('expandTilde', 'expands ~ and ~/ only',
     () => {
       let saved

       saved = Loc.home()
       try {
         Loc.homeSet('/home/matt')
         equal(DirCommon.expandTilde('~'), '/home/matt/')
         equal(DirCommon.expandTilde('~/'), '/home/matt/')
         equal(DirCommon.expandTilde('~/x'), '/home/matt/x')
       }
       finally {
         Loc.homeSet(saved)
       }
       equal(DirCommon.expandTilde('~user'), '~user')
       equal(DirCommon.expandTilde('a/b'), 'a/b')
     })

test('abs', 'expands a leading tilde',
     () => {
       let saved

       saved = Loc.home()
       try {
         Loc.homeSet('/home/matt')
         equal(DirCommon.abs('~/', '/here'), '/home/matt/')
         equal(DirCommon.abs('~/x', '/here'), '/home/matt/x')
       }
       finally {
         Loc.homeSet(saved)
       }
       equal(DirCommon.abs('x', '/here'), '/here/x')
       equal(DirCommon.abs('/abs', '/here'), '/abs')
     })

test('copy', 'marked files offer the next pane dir',
     () => {
       let pA, pB, panes

       panes = setupPanes()
       pA = panes.pA
       pB = panes.pB

       pinBuf(pA, fakeDirBuf('/other/dir'), '/other/dir')
       pinBuf(pB, fakeDirBuf('/here'), '/here')
       mark(pB, [ 'a.txt', 'b.txt' ])

       DirOps.copy()

       equal(promptBuf()?.placeholder, '/other/dir/')
     })

test('rename', 'marked files offer the next pane dir',
     () => {
       let pA, pB, panes

       panes = setupPanes()
       pA = panes.pA
       pB = panes.pB

       pinBuf(pA, fakeDirBuf('/other/dir'), '/other/dir')
       pinBuf(pB, fakeDirBuf('/here'), '/here')
       mark(pB, [ 'a.txt', 'b.txt' ])

       DirOps.rename()

       equal(promptBuf()?.placeholder, '/other/dir/')
     })

// Rename is an ordinary action and `Mess.say` already reports its outcome
// (`from ⮞ target`), so its own path must not debug-log the file. It wrote two
// lines naming it: the file object when the prompt opened, and `run from:
// <path>` when it ran -- the same debug-debris shape a link had before ch152.
// The prompt/view machinery logs plenty on its own, which is not this row's.
test('rename', 'a rename does not debug-log the file it renames',
     async () => {
       let before, debug, deadline, hist, pA, pB, panes, texts

       panes = setupPanes()
       pA = panes.pA
       pB = panes.pB

       pinBuf(pA, fakeDirBuf('/other/dir'), '/other/dir')
       pinBuf(pB, fakeDirBuf('/here'), '/here')
       hist = Hist.make('pane-dir-ops')
       pB.buf.vars('dir').hist = hist
       selectEntry('/here/a.txt', 'a.txt')
       mockTron({})

       before = Mess.messages().length
       DirOps.rename()
       submit('b.txt')

       // Rename's IPC answers arrive from setTimeout, so wait for the
       // observable (the say) rather than a fixed sleep, which is a flake on a
       // loaded machine.
       texts = []
       deadline = Date.now() + 2000
       while ((texts.some(t => t.includes('⮞')) == 0) && (Date.now() < deadline)) {
         await wait(10)
         texts = Mess.messages().slice(before).map(m => m.text)
       }

       equal(texts.some(t => t.includes('/here/a.txt ⮞ /here/b.txt')), true,
             'the outcome is reported: ' + texts.join(' | '))
       debug = Mess.messages().slice(before).filter(m => (m.type == 'debug')
                                                         && m.text.includes('/here/a.txt'))
       equal(debug.length, 0, 'and nothing debug-logs the file: ' + debug.map(m => m.text).join(' | '))
     })

test('copy', 'marked files fall back to destination history',
     () => {
       let hist, pA, pB, panes

       panes = setupPanes()
       pA = panes.pA
       pB = panes.pB

       pinBuf(pA, { mode: { key: 'ed' }, views: [] }, '/tmp')
       pinBuf(pB, fakeDirBuf('/here'), '/here')
       hist = Hist.make('dir-ops-test')
       hist.add('/last/dest/')
       pB.buf.vars('dir').hist = hist
       mark(pB, [ 'a.txt', 'b.txt' ])

       DirOps.copy()

       equal(promptBuf()?.placeholder, '/last/dest/')
     })

test('link', 'prompt records the entered name in the dir history',
     async () => {
       let calls, hist, pA, pB, panes

       panes = setupPanes()
       pA = panes.pA
       pB = panes.pB

       pinBuf(pA, fakeDirBuf('/other/dir'), '/other/dir')
       pinBuf(pB, fakeDirBuf('/here'), '/here')
       hist = Hist.make('pane-dir-ops')
       pB.buf.vars('dir').hist = hist
       selectEntry('/here/mydir/')
       calls = mockTron({})

       DirOps.link()
       submit('mylink')
       await wait(30)

       equal(hist.nth(0), 'mylink')
       equal(calls.some(c => (c.name == 'file.ln')
                             && (c.args[0] == '/here/mydir/')
                             && (c.args[1] == 'mylink')), true)
     })

test('link', 'expands a tilde destination',
     async () => {
       let calls, hist, pA, pB, panes, saved

       saved = Loc.home()
       panes = setupPanes()
       pA = panes.pA
       pB = panes.pB

       pinBuf(pA, fakeDirBuf('/other/dir'), '/other/dir')
       pinBuf(pB, fakeDirBuf('/here'), '/here')
       hist = Hist.make('pane-dir-ops')
       pB.buf.vars('dir').hist = hist
       selectEntry('/here/mydir/')
       calls = mockTron({})

       try {
         Loc.homeSet('/home/matt')
         DirOps.link()
         submit('~/')
         await wait(30)

         equal(hist.nth(0), '~/', 'history keeps the raw input')
         equal(calls.some(c => (c.name == 'file.ln')
                               && (c.args[0] == '/here/mydir/')
                               && (c.args[1] == '/home/matt/')), true)
       }
       finally {
         Loc.homeSet(saved)
       }
     })

// The message log is what the user reads when something goes wrong. Making a
// link is an ordinary action, and `Mess.say` already reports its outcome, so the
// success path must add nothing else. It used to write two `file.ln:` lines --
// the from/target both as typed and absolute, and the cwd -- on every link, the
// same debug-debris shape the nest lines had.
test('link', 'a successful link writes no file.ln debug lines',
     async () => {
       let before, debug, deadline, hist, pA, pB, panes, texts

       panes = setupPanes()
       pA = panes.pA
       pB = panes.pB

       pinBuf(pA, fakeDirBuf('/other/dir'), '/other/dir')
       pinBuf(pB, fakeDirBuf('/here'), '/here')
       hist = Hist.make('pane-dir-ops')
       pB.buf.vars('dir').hist = hist
       selectEntry('/here/mydir/')
       mockTron({})

       before = Mess.messages().length
       DirOps.link()
       submit('mylink')

       // The callback runs from a setTimeout, so wait for the observable (the
       // say) rather than for a fixed sleep, which is a flake on a loaded
       // machine.
       texts = []
       deadline = Date.now() + 2000
       while ((texts.some(t => t.includes('⮜⮞')) == 0) && (Date.now() < deadline)) {
         await wait(10)
         texts = Mess.messages().slice(before).map(m => m.text)
       }

       debug = texts.filter(t => t.startsWith('file.ln:'))
       equal(debug.length, 0, 'a link added debug lines: ' + debug.join(' | '))
       equal(texts.some(t => t.includes('⮜⮞')), true,
             'the outcome must still be reported: ' + texts.join(' | '))
     })

// `Tron.cmd`'s reject path calls back with `(err)` and no payload (js/tron.mjs
// lines 49-53), and `cb` runs inside a setTimeout: a failure must be reported as
// a `yell`, because anything else the callback does with the absent payload
// throws from inside the timeout, where it escapes as an uncaught exception and
// the user sees nothing. A successful link is covered by the no-debug-lines test
// above; this one pins the other branch.
test('link', 'reports a failed file.ln instead of throwing',
     async () => {
       let before, hist, pA, pB, panes, saved, yells, uncaught

       uncaught = []
       panes = setupPanes()
       pA = panes.pA
       pB = panes.pB

       pinBuf(pA, fakeDirBuf('/other/dir'), '/other/dir')
       pinBuf(pB, fakeDirBuf('/here'), '/here')
       hist = Hist.make('pane-dir-ops')
       pB.buf.vars('dir').hist = hist
       selectEntry('/here/mydir/')
       mockTron({ reject: 'file.ln' })

       // Mocha has its own uncaughtException listener, and the throw happens in a
       // setTimeout -- so it would be reported as a second failure for this test
       // rather than as this assertion. Take the listeners off for the wait and
       // put them back, so the red is one clean message.
       saved = globalThis.process.listeners('uncaughtException')
       globalThis.process.removeAllListeners('uncaughtException')
       globalThis.process.on('uncaughtException', e => uncaught.push(e))
       // Wait for the observable, not for a clock: the callback runs from a
       // setTimeout, so a fixed sleep is a flake waiting for a loaded machine
       // (this pin parked on the gate's first run for exactly that). Either a
       // yell arrives or an uncaught throw is caught, and both are recorded.
       try {
         let deadline, stopped

         before = Mess.messages().length
         stopped = () => (uncaught.length > 0)
                         || Mess.messages().slice(before).some(m => m.type == 'yell')
         deadline = Date.now() + 2000
         DirOps.link()
         submit('mylink')
         while ((stopped() == 0) && (Date.now() < deadline))
           await wait(10)
       }
       finally {
         globalThis.process.removeAllListeners('uncaughtException')
         saved.forEach(fn => globalThis.process.on('uncaughtException', fn))
       }

       equal(uncaught.length, 0, 'a failed file.ln must not throw: ' + uncaught[0]?.message)
       yells = Mess.messages().slice(before).filter(m => m.type == 'yell')
       equal(yells.some(m => m.text.includes('file.ln: ')), true,
             'the failure must be reported: ' + JSON.stringify(yells.map(m => m.text)))
     })

// set up an unmarked copy/rename of /here/mydir in the current pane
function setupOneDir
(dirPaths) {
  let calls, pA, pB, panes

  panes = setupPanes()
  pA = panes.pA
  pB = panes.pB

  pinBuf(pA, fakeDirBuf('/other/dir'), '/other/dir')
  pinBuf(pB, fakeDirBuf('/here'), '/here')
  pB.buf.vars('dir').hist = Hist.make('pane-dir-ops')
  selectEntry('/here/mydir/')
  calls = mockTron({ dirs: dirPaths })
  return { calls, pA, pB }
}

test('copy', 'unmarked dir copies into the next pane dir',
     async () => {
       let calls, op

       op = setupOneDir([ '/other/dir/' ])
       calls = op.calls

       DirOps.copy()
       equal(promptBuf()?.placeholder, '/other/dir/')

       submit()
       await wait(30)

       equal(calls.some(c => (c.name == 'file.cp')
                             && (c.args[0] == '/here/mydir/')
                             && (c.args[1] == '/other/dir/mydir')), true)
     })

test('copy', 'unmarked dir takes a full path as the new name',
     async () => {
       let calls, op

       op = setupOneDir([])
       calls = op.calls

       DirOps.copy()
       submit('/other/newname')
       await wait(30)

       equal(calls.some(c => (c.name == 'file.cp')
                             && (c.args[0] == '/here/mydir/')
                             && (c.args[1] == '/other/newname')), true)
     })

test('copy', 'unmarked dir refuses an existing dir target',
     async () => {
       let calls, op

       op = setupOneDir([ '/other/dir/', '/other/dir/mydir' ])
       calls = op.calls

       DirOps.copy()
       submit()
       await wait(30)

       equal(calls.some(c => c.name == 'file.cp'), false)
     })

test('rename', 'unmarked dir moves into the next pane dir',
     async () => {
       let calls, mv, op

       op = setupOneDir([ '/other/dir/' ])
       calls = op.calls

       DirOps.rename()
       submit()
       await wait(30)

       mv = calls.find(c => c.name == 'file.mv')
       equal(mv?.args[0], '/here/mydir/')
       equal(mv?.args[1], '/other/dir/mydir')
     })

// The overwrite confirm is a yes/no with nothing to show under the line, so it
// nests in the pane like the single-entry prompts above it (ch187) and the
// single-entry Delete confirm: the question is about the listing you picked the
// entry from, and a float replaced that listing with the question. The two
// marked-file variants list their files through `under` and nest the same way.
//
// `mockTron` answers `file.stat` with ENOENT unless the path is a listed dir, so
// an existing *file* destination needs its own bridge: the same answer minus
// the code, which is what "exists" is to `run`.
function mockExistingDest
() {
  let calls

  calls = []
  globalThis.tron = { cmd: async (name, args) => {
                        let ch

                        ch = 'mock-' + calls.length
                        calls.push({ ch, name, args })
                        return ch
                      },
                      receive: (ch, cb) => {
                                 let call

                                 call = calls.find(c => c.ch == ch)
                                 if (call.name == 'file.stat')
                                   // a regular file: exists, not a dir
                                   cb({ err: 0, data: { mode: 0o100644 } })
                                 else
                                   cb({ err: 0 })
                               },
                      acmd: async name => {
                              if (name == 'peer.get')
                                return { fresh: 1, text: '', version: 0 }
                              return {}
                            },
                      send: () => {},
                      on: () => () => {} }
  return calls
}

// Run the copy/rename prompt's value path and wait for the confirm it raises.
async function overwriteConfirm
(before) {
  let float, p

  await waitFor(() => before.vars('prompt')?.nest?.promptBuf, 3000)
  await wait(20)
  before.vars('prompt').nest.cb('b.txt')
  await waitFor(() => (Area.getByName(Win.current(), 'bred-float') ? 1 : 0)
                     || before.vars('prompt')?.confirm, 3000)
  await wait(100)
  p = Pane.current()
  float = Area.getByName(Win.current(), 'bred-float')
  return { confirm: before.views.find(v => v.ele)?.ele?.querySelector('.bred-confirm-w'),
           float,
           p }
}

test('copy', 'asking to overwrite an existing file asks in the pane',
     async () => {
       let after, before, calls, panes

       panes = setupPanes()
       Object.defineProperty(panes.pB, 'dir', { value: '/here', configurable: 1 })
       panes.pB.buf.vars('dir').hist = Hist.make('pane-dir-ops')
       selectEntry('/here/a.txt', 'a.txt')
       calls = mockExistingDest()

       before = panes.pB.buf
       DirOps.copy()
       after = await overwriteConfirm(before)

       equal(after.float ? 1 : 0, 0, 'the confirm went to a float area')
       equal(after.p.buf == before, true,
             'the pane kept its buffer: the confirm was ' + after.p.buf?.name)
       equal(after.confirm ? 1 : 0, 1, 'the confirm row is not in the pane')
       // answering it is what the confirm is for: yes copies over the file
       Cmd.run('nested yes', before)
       await wait(30)
       equal(calls.some(c => (c.name == 'file.cp')
                             && (c.args[0] == '/here/a.txt')
                             && (c.args[1] == '/here/b.txt')), true)
     })

test('rename', 'asking to overwrite an existing file asks in the pane',
     async () => {
       let after, before, panes

       panes = setupPanes()
       Object.defineProperty(panes.pB, 'dir', { value: '/here', configurable: 1 })
       panes.pB.buf.vars('dir').hist = Hist.make('pane-dir-ops')
       selectEntry('/here/a.txt', 'a.txt')
       mockExistingDest()

       before = panes.pB.buf
       DirOps.rename()
       after = await overwriteConfirm(before)

       equal(after.float ? 1 : 0, 0, 'the confirm went to a float area')
       equal(after.p.buf == before, true,
             'the pane kept its buffer: the confirm was ' + after.p.buf?.name)
       equal(after.confirm ? 1 : 0, 1, 'the confirm row is not in the pane')
       Cmd.run('nested cancel', before)
     })

// set up marked entries in the current pane; opts = { files, dirs, nonEmpty }
function setupMarked
(opts) {
  let calls, pA, pB, panes

  panes = setupPanes()
  pA = panes.pA
  pB = panes.pB

  pinBuf(pA, fakeDirBuf('/other/dir'), '/other/dir')
  pinBuf(pB, fakeDirBuf('/here'), '/here')
  pB.buf.vars('dir').hist = Hist.make('pane-dir-ops')
  mark(pB, opts.files || [])
  mark(pB, opts.dirs || [], 'd')
  calls = mockTron({ nonEmpty: opts.nonEmpty })
  return { calls, pB }
}

test('chmod', 'targets the entry under point, not the topmost',
     async () => {
       let calls, decoy, doc, op

       op = setupOneDir([])
       calls = op.calls

       // a top row that a querySelector-based lookup would wrongly pick
       doc = op.pB.view.ele.ownerDocument
       decoy = doc.createElement('div')
       decoy.className = 'dir-name'
       decoy.setAttribute('data-path', '/here/aaa')
       decoy.setAttribute('data-name', 'aaa')
       op.pB.view.ele.appendChild(decoy)
       selectEntry('/here/mydir/', 'mydir')

       DirOps.chmod()
       submit('755')
       await wait(30)

       equal(calls.some(c => (c.name == 'file.chmod')
                             && (c.args[0] == '755')
                             && (c.args[1] == '/here/mydir')), true)
       equal(calls.some(c => (c.name == 'file.chmod')
                             && (c.args[1] == '/here/aaa')), false)
     })

test('chmod', 'marked entries each get chmodded',
     async () => {
       let calls, op

       op = setupMarked({ files: [ 'a.txt', 'b.txt' ] })
       calls = op.calls

       DirOps.chmod()
       submit('644')
       await wait(30)

       equal(calls.some(c => (c.name == 'file.chmod') && (c.args[1] == '/here/a.txt')), true)
       equal(calls.some(c => (c.name == 'file.chmod') && (c.args[1] == '/here/b.txt')), true)
     })

function recursed
(calls) {
  return calls.filter(c => (c.name == 'dir.rm') && (c.args[1]?.recurse == 1))
}

test('delete', 'marked non-empty dirs ask to recurse',
     async () => {
       let calls, op

       op = setupMarked({ dirs: [ 'd1', 'd2' ],
                          nonEmpty: [ '/here/d1', '/here/d2' ] })
       calls = op.calls

       DirOps.del()
       Cmd.run('nested yes', op.pB.buf)
       await wait(30)

       equal(recursed(calls).length, 0)

       Cmd.run('nested yes', op.pB.buf)
       await wait(30)

       equal(recursed(calls).length, 2)
       equal(DirCommon.getMarked(op.pB.buf).length, 0)
     })

test('delete', 'only non-empty dirs get recursed',
     async () => {
       let calls, op

       op = setupMarked({ files: [ 'f.txt' ],
                          dirs: [ 'd1', 'd2' ],
                          nonEmpty: [ '/here/d2' ] })
       calls = op.calls

       DirOps.del()
       Cmd.run('nested yes', op.pB.buf)
       await wait(30)

       Cmd.run('nested yes', op.pB.buf)
       await wait(30)

       equal(calls.some(c => (c.name == 'file.rm') && (c.args[0] == '/here/f.txt')), true)
       equal(recursed(calls).length, 1)
       equal(recursed(calls)[0].args[0], '/here/d2')
       equal(DirCommon.getMarked(op.pB.buf).length, 0)
     })

test('delete', 'declining recursion keeps non-empty dirs marked',
     async () => {
       let calls, op

       op = setupMarked({ dirs: [ 'd1', 'd2' ],
                          nonEmpty: [ '/here/d2' ] })
       calls = op.calls

       DirOps.del()
       Cmd.run('nested yes', op.pB.buf)
       await wait(30)

       Cmd.run('nested no', op.pB.buf)
       await wait(30)

       equal(recursed(calls).length, 0)
       equal(DirCommon.getMarked(op.pB.buf).has('d2')?.name, 'd2')
       equal(DirCommon.getMarked(op.pB.buf).has('d1'), undefined)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
