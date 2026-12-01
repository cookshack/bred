import { equal } from 'node:assert/strict'
import * as Scrollbar from '../js/scrollbar.mjs'
import { setupDom } from './dom-help.mjs'

let globalKeys, saved, tests

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name, cb })
}

// setupDom swaps in happy-dom; save and restore the globals so other test
// files keep the ones they installed at load time
globalKeys = 'document window navigator Element HTMLElement HTMLDocument Node NodeFilter Text DocumentFragment Comment Event CustomEvent DOMRect getComputedStyle requestAnimationFrame cancelAnimationFrame ResizeObserver MutationObserver IntersectionObserver getSelection FileReader Blob URL'.split(' ')

function saveGlobals
() {
  saved = {}
  globalKeys.forEach(k => saved[k] = globalThis[k])
}

function restoreGlobal
(k) {
  try {
    globalThis[k] = saved[k]
  }
  catch {
  }
}

function restoreGlobals
() {
  globalKeys.forEach(restoreGlobal)
}

tests = {}

test('thumbFor', 'hidden when content fits',
     () => {
       let info

       info = Scrollbar.thumbFor(0, 150, 200, 100)
       equal(info.hidden, 1)
       equal(info.height, 100)
       equal(info.top, 0)
     })

test('thumbFor', 'thumbs proportional to content',
     () => {
       let info

       info = Scrollbar.thumbFor(0, 1000, 200, 100)
       equal(info.hidden, 0)
       equal(info.height, 20)
       equal(info.top, 0)
     })

test('thumbFor', 'thumb reaches bottom of track',
     () => {
       let info

       info = Scrollbar.thumbFor(800, 1000, 200, 100)
       equal(info.top, 80)
     })

test('thumbFor', 'thumb has a minimum size',
     () => {
       let info

       info = Scrollbar.thumbFor(0, 10000, 100, 100)
       equal(info.height, 18)
     })

test('scrollForThumb', 'inverts thumbFor',
     () => {
       let info, top

       info = Scrollbar.thumbFor(400, 1000, 200, 100)
       top = Scrollbar.scrollForThumb(info.top, 100, info.height, 1000, 200)
       equal(top, 400)
     })

test('scrollForThumb', 'top maps to top',
     () => {
       equal(Scrollbar.scrollForThumb(0, 100, 20, 1000, 200), 0)
     })

test('scrollForThumb', 'bottom maps to bottom',
     () => {
       equal(Scrollbar.scrollForThumb(80, 100, 20, 1000, 200), 800)
     })

test('scrollForThumb', 'zero when thumb fills track',
     () => {
       equal(Scrollbar.scrollForThumb(10, 100, 100, 1000, 200), 0)
     })

test('make', 'drops a bar copied in with cloned content',
     () => {
       let dom

       saveGlobals()
       try {
         let bar, host, scroller, stale

         dom = setupDom()
         host = dom.document.createElement('div')
         scroller = dom.document.createElement('div')
         host.append(scroller)

         // what cloneNode copies into a new view
         stale = dom.document.createElement('div')
         stale.className = 'bred-scrollbar'
         host.append(stale)

         bar = Scrollbar.make(scroller, {})
         equal(host.querySelectorAll('.bred-scrollbar').length, 1, 'host owns one bar')
         equal(host.firstElementChild == scroller, true, 'keeps the scroller')
         bar.destroy()
       }
       finally {
         dom?.happyDOM?.cancelAsync()
         restoreGlobals()
       }
     })

test('make', 'leaves bars of nested content alone',
     () => {
       let dom

       saveGlobals()
       try {
         let bar, host, nested, scroller

         dom = setupDom()
         host = dom.document.createElement('div')
         scroller = dom.document.createElement('div')
         host.append(scroller)

         nested = dom.document.createElement('div')
         nested.innerHTML = '<div class="bred-scrollbar"></div>'
         scroller.append(nested)

         bar = Scrollbar.make(scroller, {})
         equal(nested.querySelectorAll('.bred-scrollbar').length, 1, 'nested bar untouched')
         bar.destroy()
       }
       finally {
         dom?.happyDOM?.cancelAsync()
         restoreGlobals()
       }
     })

// The horizontal bar is a div view's only way to reach content wider than its
// pane, and it is deliberately invisible until pointed at, so the tests below
// pin both halves: that a horizontal bar exists and tracks scrollLeft, and that
// nothing of it shows until the pointer is inside the strip.

// happy-dom lays nothing out, so the sizes a real scroller reports have to be
// planted, and they are what the geometry is computed from.
function size
(el, scrollSize, clientSize) {
  Object.defineProperty(el, 'scrollWidth', { configurable: 1, get: () => scrollSize })
  Object.defineProperty(el, 'clientWidth', { configurable: 1, get: () => clientSize })
  Object.defineProperty(el, 'scrollHeight', { configurable: 1, get: () => 100 })
  Object.defineProperty(el, 'clientHeight', { configurable: 1, get: () => 100 })
}

function rectAt
(el, rect) {
  el.getBoundingClientRect = () => ({ ...rect,
                                      right: rect.left + rect.width,
                                      bottom: rect.top + rect.height })
}

function pointer
(win, target, type, x, y) {
  target.dispatchEvent(new win.PointerEvent(type, { clientX: x, clientY: y, bubbles: 1 }))
}

function run
(cb) {
  let dom

  saveGlobals()
  try {
    let host, scroller

    dom = setupDom()
    host = dom.document.createElement('div')
    scroller = dom.document.createElement('div')
    host.append(scroller)
    dom.document.body.append(host)
    cb({ dom, host, scroller })
  }
  finally {
    dom?.happyDOM?.cancelAsync()
    restoreGlobals()
  }
}

test('horizontal bar', 'exists only when asked for',
     () => run(({ host, scroller }) => {
                 let bar

                 bar = Scrollbar.make(scroller, {})
                 equal(host.querySelectorAll('.bred-scrollbar-h').length, 0, 'vertical only by default')
                 bar.destroy()

                 bar = Scrollbar.make(scroller, { axes: 'yx' })
                 equal(host.querySelectorAll('.bred-scrollbar').length, 1, 'one vertical bar')
                 equal(host.querySelectorAll('.bred-scrollbar-h').length, 1, 'one horizontal bar')
                 bar.destroy()
               }))

test('horizontal bar', 'vertical-only make leaves the horizontal bar alone',
     () => run(({ host, scroller }) => {
                 let bar, hosts

                 bar = Scrollbar.make(scroller, { axes: 'yx' })
                 hosts = host.querySelectorAll('.bred-scrollbar-h')
                 equal(hosts.length, 1, 'one horizontal bar')
                 equal(host.classList.contains('bred-scrollbar-host'), true, 'host is a scrollbar host')
                 bar.destroy()
                 equal(host.querySelectorAll('.bred-scrollbar').length, 0, 'destroy takes the vertical bar away')
                 equal(host.querySelectorAll('.bred-scrollbar-h').length, 0, 'destroy takes the horizontal bar away')
                 equal(host.classList.contains('bred-scrollbar-host'), false, 'host class goes with it')
               }))

test('horizontal bar', 'hidden when the content fits',
     () => run(({ host, scroller }) => {
                 let bar

                 size(scroller, 300, 300)
                 rectAt(scroller, { left: 0, top: 0, width: 300, height: 100 })
                 rectAt(host, { left: 0, top: 0, width: 300, height: 100 })
                 bar = Scrollbar.make(scroller, { axes: 'yx' })
                 equal(bar.elH.classList.contains('bred-scrollbar-hidden'), true, 'nothing to scroll')
                 bar.destroy()
               }))

test('horizontal bar', 'shown and sized from the overflow',
     () => run(({ host, scroller }) => {
                 let bar, thumb

                 size(scroller, 900, 300)
                 rectAt(scroller, { left: 0, top: 0, width: 300, height: 100 })
                 rectAt(host, { left: 0, top: 0, width: 300, height: 100 })
                 bar = Scrollbar.make(scroller, { axes: 'yx' })
                 thumb = bar.elH.querySelector('.bred-scrollbar-h-thumb')
                 equal(bar.elH.classList.contains('bred-scrollbar-hidden'), false, 'bar shown')
                 // The track is the client width less the vertical bar's gutter
                 // (14 by default) and the four arrow buttons.
                 // (style widths are rounded to six places, so compare rounded)
                 equal(Math.round(parseFloat(thumb.style.width)),
                       Math.round(Scrollbar.thumbFor(0, 900, 300, 300 - 14 - (4 * 12)).height),
                       'thumb proportional')
                 equal(thumb.style.transform, 'translateX(0px)', 'thumb at the left')
                 bar.destroy()
               }))

test('horizontal bar', 'the thumb follows scrollLeft',
     () => run(({ host, scroller }) => {
                 let bar, thumb, info

                 size(scroller, 900, 300)
                 rectAt(scroller, { left: 0, top: 0, width: 300, height: 100 })
                 rectAt(host, { left: 0, top: 0, width: 300, height: 100 })
                 bar = Scrollbar.make(scroller, { axes: 'yx' })
                 thumb = bar.elH.querySelector('.bred-scrollbar-h-thumb')
                 scroller.scrollLeft = 600
                 bar.render()
                 info = Scrollbar.thumbFor(600, 900, 300, 300 - 14 - (4 * 12))
                 equal(thumb.style.transform, 'translateX(' + info.top + 'px)', 'thumb moved')
                 bar.destroy()
               }))

test('horizontal bar', 'is transparent until the pointer is inside it',
     () => run(({ dom, host, scroller }) => {
                 let bar

                 size(scroller, 900, 300)
                 rectAt(scroller, { left: 0, top: 0, width: 300, height: 100 })
                 rectAt(host, { left: 0, top: 0, width: 300, height: 100 })
                 bar = Scrollbar.make(scroller, { axes: 'yx' })

                 equal(bar.elH.classList.contains('bred-scrollbar-hover'), false, 'nothing shown at first')
                 pointer(dom, host, 'pointermove', 10, 60)
                 equal(bar.elH.classList.contains('bred-scrollbar-hover'), false, 'above the strip stays hidden')
                 pointer(dom, host, 'pointermove', 10, 100)
                 equal(bar.elH.classList.contains('bred-scrollbar-hover'), true, 'inside the strip shows')
                 pointer(dom, host, 'pointerleave', 10, 100)
                 equal(bar.elH.classList.contains('bred-scrollbar-hover'), false, 'leaving hides it again')
                 bar.destroy()
               }))

test('horizontal bar', 'a hidden bar never shows',
     () => run(({ dom, host, scroller }) => {
                 let bar

                 size(scroller, 300, 300)
                 rectAt(scroller, { left: 0, top: 0, width: 300, height: 100 })
                 rectAt(host, { left: 0, top: 0, width: 300, height: 100 })
                 bar = Scrollbar.make(scroller, { axes: 'yx' })
                 pointer(dom, host, 'pointermove', 10, 100)
                 equal(bar.elH.classList.contains('bred-scrollbar-hover'), false, 'no overflow, no thumb')
                 bar.destroy()
               }))

test('horizontal bar', 'has the four arrows, like the vertical bar',
     () => run(({ host, scroller }) => {
                 let bar, buttons

                 size(scroller, 900, 300)
                 rectAt(scroller, { left: 0, top: 0, width: 300, height: 100 })
                 rectAt(host, { left: 0, top: 0, width: 300, height: 100 })
                 bar = Scrollbar.make(scroller, { axes: 'yx' })
                 buttons = [ ...bar.elH.querySelectorAll('.bred-scrollbar-btn') ].map(b => b.className)
                 equal(buttons.length, 4, 'four arrows')
                 equal(buttons.join('|'),
                       'bred-scrollbar-btn bred-scrollbar-left-dbl|'
                       + 'bred-scrollbar-btn bred-scrollbar-left|'
                       + 'bred-scrollbar-btn bred-scrollbar-right|'
                       + 'bred-scrollbar-btn bred-scrollbar-right-dbl',
                       'double then single at each end')
                 bar.destroy()
               }))

test('horizontal bar', 'a single arrow steps, a double arrow jumps to the end',
     () => run(({ host, scroller }) => {
                 let bar, click

                 size(scroller, 900, 300)
                 rectAt(scroller, { left: 0, top: 0, width: 300, height: 100 })
                 rectAt(host, { left: 0, top: 0, width: 300, height: 100 })
                 bar = Scrollbar.make(scroller, { axes: 'yx' })
                 click = sel => bar.elH.querySelector(sel)
                   .dispatchEvent(new host.ownerDocument.defaultView.MouseEvent('click', { bubbles: 1 }))

                 scroller.scrollLeft = 300
                 click('.bred-scrollbar-right')
                 equal(scroller.scrollLeft, 300 + Math.round(12 * 1.4), 'right arrow steps a line')
                 click('.bred-scrollbar-left')
                 equal(scroller.scrollLeft, 300, 'left arrow steps back')
                 click('.bred-scrollbar-right-dbl')
                 equal(scroller.scrollLeft, 600, 'double right goes to the far end')
                 click('.bred-scrollbar-left-dbl')
                 equal(scroller.scrollLeft, 0, 'double left goes to the start')
                 bar.destroy()
               }))

test('make', 'drops a stale horizontal bar too',
     () => run(({ host, scroller }) => {
                 let bar, stale

                 stale = host.ownerDocument.createElement('div')
                 stale.className = 'bred-scrollbar-h'
                 host.append(stale)

                 bar = Scrollbar.make(scroller, { axes: 'yx' })
                 equal(host.querySelectorAll('.bred-scrollbar').length, 1, 'one vertical bar')
                 equal(host.querySelectorAll('.bred-scrollbar-h').length, 1, 'one horizontal bar')
                 bar.destroy()
               }))

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
