import { equal } from 'node:assert/strict'
import * as Area from '../js/Area.mjs'
import * as Bred from '../js/bred.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Tab from '../js/tab.mjs'
import { setupPanes, waitFor } from './pane-helpers.mjs'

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
  // Tab.add numbers tabs from `lastId`, which the app sets in Tab.init at
  // startup; without it every id `add` gives is NaN and the x names no tab.
  Tab.init()
  area = Area.getByName(globalThis.bredWin, 'bred-main')
  return { area,
           tabs: [ Tab.current(area), addTab('tab-close-b'), addTab('tab-close-c') ] }
}

function currentTab
(area) {
  return Tab.current(area)
}

// The x `Tab.add` puts on every tab. Its `data-tabid` is what names the tab
// whose close was clicked.
function closeX
(tab) {
  return tab.elBar.querySelector('[data-tabid]')
}

// The wrapped event `Em.handle` passes to a command run from a click on
// `data-run`: `we.e` is the DOM event, so the element clicked is `we.e.target`
// and `we.e` itself has no `dataset`. The command has to reach the tab id
// through the target, or it cannot tell which x was clicked.
function clickOn
(el) {
  return { mouse: 1, name: 'Left', e: { target: el } }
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

// `close tab` lives in js/bred.mjs and is registered by `Bred.initCmds`, which
// only a started window runs, so a test that runs the command asks for it. It
// is idempotent: every test that needs the command registers it again.
test('close', 'the x on a background tab closes that tab',
     () => {
       let area, tabs

       ({ area, tabs } = threeTabs())
       Bred.initCmds()
       globalThis.bredWin.main = area
       tabs[0].show()
       Cmd.run('close tab', tabs[0].buf, 0, clickOn(closeX(tabs[2])))
       equal(area.tabs.includes(tabs[2]), false, 'the tab whose x was clicked is closed')
       equal(area.tabs.includes(tabs[0]), true, 'the current tab stays open')
       equal(currentTab(area) == tabs[0], true, 'and stays current')
     })

// A click can outlive its tab: the x is in the DOM when the tab it names has
// already gone, and a stale id must close nothing, not throw.
test('close', 'an x naming a tab that is gone closes nothing',
     () => {
       let area, tabs, x

       ({ area, tabs } = threeTabs())
       Bred.initCmds()
       globalThis.bredWin.main = area
       tabs[0].show()
       x = globalThis.document.createElement('div')
       x.dataset.tabid = '999'
       Cmd.run('close tab', tabs[0].buf, 0, clickOn(x))
       equal(area.tabs.includes(tabs[0]), true, 'the current tab is not closed')
       equal(currentTab(area) == tabs[0], true, 'and stays current')
     })

// `M-x close tab` has no click to name a tab, and `we` is then undefined: the
// command reads the id through `we`, so it must not dereference it unguarded.
test('close', 'run with no event, it closes the current tab',
     () => {
       let area, tabs

       ({ area, tabs } = threeTabs())
       Bred.initCmds()
       globalThis.bredWin.main = area
       tabs[0].show()
       Cmd.run('close tab', tabs[0].buf, 0)
       equal(area.tabs.includes(tabs[0]), false, 'the current tab is closed')
       equal(currentTab(area) == tabs[1], true, 'its right neighbour becomes current')
     })

// A pane owns its view, and a tab that goes away takes its panes with it, so
// closing a tab has to close those views too. Removing the DOM alone left every
// view open: still `ready`, still carrying the element it was drawn into, and
// still in `buf.views`. A browse view is closed by its own `view.onClose`
// handler, which is where its BrowserView is closed, so that was never called.
// And `buf.anyView()` kept handing back the editor of the tab that no longer
// existed, which is what `Ed.append` writes through: a buffer reopened in
// another tab sat on screen without taking the output.
function viewOf
(tab) {
  return tab.pane().view
}

test('close', 'closing a tab closes the views its panes held',
     async () => {
       let tabs, view, closed

       ({ tabs } = threeTabs())
       view = viewOf(tabs[1])
       await waitFor(() => view.ready, 2000)
       closed = 0
       view.onClose(() => closed += 1)
       equal(tabs[1].close(), 0)
       equal(closed, 1, 'the view\'s close handlers run')
       equal(view.ele, undefined, 'a closed view has no element')
       equal(view.buf.anyView(), 0, 'the buffer has no view left to draw into')
     })

test('close', 'a buffer reopened after its tab closed draws into the new pane',
     async () => {
       let area, tabs, stale, second, view

       ({ area, tabs } = threeTabs())
       stale = viewOf(tabs[1])
       await waitFor(() => stale.ready, 2000)
       equal(tabs[1].close(), 0)
       second = Tab.add(area, { singleFrame: 1, buf: stale.buf })
       view = viewOf(second)
       await waitFor(() => view.ready, 2000)
       equal(stale.buf.anyView() == view, true, 'anyView is the view of the pane on screen')
       // `View.make` may reuse the closed view, so identity is not the point:
       // what must be true is that the view anyView names is drawn inside the
       // new tab, not into the element the closed tab took away with it.
       equal(second.el.contains(stale.buf.anyView().ele), true,
             'and that view sits in the tab that is on screen')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
