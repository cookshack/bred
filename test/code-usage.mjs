import { equal } from 'node:assert/strict'
import * as CodeUtil from '../ext/code/util.mjs'
import * as Ui from '../ext/code/ui.mjs'
import { setupDom } from './dom-help.mjs'

let tests

tests = {}

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// The under-bar usage element of a code buffer, with just enough buf for
// updateUsage: views[].eleOrReserved.querySelector and vars('code').
function makeUsage
(state) {
  let el, buf

  el = globalThis.document.createElement('div')
  buf = { vars: name => (state[name] = state[name] || {}),
          views: [ { eleOrReserved: { querySelector: sel => (sel == '.code-under-usage' ? el : null) } } ] }
  return { el, buf, state }
}

function inMinutes
(mins) {
  return { percentRemaining: 95,
           nextRegenPercent: 2,
           nextRegenAt: new Date(Date.now() + (mins * 60000)).toISOString() }
}

test('updateUsage', 'synthetic draws the weekly pool left and the next tick',
     () => {
       let u, rows

       setupDom()
       u = makeUsage({})
       rows = CodeUtil.syntheticUsage({ planWeeklyLimit: inMinutes(179) })
       Ui.updateUsage(u.buf, rows)
       equal(u.el.textContent, 'wk:95% +2%:2h59m', 'remaining first, wait for the tick second')
       equal(u.el.querySelector('span').className, '', 'a healthy pool is not coloured')
       equal(u.el.dataset.hover, undefined, 'nothing to say that the line does not')
     })

test('updateUsage', 'a nearly empty pool is critical',
     () => {
       let u, rows, weekly

       setupDom()
       u = makeUsage({})
       weekly = { percentRemaining: 8.6,
                  nextRegenPercent: 2,
                  nextRegenAt: new Date(Date.now() + (41 * 60000)).toISOString() }
       rows = CodeUtil.syntheticUsage({ planWeeklyLimit: weekly })
       Ui.updateUsage(u.buf, rows)
       equal(u.el.textContent, 'wk:9% +2%:41m')
       equal(u.el.querySelector('span').className, 'code-usage-crit', 'remaining is low, so the ramp flips')
     })

test('updateUsage', 'the wait takes the percentage colour',
     () => {
       let u, rows, weekly

       setupDom()
       u = makeUsage({})
       weekly = { percentRemaining: 8.6,
                  nextRegenPercent: 2,
                  nextRegenAt: new Date(Date.now() + (41 * 60000)).toISOString() }
       rows = CodeUtil.syntheticUsage({ planWeeklyLimit: weekly })
       Ui.updateUsage(u.buf, rows)
       equal(u.el.children.length, 2)
       equal(u.el.children[0].className, 'code-usage-crit')
       equal(u.el.children[1].className, 'code-usage-crit', 'one reading, so one colour')
     })

test('updateUsage', 'a full pool has no tick to wait for',
     () => {
       let u, rows, weekly

       setupDom()
       u = makeUsage({})
       weekly = { percentRemaining: 100,
                  nextRegenPercent: 2,
                  nextRegenAt: new Date(Date.now() + (179 * 60000)).toISOString() }
       rows = CodeUtil.syntheticUsage({ planWeeklyLimit: weekly })
       Ui.updateUsage(u.buf, rows)
       equal(u.el.textContent, 'wk:100%', 'regenerating a full pool says nothing')
     })

test('updateUsage', 'goat still draws used percentages, with the hover table',
     () => {
       let u, rows

       setupDom()
       u = makeUsage({})
       rows = CodeUtil.goatUsage({ windowLimits: { weekly: { used: 14, cap: 35 } } }, '', '')
       Ui.updateUsage(u.buf, rows)
       equal(u.el.textContent, '40%')
       equal(u.el.dataset.hover.includes('1w'), true, 'the weekly window keeps its hover')
     })

test('updateUsage', 'no usage clears the slot and the hover',
     () => {
       let u

       setupDom()
       u = makeUsage({})
       Ui.updateUsage(u.buf, 0)
       equal(u.el.textContent, '')
       equal(u.el.dataset.hover, undefined)
     })

// The countdown is drawn from an absolute timestamp, so looking at the line
// redraws it. That is the only thing that keeps it honest between refreshes,
// since there is no timer.
test('updateUsage', 'mouseenter redraws from the cached rows',
     () => {
       let u, rows

       setupDom()
       u = makeUsage({})
       rows = CodeUtil.syntheticUsage({ planWeeklyLimit: inMinutes(59) })
       u.state.code = { usage: rows }
       Ui.updateUsage(u.buf, rows)
       equal(u.el.textContent, 'wk:95% +2%:59m')
       equal(typeof u.el.onmouseenter, 'function')
       u.el.onmouseenter()
       equal(u.el.textContent, 'wk:95% +2%:59m', 'same rows, same wait')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
