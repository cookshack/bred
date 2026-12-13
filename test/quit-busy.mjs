import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Bred from '../js/bred.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Ext from '../js/ext.mjs'
import * as Win from '../js/win.mjs'
import { setupPanes, wait } from './pane-helpers.mjs'

// A quit with an agent working asks first, and before the save confirm: the
// quit throws the turn away and no save can get it back, while "kick it off and
// then decide about the files" is a question the reader does not have to answer
// twice. js/bred.mjs reads the rows from the live extension registry
// (`Ext.get('code')`), so a fake there is the whole fixture: no code buffer, no
// container, just the question and the answer it leads to.

let inited, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

inited = 0
tests = {}

function setup
() {
  let ctl

  setupPanes()
  if (inited == 0) {
    // The commands are js/bred.mjs's own and only a started window registers
    // them; `initCmds` is idempotent, so the first test does it for the rest.
    Bred.initCmds()
    inited = 1
  }
  Ext._internals.reset()
  ctl = { exits: 0,
          relaunches: 0,
          saves: 0 }
  // The real ones reach the main process. What matters here is which of them a
  // question leads to, and how often.
  Cmd.add('exit', () => ctl.exits++)
  Cmd.add('relaunch', () => ctl.relaunches++)
  Cmd.add('save and exit', () => ctl.saves++)
  Cmd.add('save and relaunch', () => ctl.saves++)
  return ctl
}

function float
() {
  return Area.getByName(Win.current(), 'bred-float') ? 1 : 0
}

function busy
() {
  Ext._internals.put('code', { busyAgents: () => [ [ 'CO /a', 'Fix the parser' ] ] })
}

function modified
(name) {
  globalThis.bred._shared().buf.buffers.push({ name,
                                               path: '/tmp/' + name,
                                               file: true,
                                               modified: 1 })
}

test('quit', 'an idle editor exits straight away',
     () => {
       let ctl

       ctl = setup()
       Cmd.run('quit')
       equal(ctl.exits, 1, 'no agent and no modified file needs no question')
       equal(float(), 0)
     })

test('quit', 'a busy agent asks before the quit',
     async () => {
       let ctl

       ctl = setup()
       busy()
       Cmd.run('quit')
       await wait(20)
       equal(ctl.exits, 0, 'the quit waits for the answer')
       equal(float(), 1, 'the question opened')
       Cmd.run('no')
       await wait(20)
       equal(ctl.exits, 0, 'no leaves the editor running')
       Cmd.run('quit')
       Cmd.run('yes')
       await wait(20)
       equal(ctl.exits, 1, 'yes runs the quit it was warning about')
     })

test('quit', 'the save confirm comes after the agent confirm',
     async () => {
       let ctl

       ctl = setup()
       busy()
       modified('a.txt')
       Cmd.run('quit')
       Cmd.run('yes')
       await wait(20)
       equal(ctl.saves, 0, 'saving waits for the files question')
       equal(float(), 1, 'the files question is the one now open')
       Cmd.run('yes')
       await wait(20)
       equal(ctl.saves, 1, 'the second yes saves and exits')
       equal(ctl.exits, 0)
     })

test('restart', 'asks too, and yes relaunches',
     async () => {
       let ctl

       ctl = setup()
       busy()
       Cmd.run('restart')
       Cmd.run('yes')
       await wait(20)
       equal(ctl.relaunches, 1, 'yes runs the restart it was warning about')
       equal(ctl.exits, 0)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
