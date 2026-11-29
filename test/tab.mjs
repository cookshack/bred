import { equal } from 'node:assert/strict'

import * as Css from '../js/css.mjs'
import * as Tab from '../js/tab.mjs'

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// `Css.has` and `Css.add` are the whole DOM surface this exercises, and both go
// through `classList`, so a local fake keeps the test independent of whichever
// document an earlier file in the same mocha process left on globalThis.
class FakeClassList {
  constructor
  () {
    this.names = new Set()
  }

  add
  (...names) {
    names.forEach(n => this.names.add(n))
  }

  remove
  (...names) {
    names.forEach(n => this.names.delete(n))
  }

  contains
  (name) {
    return this.names.has(name)
  }
}

function el
() {
  return { classList: new FakeClassList() }
}

// Tab.add builds frames and panes, which is far more than the fallback needs:
// it reads `area.tabs`, their `el` and their `elBar`, and nothing else.
function tab
() {
  return { el: el(), elBar: el(), frames: [] }
}

function area
(...tabs) {
  return { tabs }
}

// `Tab.current` finds a tab by `current` on the tab bar, and `tab.show` removes
// it from the old bar and adds it to the new one. Its fallback used to mark the
// tab's content element instead, which no reader consults: the function returned
// tabs[0] while the finder's own predicate stayed false, so the next call fell
// back again and `show` could not retract the previous bar.
test('current', 'the fallback makes tabs[0] current on its bar',
     () => {
       let a, t0, t1

       t0 = tab()
       t1 = tab()
       a = area(t0, t1)
       equal(Tab.current(a), t0)
       equal(Css.has(t0.elBar, 'current'), true, 'the bar carries current')
       equal(Css.has(t0.el, 'current'), false, 'the content element does not')
     })

test('current', 'the fallback is permanent, so the next read finds the tab on its bar',
     () => {
       let a, t0, t1

       t0 = tab()
       t1 = tab()
       a = area(t0, t1)
       Tab.current(a)
       equal(Css.has(t0.elBar, 'current'), true)
       // the first call's mark must satisfy the finder, not just its return value
       equal(Tab.current(a), t0)
       equal(Css.has(t0.elBar, 'current'), true)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
