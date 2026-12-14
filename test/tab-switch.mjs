import { equal } from 'node:assert/strict'
import * as Area from '../js/Area.mjs'
import * as Bred from '../js/bred.mjs'
import * as Buf from '../js/Buf.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Tab from '../js/tab.mjs'
import { setupPanes } from './pane-helpers.mjs'

// `Cmd` 'switch to tab' shows the tab a click names. The command is on the tab
// bar element (`.tabbar-tab`, which carries `data-id`), but a click lands on
// whichever cell is under the pointer, and `js/Em.mjs`'s `weRun` hands the
// command the raw event: it climbs to the `data-run` ancestor for *which*
// command to run and passes `we` through unchanged. `.tabbar-tab-name` is
// `pointer-events: none` (css/bred.css), so a click on the name reaches the
// bar; `.tabbar-tab-icon` is a div of its own with no id, so a click on a tab's
// icon ran the right command with no id and nothing switched, while the same
// click on the name worked.

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The boot tab `setupPanes` shows, and two more beside it: `singleFrame` keeps
// each tab to one frame, and only the tab bar matters here.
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
  // startup; without it every id `add` gives is NaN.
  Tab.init()
  area = Area.getByName(globalThis.bredWin, 'bred-main')
  return { area,
           tabs: [ Tab.current(area), addTab('tab-switch-b'), addTab('tab-switch-c') ] }
}

// The wrapped event `Em.handle` passes to a command run from a click on
// `data-run`: `we.e` is the DOM event, so the element clicked is `we.e.target`.
function clickOn
(el) {
  return { mouse: 1, name: 'Left', e: { target: el } }
}

// What the pointer lands on for a click on a tab's icon: css/bred.css gives
// `.tabbar-tab-icon > img` `pointer-events: none`, so the hit test stops at the
// icon div, which carries neither `data-run` nor `data-id`.
function iconOf
(tab) {
  return tab.elBar.querySelector('.tabbar-tab-icon')
}

test('switch', 'a click on a tab\'s icon switches to that tab',
     () => {
       let area, tabs

       ({ area, tabs } = threeTabs())
       Bred.initCmds()
       globalThis.bredWin.main = area
       tabs[0].show()
       Cmd.run('switch to tab', tabs[0].buf, 0, clickOn(iconOf(tabs[2])))
       equal(Tab.current(area) == tabs[2], true, 'the tab whose icon was clicked is shown')
     })

// The bar itself already worked and must keep working: this is the climb's
// other half, not a restatement of the fix.
test('switch', 'a click on the tab bar switches to that tab',
     () => {
       let area, tabs

       ({ area, tabs } = threeTabs())
       Bred.initCmds()
       globalThis.bredWin.main = area
       tabs[0].show()
       Cmd.run('switch to tab', tabs[0].buf, 0, clickOn(tabs[1].elBar))
       equal(Tab.current(area) == tabs[1], true, 'the tab whose bar was clicked is shown')
     })

// `M-x switch to tab` has no click naming a tab and `we` is then undefined, so
// the command must not dereference it unguarded.
test('switch', 'run with no event, the current tab stays',
     () => {
       let area, tabs

       ({ area, tabs } = threeTabs())
       Bred.initCmds()
       globalThis.bredWin.main = area
       tabs[0].show()
       Cmd.run('switch to tab', tabs[0].buf, 0)
       equal(Tab.current(area) == tabs[0], true, 'nothing moves without a click')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
