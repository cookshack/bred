import { equal } from 'node:assert/strict'

let tests, _shared

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

globalThis.document = { dispatchEvent: () => {},
                        documentElement: { style: {} },
                        createElement: () => ({ style: {} }) }
globalThis.Element = class Element {}
globalThis.HTMLDocument = class HTMLDocument {}
_shared = globalThis.bred?._shared?.() || {}
_shared.opt = _shared.opt || { values: {},
                               types: {},
                               onSets: {},
                               onSetAlls: [],
                               onSetBufs: {},
                               onSetBufAlls: [] }
globalThis.bred = { _shared: () => _shared }

let Dir, Scroll

Scroll = await import('../js/scroll.mjs')
Dir = await import('../js/dir.mjs')

tests = {}

function fakeSurf
(scrollTop, clientHeight) {
  return { scrollTop,
           clientHeight,
           getBoundingClientRect: () => ({ top: 0, bottom: 200 }),
           // a browser clamps a relative scroll to the scrollable range
           scrollBy
           (x, y) {
             let max

             max = Math.max(0, (this.scrollHeight || 0) - (this.clientHeight || 0))
             this.scrollTop = Math.min(Math.max(0, this.scrollTop + y), max)
           } }
}

function visibleEl
(surf, rect) {
  return { classList: { contains: () => 0 },
           closest: () => surf,
           getBoundingClientRect: () => rect }
}

// The fake point jumps the scroll unless skipScroll is 1, mimicking what
// point.sync did on every scroll-driven dir redraw.
function fakeView
(opts) {
  let dirVars, point, scroll, view

  dirVars = { lines: [ 1, 2, 3 ], current: opts.current }
  scroll = { renderCount: 0,
             count: 0,
             render
             () {
               this.renderCount++
             },
             updateItemCount
             (n) {
               this.count = n
             } }
  point = { puts: [],
            over
            (el) {
              return el ? 0 : opts.over
            },
            put
            (el, skipScroll) {
              this.puts.push({ el, skipScroll })
              if (skipScroll == 1)
                return
              opts.surf.scrollTop = 0
            } }
  view = { buf: { vars: () => dirVars },
           vars: () => ({ scroll }),
           ele: { querySelector: () => ({}),
                  querySelectorAll: () => [] },
           point }

  return { view, point, scroll }
}

test('redraw', 'keeps scroll when the cursor line is still visible',
     () => {
       let cur, fake, surf

       surf = fakeSurf(100)
       cur = visibleEl(surf, { top: 50, bottom: 70 })
       cur.dataset = { path: '/tmp/a' }
       fake = fakeView({ surf, current: cur })
       fake.view.ele.querySelector = sel => sel == '.dir-h' ? {} : cur
       Dir.redraw(fake.view)
       equal(surf.scrollTop, 100, 'must not jump back to the cursor')
       equal(fake.point.puts.length, 1)
       equal(fake.point.puts[0].el, cur, 'keeps the cursor on its line')
       equal(fake.point.puts[0].skipScroll, 1, 'must put without scrolling')
       equal(fake.scroll.renderCount, 1, 'renders for the new position')
       equal(fake.scroll.count, 3, 'updates the item count')
     })

test('redraw', 'keeps scroll when the cursor line scrolled offscreen',
     () => {
       let current, dirName, fake, off, row, surf

       surf = fakeSurf(100)
       current = visibleEl(surf, { top: -40, bottom: -20 })
       current.dataset = { path: '/tmp/off' }
       off = visibleEl(surf, { top: -40, bottom: -20 })
       off.dataset = { path: '/tmp/off' }
       dirName = { classList: { contains: n => n == 'dir-name' ? 1 : 0 },
                   closest: () => surf }
       row = { firstElementChild: dirName, nextElementSibling: 0 }
       dirName.parentNode = row
       fake = fakeView({ surf, current, over: dirName })
       fake.view.ele.querySelector = sel => sel == '.dir-h' ? {} : off
       Dir.redraw(fake.view)
       equal(surf.scrollTop, 100, 'must not jump back')
       equal(fake.point.puts.length, 1)
       equal(fake.point.puts[0].el, dirName, 'cursor follows the line under the point')
       equal(fake.point.puts[0].skipScroll, 1, 'must put without scrolling')
     })

test('lastVisibleLine', 'includes a last row clipped by subpixel rounding',
     () => {
       let puts, rows, surf, view

       surf = fakeSurf(0)
       rows = [ visibleEl(surf, { top: 175, bottom: 199 }),
                visibleEl(surf, { top: 199, bottom: 200.4 }) ]
       puts = []
       view = { ele: { querySelectorAll: () => rows },
                buf: { vars: () => ({}) },
                point: { put: (el, skipScroll) => puts.push({ el, skipScroll }) } }

       Dir.lastVisibleLine(view)
       equal(puts.length, 1)
       equal(puts[0].el, rows[1], 'last row counts even when a fraction outside')
     })

test('lastVisibleLine', 'skips a row that is clearly clipped',
     () => {
       let puts, rows, surf, view

       surf = fakeSurf(0)
       rows = [ visibleEl(surf, { top: 175, bottom: 199 }),
                visibleEl(surf, { top: 199, bottom: 205 }) ]
       puts = []
       view = { ele: { querySelectorAll: () => rows },
                buf: { vars: () => ({}) },
                point: { put: (el, skipScroll) => puts.push({ el, skipScroll }) } }

       Dir.lastVisibleLine(view)
       equal(puts.length, 1)
       equal(puts[0].el, rows[0], 'must not pick a row below the listing')
     })

// A scrolling dir view. `dom` is what the last render left in the DOM:
// scrolling does not change it, only a render does. staleFirst starts with the
// first page still in the DOM, as after a scroll that no render has followed.
function fakeScrollView
(staleFirst) {
  let dom, pane, puts, rows, scroll, surf, view

  dom = []
  puts = []
  surf = { scrollTop: 100,
           scrollHeight: 4800,
           getBoundingClientRect: () => ({ top: 0, bottom: 200 }),
           scroll
           (x, y) {
             surf.scrollTop = y
           } }
  rows = { first: visibleEl(surf, { top: 0, bottom: 20 }),
           prev: visibleEl(surf, { top: 156, bottom: 180 }),
           last: visibleEl(surf, { top: 180, bottom: 200 }) }
  if (staleFirst)
    dom = [ rows.first ]
  // The scroll renderer draws the rows for the current scroll position, so the
  // DOM only reflects the new position once render() has run.
  scroll = { renders: 0,
             render
             () {
               this.renders++
               dom = (surf.scrollTop >= surf.scrollHeight)
                     ? [ rows.prev, rows.last ]
                     : [ rows.first ]
             } }
  view = { ele: { querySelector: () => surf,
                  querySelectorAll: () => dom },
           buf: { vars: () => ({}) },
           vars: () => ({ scroll }),
           point: { put: (el, skipScroll) => puts.push({ el, skipScroll }) } }
  pane = { view }
  return { pane, puts, rows, scroll, surf }
}

// buffer start/end draw the rows for the new scroll position themselves, so the
// point lands on the first/last row at once. Waiting on a timer instead can
// look up the rows before the scroll-driven redraw has run, find none, and
// silently leave the point on a row that is no longer shown.
test('buffer start', 'draws the first page and puts the point on its first row',
     () => {
       let fake

       fake = fakeScrollView()
       Dir.scrollEnd(fake.pane, 1)

       equal(fake.surf.scrollTop, 0, 'scrolls to the top')
       equal(fake.scroll.renders, 1, 'draws the rows for the new position')
       equal(fake.puts.length, 1, 'places the point with no timer')
       equal(fake.puts[0].el, fake.rows.first, 'puts the first row')
     })

test('buffer end', 'draws the last page and puts the point on its last row',
     () => {
       let fake

       fake = fakeScrollView()
       Dir.scrollEnd(fake.pane)

       equal(fake.surf.scrollTop, fake.surf.scrollHeight, 'scrolls to the end')
       equal(fake.scroll.renders, 1, 'draws the rows for the new position')
       equal(fake.puts.length, 1, 'places the point with no timer')
       equal(fake.puts[0].el, fake.rows.last, 'puts the last row')
     })

test('buffer end', 'does not put the point on a row left from an older scroll',
     () => {
       let fake

       fake = fakeScrollView(1) // the DOM still shows the page from the top
       Dir.scrollEnd(fake.pane)

       equal(fake.puts.length, 1)
       equal(fake.puts[0].el, fake.rows.last, 'puts the row drawn for the end')
     })

// A dir view whose surface really scrolls: the rows are not virtualized here,
// only the scroll range and the first/last visible row matter. `lines` is the
// listing the walk indexes and `over` is what the point is currently over.
function fakePageView
(opts) {
  let dom, frame, lines, puts, rows, scroll, surf, view

  frame = { kept: 0, scrolls: 0 }
  puts = []
  surf = fakeSurf(opts.scrollTop, opts.clientHeight)
  surf.scrollHeight = 4800
  // three rows in the DOM, the middle one being the whole listing here
  rows = [ 0, 1, 2 ].map(i => {
                           let el

                           el = visibleEl(surf, i == 0
                                                 ? { top: 0, bottom: 24 }
                                                 : { top: 176, bottom: 200 })
                           el.dataset = { path: '/p/' + i }
                           el.closest = sel => sel == '.dir-w'
                                                 ? surf
                                                 : (sel == '.dir-name' ? el : 0)
                           return el
                         })
  lines = rows.map(el => [ { firstElementChild: { dataset: el.dataset } } ])
  dom = rows
  scroll = { renders: 0,
             drawn: opts.drawn ?? 1,
             render
             () {
               this.renders++
             },
             toIndex
             (i) {
               return dom[i] || 0
             } }
  // `over` is an index into rows, or an element for a point that is not on a
  // row at all (the header)
  view = { ele: { querySelector: sel => {
                                     let m

                                     m = sel.match(/data-path="([^"]+)"/)
                                     if (m)
                                       return dom.find(el => el.dataset.path == m[1]) || 0
                                     return sel == '.bred-surface' ? surf : 0
                                   },
                  querySelectorAll: () => dom },
           buf: { vars: () => ({ lines }) },
           vars: () => ({ scroll }),
           // the point really moves, so a second gesture sees the new row, and
           // every put is recorded for the assertions
           point: { over: () => (typeof opts.over == 'number')
                             ? rows[opts.over]
                             : (opts.over || 0),
                    put
                    (el, skipScroll) {
                      let at

                      puts.push({ el, skipScroll })
                      at = rows.findIndex(r => r.dataset.path == el?.dataset?.path)
                      if (at >= 0)
                        opts.over = at
                      // point.sync recentres unless told not to, which scrolls
                      // the listing; at an end that would scroll it off the end
                      if (skipScroll)
                        frame.kept++
                      else
                        frame.scrolls++
                    } } }
  return { frame, pane: { view }, dom, lines, opts, puts, rows, scroll, surf }
}

test('scroll up', 'scrolls half a page while the listing can move',
     () => {
       let fake

       fake = fakePageView({ scrollTop: 1000, clientHeight: 400 })
       Dir.scrollPage(fake.pane, 1)

       equal(fake.surf.scrollTop, 800, 'moves up half a client height')
       equal(fake.puts.length, 0, 'leaves the point alone')
       equal(fake.scroll.renders, 0, 'no need to redraw')
     })

test('scroll up', 'at the top puts the point on the first line',
     () => {
       let fake

       fake = fakePageView({ scrollTop: 0, clientHeight: 400, drawn: 0 })
       Dir.scrollPage(fake.pane, 1)

       equal(fake.surf.scrollTop, 0, 'stays at the top')
       equal(fake.scroll.renders, 1, 'draws the rows for the position')
       equal(fake.puts.length, 1, 'points at a row')
       equal(fake.puts[0].el, fake.rows[0], 'puts the first row')
     })

test('scroll down', 'at the end puts the point on the last visible line',
     () => {
       let fake

       // 4800 of content in a 400 box, already scrolled all the way down
       fake = fakePageView({ scrollTop: 4400, clientHeight: 400, drawn: 0 })
       Dir.scrollPage(fake.pane)

       equal(fake.surf.scrollTop, 4400, 'stays at the end')
       equal(fake.scroll.renders, 1, 'draws the rows for the position')
       equal(fake.puts.length, 1, 'points at a row')
       equal(fake.puts[0].el, fake.rows[2], 'puts the last visible row')
     })

// At an end the gesture walks the point one row instead of jumping to the end of
// the listing: past the top each wheel moves up a row and lands on the first
// line, and past the bottom each one moves down a row.
test('putAtEnd', 'a wheel past the top walks the point up a row at a time',
     () => {
       let fake

       // the point sits on the second row
       fake = fakePageView({ scrollTop: 0, clientHeight: 400, over: 1 })

       Dir.putAtEnd(fake.pane.view, 1)
       equal(fake.puts.length, 1, 'moves the point')
       equal(fake.puts[0].el.dataset.path, '/p/0', 'one row up')
       equal(fake.frame.scrolls, 0, 'must not scroll the listing off the top')

       // and once it is on the first row there is nowhere left to go
       Dir.putAtEnd(fake.pane.view, 1)
       equal(fake.puts.length, 1, 'stays on the first line')
       equal(fake.frame.scrolls, 0, 'still must not scroll')
     })

test('putAtEnd', 'a wheel past the end walks the point down a row at a time',
     () => {
       let fake

       fake = fakePageView({ scrollTop: 4400, clientHeight: 400, over: 1 })

       Dir.putAtEnd(fake.pane.view, 0)
       equal(fake.puts.length, 1, 'moves the point')
       equal(fake.puts[0].el.dataset.path, '/p/2', 'one row down')
       equal(fake.frame.scrolls, 0, 'must not scroll the listing off the end')

       Dir.putAtEnd(fake.pane.view, 0)
       equal(fake.puts.length, 1, 'stays on the last line')
     })

test('putAtEnd', 'a point off the rows starts from the first or last line',
     () => {
       let fake

       // the point is over the header, not a row
       fake = fakePageView({ scrollTop: 0, clientHeight: 400 })
       fake.pane.view.point.over = () => ({ className: 'dir-h' })

       Dir.putAtEnd(fake.pane.view, 1)
       equal(fake.puts.length, 1, 'moves the point')
       equal(fake.puts[0].el.dataset.path, '/p/0', 'up reaches the first line')
       equal(fake.frame.scrolls, 0, 'must not scroll the listing off the top')
     })

// A scroll that no render followed leaves the rows behind the position, so they
// must be drawn before the walk looks for the next one. When they are already
// the rows for this position, drawing them again would rebuild the page on every
// gesture.
test('putAtEnd', 'draws the rows only when a scroll left them behind',
     () => {
       let fake

       fake = fakePageView({ scrollTop: 0, clientHeight: 400, drawn: 0 })
       Dir.putAtEnd(fake.pane.view, 1)
       equal(fake.scroll.renders, 1, 'draws the rows for the position when stale')

       fake = fakePageView({ scrollTop: 0, clientHeight: 400, drawn: 1 })
       Dir.putAtEnd(fake.pane.view, 1)
       equal(fake.scroll.renders, 0, 'must not rebuild the page the wheel is already showing')
     })

// The wheel handler is Scroll's, so drive it for real: a gesture at the top of
// the dir surface must reach putAtEnd, and one that can still scroll must not.
function fakeWheelView
(scrollTop) {
  let fake, listeners, scroll

  function add
  (name, cb) {
    listeners[name] = cb
  }

  function remove
  (name) {
    delete listeners[name]
  }

  fake = fakePageView({ scrollTop, clientHeight: 400 })
  fake.surf.scrollHeight = 4800
  fake.surf.innerHTML = ''
  fake.surf.append = () => {}
  fake.surf.addEventListener = add
  fake.surf.removeEventListener = remove
  listeners = {}
  scroll = Scroll.make(fake.surf, { itemCount: 3 })
  scroll.onEnd = upward => Dir.putAtEnd(fake.pane.view, upward)
  return { fake, listeners }
}

test('scroll onEnd', 'a wheel at the top of the dir surface reaches putAtEnd',
     () => {
       let listeners, fake

       ({ fake, listeners } = fakeWheelView(0))
       listeners.wheel({ deltaY: -100 })

       equal(fake.puts.length, 1, 'the point moved')
       equal(fake.puts[0].el, fake.rows[0], 'puts the first row')

       fake.puts.length = 0
       fake.surf.scrollTop = 1000
       listeners.wheel({ deltaY: -100 })
       equal(fake.puts.length, 0, 'a wheel that can still scroll leaves the point alone')
     })

test('scroll onEnd', 'a wheel at the end puts the point on the last line',
     () => {
       let listeners, fake

       ({ fake, listeners } = fakeWheelView(4400))
       listeners.wheel({ deltaY: 100 })

       equal(fake.puts.length, 1, 'the point moved')
       equal(fake.puts[0].el, fake.rows[2], 'puts the last visible row')
     })

test('selectFile', 'moves point to the matching file',
     () => {
       let dirName, dirVars, view

       dirName = { dataset: { name: 'b.txt' } }
       dirVars = {}
       view = { ele: { querySelectorAll: () => [ { dataset: { name: 'a.txt' } }, dirName ] },
                buf: { vars: () => dirVars },
                point: { puts: [],
                         put
                         (el) {
                           this.puts.push(el)
                         } } }

       equal(Dir.selectFile(view, 'b.txt'), 1)
       equal(view.point.puts.length, 1)
       equal(view.point.puts[0], dirName)
       equal(dirVars.current, dirName)
     })

test('selectFile', 'missing file leaves point alone',
     () => {
       let dirVars, view

       dirVars = {}
       view = { ele: { querySelectorAll: () => [ { dataset: { name: 'a.txt' } } ] },
                buf: { vars: () => dirVars },
                point: { puts: [],
                         put
                         (el) {
                           this.puts.push(el)
                         } } }

       equal(Dir.selectFile(view, 'b.txt'), 0)
       equal(view.point.puts.length, 0)
       equal(dirVars.current, undefined)
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
