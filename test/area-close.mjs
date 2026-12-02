import { equal } from 'node:assert/strict'
import * as Area from '../js/Area.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Tab from '../js/tab.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

// A pane owns its view, so an area that goes away takes the views its panes
// held with it. `tab.close` learned this (`test/tab-close.mjs`): removing the
// DOM alone left the view `ready`, still carrying the element it was drawn
// into, and still in `buf.views`, so `buf.anyView()` handed back a view nothing
// showed. `area.close` is the other path that removes a tab's markup, and it
// did not close the views.
//
// The reachable case is the float area: `Prompt.demand`/`demandBuf`/`ask` each
// close whatever `bred-float` area exists before building their own, and
// `demandBuf` (query-replace) puts a real tab with a real buffer in that area.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The boot `bred-main` area `setupPanes` builds, plus a float area holding one
// tab, which is the shape `Prompt.demandBuf` leaves behind.
function floatArea
() {
  let area, buf, tab

  setupPanes()
  Tab.init()
  buf = Buf.add('area-close', 'div', globalThis.document.createElement('div'), '/tmp')
  area = Area.add(globalThis.bredWin, 'bred-float')
  tab = Tab.add(area, { singleFrame: 1, buf })
  return { area, buf, tab }
}

test('close', 'closing an area closes the views its panes held',
     async () => {
       let area, buf, tab, view, closed

       ({ area, buf, tab } = floatArea())
       view = tab.pane().view
       await waitFor(() => view.ready, 2000)
       closed = 0
       view.onClose(() => closed += 1)
       equal(area.close(), 0, 'the float area closes, since bred-main remains')
       equal(globalThis.bredWin.areas.includes(area), false, 'the area is gone')
       equal(closed, 1, 'the view\'s close handlers run')
       equal(view.ele, undefined, 'a closed view has no element')
       equal(buf.anyView(), 0, 'the buffer has no view left to draw into')
     })

test('close', 'a buffer shown after its float area closed gets a live view',
     async () => {
       let area, buf, tab, stale, second, view

       ({ area, buf, tab } = floatArea())
       stale = tab.pane().view
       await waitFor(() => stale.ready, 2000)
       equal(area.close(), 0)
       // the same buffer, shown in the main area's pane afterwards
       second = Tab.add(Area.getByName(globalThis.bredWin, 'bred-main'), { singleFrame: 1, buf })
       view = second.pane().view
       await waitFor(() => view.ready, 2000)
       equal(second.el.contains(buf.anyView().ele), true,
             'anyView is drawn inside the tab that is on screen')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
