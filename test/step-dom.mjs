import { equal } from 'node:assert/strict'

import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Mess from '../js/mess.mjs'
import * as Pane from '../js/Pane.mjs'
import * as Step from '../ext/step/step.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// `Dom` means the whole document: ext/step/step.mjs registers it with
// `Buf.add('Dom', 'Dom', divW(), p.dir)` and no `vars`, and its `viewInit` is
// written for the `Dom Right` path, where `vars('dom').id` names the node to
// open on the way down. `Buf.vars(key)` answers a fresh `{}` for a key nobody
// set, so `id` is undefined and `id.split('.')` threw a TypeError out of
// View.make -- the command did not draw a tree, it threw. `Dom Right` reached
// the same throw when the click found no element, because `domRight(undefined)`
// leaves the id undefined too.
//
// The rule the test pins: a `viewInit` that reads a var has to render for the
// caller that does not set it, and the answer here is the whole tree with
// nothing expanded.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// The Dom view draws its rows from `document.documentElement`, so it needs the
// document the harness installed and nothing else.
function drawnRows
(p) {
  return p.buf.views[0]?.ele?.querySelectorAll('.dom-el')?.length || 0
}

test('dom', 'the Dom command draws the tree instead of throwing',
     async () => {
       let p, rows

       setupPanes()
       Step.init()

       Cmd.run('Dom')
       await waitFor(() => Pane.current()?.buf?.mode?.key == 'dom', 2000)

       p = Pane.current()
       rows = drawnRows(p)
       equal(rows > 0, true,
             'the Dom view drew ' + rows + ' rows')
     })

test('dom', 'a Dom buffer with no id var renders the whole tree collapsed',
     async () => {
       let p

       setupPanes()
       Step.init()

       Cmd.run('Dom')
       await waitFor(() => Pane.current()?.buf?.mode?.key == 'dom', 2000)

       p = Pane.current()
       // no id means nothing is expanded on the way down, so no row can be
       // marked active and no child list is open
       equal(p.buf.views[0].ele.querySelectorAll('.dom-active').length, 0,
             'an id-less Dom view expands no node')
     })

// The defect: `Enter` in a Dom buffer is bound to `expand`, which is the click
// handler that `data-run="expand"` calls on a row's `.dom-el-pm` cell. A
// keydown's target is the focused pane, which carries no `data-id`, so
// `expand()` tossed 'Missing id' out of `Em.handle` and the whole key did
// nothing but leave a yell and a backtrace in the user's Messages log.
//
// The rule the test pins: a key binding has to run a command that works from
// the keyboard, where the event names no clicked row. `Enter` over a row means
// that row, found the way every other div buffer finds it -- through the point.
test('dom', 'Enter expands the row under the point instead of throwing',
     async () => {
       let p, view, pm, before, threw, enter

       setupPanes()
       Step.init()

       Cmd.run('Dom')
       await waitFor(() => Pane.current()?.buf?.mode?.key == 'dom', 2000)

       p = Pane.current()
       view = p.view
       // the point sits over the first row's plus/minus cell, as it does over
       // the row a wheel or a click has carried the cursor to
       pm = view.ele.querySelector('.dom-el-pm')
       view.point.over = () => pm

       before = Mess.messages().length
       threw = 0
       // a keydown: `we.e` is the event, its target is the focused element
       enter = { mouse: 0,
                 e: { key: 'Enter',
                      target: view.ele,
                      preventDefault
                      () {
                      } },
                 buf: p.buf }
       try {
         Em.handle(enter,
                   view)
       }
       catch (err) {
         threw = 1
         equal(err.message, 'never: Enter threw ' + err.message)
       }

       equal(threw, 0, 'Enter in a Dom buffer threw')
       equal(Mess.messages().slice(before).filter(m => m.type == 'yell').length, 0,
             'Enter wrote a yell to the message log: ' +
             Mess.messages().slice(before).map(m => m.text).join(' | '))
       equal(Mess.messages().slice(before).filter(m => m.text == 'Backtrace:').length, 0,
             'Enter wrote a backtrace to the message log')
       equal(view.ele.querySelectorAll('.dom-el-ch').length > 0, true,
             'Enter expanded no node')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
