import { equal } from 'node:assert/strict'
import { create } from '../js/dom.mjs'
import * as Cmd from '../js/cmd.mjs'
import * as Mode from '../js/mode.mjs'
import * as Clock from '../ext/clock/clock.mjs'

let tests, intervals, realSI, realCI, next, prevDoc, prevFrag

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

// The whole DOM surface `div`/`divCl` and `append` use. A local fake, like
// test/dom-css.mjs's, keeps the test out of whichever document an earlier or
// later file in the same mocha process left on globalThis.
class FakeElement {
  constructor
  (tag) {
    this.tagName = (tag || 'div').toUpperCase()
    this.className = ''
    this.classList = this
    this.style = {}
    this.dataset = {}
    this.attributes = {}
    this.children = []
    this.innerText = ''
    this.innerHTML = ''
    this._classes = new Set()
  }

  get firstElementChild
  () {
    return this.children[0] || null
  }

  add
  (...names) {
    names.forEach(n => {
                    this._classes.add(n)
                    this.className = [ ...this._classes ].join(' ')
                  })
    return this
  }

  remove
  (...names) {
    names.forEach(n => {
                    this._classes.delete(n)
                    this.className = [ ...this._classes ].join(' ')
                  })
    return this
  }

  contains
  (name) {
    return this._classes.has(name)
  }

  appendChild
  (child) {
    if (child && (typeof child == 'object'))
      child.parentNode = this
    this.children.push(child)
    return child
  }

  prepend
  (child) {
    this.children.unshift(child)
    return this
  }

  setAttribute
  (name, val) {
    this.attributes[ name ] = val
    return val
  }

  setAttributeNS
  (ns, name, val) {
    this.attributes[ name ] = val
    return val
  }
}

// Clock's mode registers a toggle command, so the registry has to exist before
// the first `Clock.init`. It is initialized at load, not in setup: `Cmd.init()`
// empties the registry, and a runtime call would take Prompt's yes/no commands
// with it for every later file in the same mocha process.
Cmd.init()

function setup
() {
  prevDoc = globalThis.document
  prevFrag = globalThis.DocumentFragment
  globalThis.DocumentFragment = class {
    appendChild
    (child) {
      return child
    }
  }
  globalThis.document = { dispatchEvent: () => {},
                          documentElement: { style: {} },
                          querySelector: () => null,
                          createElement: tag => new FakeElement(tag),
                          createElementNS: (ns, tag) => new FakeElement(tag),
                          createTextNode: text => text }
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
  globalThis.document = prevDoc
  globalThis.DocumentFragment = prevFrag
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
