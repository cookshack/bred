import { equal } from 'node:assert/strict'
import * as Area from '../js/Area.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Tab from '../js/tab.mjs'
import { setupPanes } from './pane-helpers.mjs'

// `Cmd` 'close tab' closes the tab the x belongs to, which need not be the
// current tab: the tab bar shows an x on every tab. Closing one therefore has
// two answers, and only the second one moves the editor:
//
//   - closing the current tab shows a neighbour (the tab to its right, or the
//     previous one when it was the last);
//   - closing any other tab leaves the current tab exactly where it was.
//
// The close path called `show()` on the neighbour unconditionally, so the
// second answer was `show()` too and clicking the x on a background tab
// switched the editor to that tab's neighbour.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The boot tab `setupPanes` shows, and one more tab beside it, so a background
// close has a neighbour that is not the current tab. `singleFrame` keeps each
// tab to one frame: only the tab bar matters here.
function threeTabs
() {
  let area

  function addTab
  (name) {
    let buf

    buf = Buf.add(name, 'div', globalThis.document.createElement('div'), '/tmp')
    return Tab.add(area, { singleFrame: 1, buf })
  }

  setupPanes()
  area = Area.getByName(globalThis.bredWin, 'bred-main')
  return { area,
           tabs: [ Tab.current(area), addTab('tab-close-b'), addTab('tab-close-c') ] }
}

function currentTab
(area) {
  return Tab.current(area)
}

test('close', 'closing a background tab leaves the current tab current',
     () => {
       let area, tabs

       ({ area, tabs } = threeTabs())
       // the first tab is current; the third is the one whose x is clicked
       tabs[0].show()
       equal(currentTab(area) == tabs[0], true, 'the first tab is current')
       equal(tabs[2].close(), 0, 'closing a background tab is not the last tab')
       equal(currentTab(area) == tabs[0], true, 'the current tab must not move')
       equal(area.tabs.includes(tabs[2]), false, 'the closed tab is gone')
     })

test('close', 'closing the current tab shows the tab to its right',
     () => {
       let area, tabs

       ({ area, tabs } = threeTabs())
       tabs[0].show()
       equal(tabs[0].close(), 0)
       equal(currentTab(area) == tabs[1], true, 'the right neighbour becomes current')
       equal(area.tabs.includes(tabs[0]), false, 'the closed tab is gone')
     })

test('close', 'closing the current last tab shows the one before it',
     () => {
       let area, tabs

       ({ area, tabs } = threeTabs())
       tabs[2].show()
       equal(tabs[2].close(), 0)
       equal(currentTab(area) == tabs[1], true, 'the left neighbour becomes current')
       equal(area.tabs.includes(tabs[2]), false, 'the closed tab is gone')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
