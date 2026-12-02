import { equal } from 'node:assert/strict'

import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as DirCommon from '../js/dir-common.mjs'
import * as DirOps from '../js/dir-ops.mjs'
import * as Mess from '../js/mess.mjs'
import * as Mode from '../js/mode.mjs'
import { setupPanes, wait } from './pane-helpers.mjs'

// The message log is what the user reads when something goes wrong, so diffing
// two files must not add to it. `d()` is not silent: it pushes a 'debug' message
// that js/about.mjs draws like any other, and js/dir-ops.mjs imports it live from
// mess.mjs. `equal()` wrote `d('one: ' + one)` and `d('two: ' + two)` before
// spawning the diff, so every `=` in a Dir buffer put both paths in the log as
// tracing. The same shape as the link and rename debris (ch152, ch157).
//
// The pin also asserts the diff itself: a test that only counts messages would
// pass if `equal` stopped starting one.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// A dir buf only has to answer `vars` and carry the two marks; `equal` reads no
// view, and the Shell buffer it opens is built on the real panes.
function fakeDirBuf
(path) {
  let vars

  vars = {}
  return { mode: { key: 'dir' },
           path,
           dir: path,
           views: [],
           nest: () => {},
           vars: key => {
             vars[key] = vars[key] || {}
             return vars[key]
           } }
}

function pinBuf
(p, buf, dir) {
  Object.defineProperty(p, 'buf', { value: buf, configurable: 1 })
  Object.defineProperty(p, 'dir', { value: dir, configurable: 1 })
}

function mark
(p, names) {
  let marked

  marked = DirCommon.getMarked(p.buf)
  names.forEach(name => marked.add(name, 'f'))
}

// `equal` is not exported; the command is what `=` runs, so install it on the
// Dir mode the way js/dir.mjs does at startup.
function installDir
() {
  let mo

  mo = Mode.get('Dir') || Mode.add('Dir', {})
  DirOps.init(mo)
  return mo
}

// The debug messages js/dir-ops.mjs added since `before`, as text, so a failure
// names the line rather than only its count.
function dirOpsDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => (m.type == 'debug') && String(m.file).endsWith('js/dir-ops.mjs'))
    .map(m => m.text)
}

test('equal log', 'diffing two marked files writes no DIR-OPS debug line',
     async () => {
       let before, debris, panes, shell

       panes = setupPanes()
       pinBuf(panes.pA, fakeDirBuf('/other/dir'), '/other/dir')
       pinBuf(panes.pB, fakeDirBuf('/here'), '/here')
       mark(panes.pB, [ 'a.txt', 'b.txt' ])
       installDir()

       before = Mess.messages().length
       Cmd.runMo('equal', 'Dir')
       await wait(200)

       shell = Buf.find(b => b.name.startsWith('SC: diff -u '))
       equal(shell == undefined, false, 'the diff was started')
       debris = dirOpsDebris(before)
       equal(debris.length, 0, 'diffing wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
