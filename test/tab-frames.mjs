import { deepEqual, equal } from 'node:assert/strict'

import * as Css from '../js/css.mjs'
import * as Tab from '../js/tab.mjs'
import { setupPanes } from './pane-helpers.mjs'

// A new tab starts from the layout of the tab it is opened beside: the frames
// the current tab shows and hides are the frames it shows and hides. `Tab.add`
// builds a full tab with a left frame, frame1 and three right frames, and the
// three right frames collapse independently -- `Frame.save` persists them as
// frameRight, frameRight2 and frameRight3, `js/bred.mjs` restores each one at
// start, and 'toggle frame right' leaves the first expanded while it retracts
// the other two. So the copy has to ask about each one.
//
// The row this pins was filed on the state a reader can see: after one use of
// 'toggle frame right', every new tab showed the two extra right panes again.

let tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// Which of a tab's right frames are retracted, as 1s and 0s.
function retracted
(tab) {
  return tab.framesRight.map(fr => Css.has(fr.el, 'retracted') ? 1 : 0)
}

// A full tab made current, with the right frames at `retractIdx` retracted, and
// the full tab opened from it.
function afterNewTab
(retractIdx) {
  let s, current, next

  s = setupPanes()
  current = Tab.add(s.frame.tab.area, { buf: s.frame.panes[0].buf })
  retractIdx.forEach(i => current.framesRight[i].retract())
  next = Tab.add(s.frame.tab.area, { buf: s.frame.panes[0].buf })
  return { current, next }
}

tests = {}

test('copy', 'the second and third right frames a tab hides are hidden in a new tab too',
     () => {
       let got

       got = afterNewTab([ 1, 2 ])
       deepEqual(retracted(got.current), [ 0, 1, 1 ], 'the tab the new one is opened from')
       deepEqual(retracted(got.next), [ 0, 1, 1 ], 'a new tab copies which right frames are hidden')
     })

test('copy', 'collapsing only the first right frame does not hide the other two in a new tab',
     () => {
       let got

       got = afterNewTab([ 0 ])
       deepEqual(retracted(got.current), [ 1, 0, 0 ], 'the tab the new one is opened from')
       deepEqual(retracted(got.next), [ 1, 0, 0 ], 'only the frame the current tab hides is hidden')
     })

// A tab switch can change which right frames are open, so the top bar's toggle
// is re-synced from the newly shown tab's frame1.
test('copy', 'showing a tab re-syncs the top bar toggle',
     () => {
       let calls, s, a, b

       s = setupPanes()
       a = Tab.add(s.frame.tab.area, { buf: s.frame.panes[0].buf })
       b = Tab.add(s.frame.tab.area, { buf: s.frame.panes[0].buf })
       calls = 0
       s.frame.tab.area.win.syncDragSpacer = () => calls++
       a.show()
       equal(calls, 1, 'the shown tab decides where the toggle sits')
       b.show()
       equal(calls, 2, 'and the next one re-syncs again')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
