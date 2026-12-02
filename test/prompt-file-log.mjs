import { equal } from 'node:assert/strict'
import * as Cmd from '../js/cmd.mjs'
import * as Mess from '../js/mess.mjs'
import * as Open from '../js/open.mjs'
import * as Pane from '../js/Pane.mjs'
import * as View from '../js/view.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// The Open prompt (C-x C-f) writes a `refresh: <path>` line into the user's
// message log on open and again on every keystroke. `d()` is not silent: it
// pushes a 'debug' message that js/about.mjs draws like any other, so typing a
// path fills the Messages buffer with the path being typed -- the same
// debug-debris shape ch151's switch prompt and ch156's ed commands had. The
// prompt's own job is to list the directory, not to narrate it.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

Open.init()

// `dir.get` answers with a fixed listing; every other channel goes to the base
// fake. The names are what the listing draws, and the prompt refreshes from
// them on open and on every buffer change.
function mockDirGet
() {
  let base, data

  base = globalThis.tron
  data = [ { name: 'a.txt', stat: { mode: 0o100644, size: 1, mtimeMs: 1 }, hidden: 0, bak: 0 },
           { name: 'b.txt', stat: { mode: 0o100644, size: 1, mtimeMs: 1 }, hidden: 0, bak: 0 } ]
  globalThis.tron = { ...base,
                      cmd: async (name, args) => (name == 'dir.get' ? 'dir-get-ch' : base.cmd(name, args)),
                      receive: (ch, cb) => (ch == 'dir-get-ch' ? cb({ err: 0, data }) : base.receive(ch, cb)) }
}

// The debug messages js/prompt-file.mjs added since `before`, as text.
function refreshDebris
(before) {
  return Mess.messages()
    .slice(before)
    .filter(m => (m.type == 'debug')
                 && String(m.file).endsWith('js/prompt-file.mjs')
                 && String(m.text).startsWith('refresh: '))
    .map(m => m.text)
}

// The rows the Open prompt currently lists.
function rows
(p) {
  return p.view.ele.querySelectorAll('.bred-open-under-f').length
}

function type
(p, text) {
  let v

  v = View.current(p)
  v.ed.dispatch({ changes: { from: 0, insert: text }, selection: { anchor: text.length } })
}

async function openPrompt
(pB) {
  let p

  mockDirGet()
  Cmd.run('open file', pB.buf)
  await waitFor(() => Pane.current()?.buf?.name == 'Open', 2000)
  p = Pane.current()
  // The listing is the observable that refresh() ran, so wait on it rather than
  // a fixed sleep, which is a flake on a loaded machine.
  await waitFor(() => rows(p) == 2, 2000)
  return p
}

test('log', 'opening the Open prompt writes no refresh debug lines',
     async () => {
       let before, debris, panes, p

       panes = setupPanes()
       mockDirGet()
       before = Mess.messages().length
       Cmd.run('open file', panes.pB.buf)
       await waitFor(() => Pane.current()?.buf?.name == 'Open', 2000)
       p = Pane.current()
       await waitFor(() => rows(p) == 2, 2000)

       debris = refreshDebris(before)
       equal(debris.length, 0, 'opening the prompt wrote: ' + debris.join(' | '))
     })

test('log', 'typing in the Open prompt writes no refresh debug lines',
     async () => {
       let before, debris, panes, p

       panes = setupPanes()
       p = await openPrompt(panes.pB)

       before = Mess.messages().length
       type(p, 'a')
       // Typing 'a' filters the two names down to `a.txt`, which is the
       // observable that the keystroke refreshed the listing.
       await waitFor(() => rows(p) == 1, 2000)

       debris = refreshDebris(before)
       equal(debris.length, 0, 'typing wrote: ' + debris.join(' | '))
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
