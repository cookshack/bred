import { equal } from 'node:assert/strict'
import { setupDom } from './dom-help.mjs'
import { create } from '../js/dom.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Em from '../js/Em.mjs'
import * as Mode from '../js/mode.mjs'
import * as Clock from '../ext/clock/clock.mjs'

let tests, intervals, realSI, realCI, next

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

tests = {}

// A Clock view draws a clock and keeps it current with a one-second interval.
// The interval belongs to the view: closing the buffer closes its views, and
// js/view.mjs `close` runs every `onClose` hook so the work can stop with it.
// The mode's own `free()` only takes back the mini-panel timer, which is why a
// view timer has to be stopped from the view.
//
// Timers are replaced rather than waited on: what matters here is which handles
// are still live, not that a second elapsed. `intervals` is the observable.
function interval
(fn) {
  let id

  id = ++next
  intervals.set(id, fn)
  return id
}

function uninterval
(id) {
  intervals.delete(id)
}

function setup
() {
  setupDom()
  Em.init()
  Cmd.init()
  intervals = new Map()
  next = 0
  realSI = globalThis.setInterval
  realCI = globalThis.clearInterval
  globalThis.setInterval = interval
  globalThis.clearInterval = uninterval
  Clock.init()
  intervals.clear() // the mini-panel timer, which free() owns
}

function teardown
() {
  Clock.free()
  globalThis.setInterval = realSI
  globalThis.clearInterval = realCI
}

// `viewInit` reads view.ele.firstElementChild.firstElementChild, so the element
// only has to be wide enough to hold the clock.
function fakeView
(closes) {
  let ele

  ele = create('div', create('div', create('div')))
  return { ele,
           onClose: cb => closes.push(cb) }
}

test('clock', 'closing a view stops its interval',
     () => {
       let view, closes

       closes = []
       view = fakeView(closes)
       Mode.get('Clock').viewInit(view, 0, 0)
       equal(intervals.size, 1, 'a view starts one interval')
       closes.forEach(cb => cb())
       equal(intervals.size, 0, 'closing the view clears its interval')
     })

test('clock', 'a second viewInit for one view keeps one interval',
     () => {
       let view

       view = fakeView([])
       Mode.get('Clock').viewInit(view, 0, 0)
       Mode.get('Clock').viewInit(view, 0, 0)
       equal(intervals.size, 1, 're-initialising a view replaces its interval')
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => {
                                                             globalThis.beforeEach(setup)
                                                             globalThis.afterEach(teardown)
                                                             group[1].forEach(t => globalThis.it(t.name, t.cb))
                                                           }))
