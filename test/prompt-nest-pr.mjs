import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Vc from '../js/vc.mjs'
import * as Win from '../js/win.mjs'
import { setupPanes, wait, waitFor } from './pane-helpers.mjs'

// `vc review` asks for a PR number only when the branch has no cached PR. It asks
// for one string and has nothing to show under the line, so it has the same shape
// as Make Dir, JS Expr, Describe Word and the two VC Log searches: it belongs in
// the pane and must leave the buffer you were reading in place. js/vc.mjs called
// `Prompt.ask` with no nest, so the prompt opened as a float in the `bred-float`
// area and the pane's buffer became `Prompt2` -- the VC buffer you were reading
// disappeared behind the question.
//
// The prompt is opened from deep inside two nested Shell.runToString callbacks,
// so the fake tron below answers `git branch --show-current` and `git remote
// get-url origin` the way test/vc-main-up-to-date.mjs does. With no cached PR for
// the branch, the review path reaches the question.

// vc.mjs adds the review command on init, and a suite that runs this file alone
// has not initialised it.
if (Mode.get('VC Log') == undefined)
  Vc.init()

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

function nestOf
(p) {
  let nest, v

  nest = p.buf.vars('prompt').nest
  v = p.view
  return { nest,
           container: v?.ele?.querySelector('.bred-prompt-ask-nest-w'),
           promptView: nest ? v?.nestedViews?.find(nv => nv.buf == nest.promptBuf) : 0 }
}

function prompted
() {
  let p, vars

  p = Pane.current()
  vars = p.buf.vars('prompt')
  return (vars.nest && vars.nest.promptBuf) ? 1 : (vars.run ? 1 : 0)
}

// Either shape counts as "the prompt opened": the fixed one nests the prompt in
// the pane, the base one replaces the buffer with the float.
async function expectNested
(before) {
  let after, float, p, w

  await waitFor(prompted, 3000)
  await wait(100)

  p = Pane.current()
  after = nestOf(p)
  float = Area.getByName(Win.current(), 'bred-float')
  w = after.container

  equal(p.buf == before, true,
        'the pane kept its buffer: the prompt was ' + p.buf.name)
  equal(float ? 1 : 0, 0, 'the prompt went to a float area')
  equal(w ? 1 : 0, 1, 'the prompt has no nested container')
  equal(after.promptView?.ed ? 1 : 0, 1,
        'the prompt buffer is not a view nested in the pane')
  return after
}

// The branch and remote the review path reads before it asks for a PR number.
function answer
(sc, args) {
  let a

  a = args || []
  if (sc == 'git') {
    if ((a[0] == 'branch') && (a[1] == '--show-current'))
      return { stdout: 'feature\n', close: 1, code: 0 }
    if ((a[0] == 'remote') && (a[1] == 'get-url'))
      return { stdout: 'git@github.com:owner/repo.git\n', close: 1, code: 0 }
  }
  return { stdout: '', close: 1, code: 0 }
}

// The renderer side of the bridge for shell commands: `cmd` makes a channel,
// `on` collects the listener, and the answer to each command is emitted to that
// channel's listener.
function fakeGit
(reply) {
  let f

  f = { cmds: [], ons: new Map(), reply: reply || answer }
  f.tron = { cmd: async (name, args) => {
                     f.cmds.push({ name, args })
                     if ((name == 'shell') || (name == 'shell.run')) {
                       let ch

                       ch = args[0]
                       setTimeout(() => {
                         let h

                         h = f.ons.get(ch)
                         if (h)
                           h(f.reply(args[2], args[3]))
                       }, 0)
                       return ch
                     }
                     return { err: 0, ch: 0 }
                   },
             on: (ch, cb) => {
                   f.ons.set(ch, cb)
                   return () => f.ons.delete(ch)
                 },
             receive: () => {},
             send: () => {},
             acmd: async () => ({}) }
  return f
}

test('nest', 'vc review asks for a PR number in the pane instead of replacing its buffer',
     async () => {
       let after, before, f, prev

       setupPanes()
       before = Pane.current().buf
       f = fakeGit()
       prev = globalThis.tron
       globalThis.tron = f.tron
       try {
         Cmd.run('vc review')
         after = await expectNested(before)
       }
       finally {
         globalThis.tron = prev
       }

       Cmd.run('cancel', after.nest.promptBuf)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
