import { equal } from 'node:assert/strict'

import * as Area from '../js/Area.mjs'
import * as Bred from '../js/bred.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Css from '../js/css.mjs'
import * as Tab from '../js/tab.mjs'
import * as Buf from '../js/Buf.mjs'
import { setupPanes } from './pane-helpers.mjs'

// 'pane close' on the only pane of a side column collapses that column in every
// tab. `Frame.retract` is the method that owns the whole operation: it
// retracts the element, calls `save()` (which writes `frameLeft`/`frameRight` to
// the profile, so the next start restores the collapse), hands the frame's
// width to frame1, and runs `updateSepVisibility` so the separators of the
// closed frames are not drawn. The command called `Css.retract` on the element
// instead, which is only the first of those four, so the column came back on the
// next start and frame1 did not grow into the space.
//
// `pane max` beside it already calls `retract()`; this pins the sibling that
// did not.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// Every `profile.set` the app makes, so a test can see whether the collapse was
// written down. `Tron.cmd1` reaches the fake through `globalThis.tron.cmd`.
function watchProfile
() {
  let saved, base

  saved = []
  base = globalThis.tron
  globalThis.tron = { ...base,
                      cmd: (name, args) => {
                        if (name == 'profile.set')
                          saved.push(args)
                        return Promise.resolve({ err: 0, ch: 0 })
                      } }
  return saved
}

// A full tab -- a left frame, frame1 and three right frames -- in its own main
// area, because `pane close` walks every tab in `win.main` and setupPanes' own
// singleFrame tab sits in the area it hands back.
function fullTab
(s) {
  let boot, area

  area = Area.add(s.frame.tab.area.win, 'bred-pane-close-test')
  area.show()
  boot = Buf.add('boot2', 'div', globalThis.document.createElement('div'), '/tmp')
  return Tab.add(area, { buf: boot })
}

async function settled
() {
  await new Promise(r => setTimeout(r, 20))
}

test('pane close', 'closing the right column writes the collapse to the profile',
     async () => {
       let s, tab, saved, last

       s = setupPanes()
       saved = watchProfile()
       globalThis.bredWin = s.frame.tab.area.win
       tab = fullTab(s)
       equal(Css.has(tab.frameRight.el, 'retracted'), false, 'the right column starts open')

       tab.frameRight.focus()
       Bred.initCmds()
       Cmd.run('pane close', tab.frame1.pane.buf)
       await settled()

       last = saved.filter(a => a[1] == 'frameRight').at(-1)
       equal(Css.has(tab.frameRight.el, 'retracted'), true, 'the frame is retracted')
       equal(last?.[2], 0, 'and the profile is told, so the next start does not bring it back')
     })

test('pane close', 'closing the left column writes the collapse to the profile',
     async () => {
       let s, tab, saved, last

       s = setupPanes()
       saved = watchProfile()
       globalThis.bredWin = s.frame.tab.area.win
       tab = fullTab(s)

       tab.frameLeft.focus()
       Bred.initCmds()
       Cmd.run('pane close', tab.frame1.pane.buf)
       await settled()

       last = saved.filter(a => a[1] == 'frameLeft').at(-1)
       equal(Css.has(tab.frameLeft.el, 'retracted'), true, 'the frame is retracted')
       equal(last?.[2], 0, 'and the profile is told')
     })

test('pane close', 'the closed column hands its width to frame1',
     async () => {
       let s, tab, before

       s = setupPanes()
       watchProfile()
       globalThis.bredWin = s.frame.tab.area.win
       tab = fullTab(s)
       before = parseFloat(tab.frame1.el.dataset.width)

       tab.frameRight.focus()
       Bred.initCmds()
       Cmd.run('pane close', tab.frame1.pane.buf)
       await settled()

       equal(parseFloat(tab.frame1.el.dataset.width) > before, true,
             'frame1 grows by the width the closed frame held')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
