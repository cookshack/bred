import { equal } from 'node:assert/strict'
import * as Opt from '../js/opt.mjs'
import * as Scroll from '../js/scroll.mjs'
import { setupDom } from './dom-help.mjs'

let computedCalls, globalKeys, rafCbs, saved, styleMap, surfAdds, surfListeners, tests

// setupDom swaps in happy-dom for the tests that need a real DOM; save the
// globals the fake document above installs so the other tests keep them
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

function test
(group, name, cb) {
  tests[group] = tests[group] || []
  tests[group].push({ name,
                      cb: () => {
                        resetScroll()
                        cb()
                      } })
}

function resetScroll
() {
  let _shared

  computedCalls = 0
  rafCbs = []
  styleMap = new Map()
  surfAdds = {}
  surfListeners = {}

  _shared = { opt: { values: {},
                     types: {},
                     onSets: {},
                     onSetAlls: [],
                     onSetBufs: {},
                     onSetBufAlls: [] } }
  globalThis.bred = { _shared: () => _shared }
  globalThis.tron = { cmd: async () => ({ err: 0, ch: 0 }),
                      receive: (ch, cb2) => cb2({ err: 0 }),
                      acmd: async () => ({}) }
  Scroll.init()

  globalThis.requestAnimationFrame = cb => rafCbs.push(cb)
  globalThis.cancelAnimationFrame = id => {
                                      rafCbs[id - 1] = null
                                    }
  globalThis.DocumentFragment = class {
    constructor
    () {
      this.children = []
    }

    append
    (...kids) {
      kids.forEach(k => {
                     if (k.parent)
                       k.parent.firstChild = null
                     this.children.push(k)
                   })
    }
  }
  globalThis.document = { dispatchEvent: () => {},
                          documentElement: { style: {} },
                          createElement: () => {
                            let el

                            el = { style: {},
                                   dataset: {},
                                   className: '',
                                   innerHTML: '',
                                   firstChild: null,
                                   append: () => {} }
                            return el
                          } }
  globalThis.getComputedStyle = el => {
                                  computedCalls += 1
                                  if (el == globalThis.document.documentElement)
                                    return { fontSize: '16px' }
                                  return { getPropertyValue: name => styleMap.get(el)?.[name] ?? '1' }
                                }
}

function makeSurf
(height) {
  let surf

  surf = { scrollTop: 0,
           scrollHeight: 0,
           clientHeight: 0,
           getBoundingClientRect: () => ({ height }),
           addEventListener: (name, cb) => {
                                         surfAdds[name] = (surfAdds[name] || 0) + 1
                                         surfListeners[name] = cb
                                       },
           removeEventListener: name => delete surfListeners[name],
           dispatchEvent: e => surfListeners[e.type]?.(e),
           innerHTML: '',
           append: frag => surf._frag = frag,
           querySelector: sel => {
             let m, n

             m = sel.match(/data-index="(\d+)"/)
             if (m)
               return { dataIndex: Number(m[1]), dataset: { index: m[1] } }
             n = surf._drawnFirst
             return (n == null) ? null : { dataset: { index: String(n) } }
           } }
  return surf
}

tests = {}

test('visibleCount', 'clamps to itemCount',
     () => {
       let sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 2 })
       equal(sc.visibleCount, 2)
       sc = Scroll.make(surf, { itemCount: 10 })
       equal(sc.visibleCount, 4)
     })

test('visibleCount', 'uses line height from style',
     () => {
       let sc, surf

       surf = makeSurf(48)
       styleMap.set(surf, { '--line-height': '1.5' })
       sc = Scroll.make(surf, { itemCount: 5 })
       equal(sc.visibleCount, 2)
     })

test('render', 'pads top and bottom',
     () => {
       let sc, surf

       surf = makeSurf(50)
       surf.scrollTop = 32
       sc = Scroll.make(surf, { itemCount: 10, renderItem: el => el.firstChild = { parent: el } })
       sc.render()
       equal(surf._frag.children[0].style.height, '32px')
       equal(surf._frag.children.at(-1).style.height, '0px')
       equal(surf._frag.children.length, 10)
     })

test('render', 'the row it draws carries the index and id',
     () => {
       let sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 10,
                                idForItem: i => 'id-' + i,
                                renderItem: el => {
                                  // a row is the cells the surface lays out, not
                                  // the element renderItem fills, so the marker
                                  // has to be on the cell
                                  el.firstChild = { parent: el, dataset: {} }
                                } })
       sc.render()
       equal(surf._frag.children[1].dataset.index, 0)
       equal(surf._frag.children[1].dataset.id, 'id-0')
       equal(surf._frag.children[9].dataset.index, 8)
       equal(surf._frag.children[9].dataset.id, 'id-8')
       equal(surf._frag.children.slice(1, -1).length, 9)
     })

test('render', 'renderItem called per item',
     () => {
       let called, sc, surf

       function fill
       (el, i) {
         el.firstChild = { parent: el }
         called.push(i)
       }

       surf = makeSurf(50)
       called = []
       sc = Scroll.make(surf, { itemCount: 10, renderItem: fill })
       sc.render()
       equal(called.length, 9)
     })

test('toIndex', 'scrolls and returns element',
     () => {
       let sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 10 })
       sc.toIndex(3)
       equal(surf.scrollTop, 48)
       equal(sc.toIndex(3).dataIndex, 3)
     })

test('scrollTo', 'sets scrollTop',
     () => {
       let sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 5 })
       sc.scrollTo(2)
       equal(surf.scrollTop, 32)
     })

test('scrollBy', 'moves by delta',
     () => {
       let sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 5 })
       surf.scrollTop = 16
       sc.scrollBy(-1)
       equal(surf.scrollTop, 0)
     })

// A wrap in the DOM does not record the index of the row it drew, so the check
// has to be tolerant: only a first row far from the current position means the
// rows on screen belong to an older scroll.
test('drawn', 'is false when the rows belong to an older scroll',
     () => {
       let sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 10 })
       surf.scrollTop = 0
       surf._drawnFirst = 0
       equal(sc.drawn, true, 'the first page is on screen')

       surf.scrollTop = 400
       equal(sc.drawn, false, 'the rows are from the top, the position is not')
     })

test('drawn', 'allows a scroll that stopped part way into a row',
     () => {
       let sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 10 })
       surf._drawnFirst = 10
       surf.scrollTop = (10 * 16) + 15
       equal(sc.drawn, true, 'still the same page')
     })

test('updateItemCount', 'changes visible count',
     () => {
       let sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 2 })
       sc.updateItemCount(10)
       equal(sc.visibleCount, 4)
     })

test('refresh', 'resets scrollTop and renders',
     () => {
       let sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 5 })
       surf.scrollTop = 64
       sc.refresh()
       equal(surf.scrollTop, 0)
       equal(surf._frag ? 1 : 0, 1)
     })

test('onScroll', 'throttled by rAF',
     () => {
       let got, sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 5 })
       got = 0
       sc.onScroll = () => got += 1
       surfListeners.scroll()
       surfListeners.scroll()
       equal(rafCbs.length, 1)
       rafCbs[0]()
       equal(got, 1)
       surfListeners.scroll()
       equal(rafCbs.length, 2)
     })

test('onEnd', 'fires on a wheel that cannot scroll up',
     () => {
       let got, sc, surf

       surf = makeSurf(50)
       surf.scrollHeight = 400
       surf.clientHeight = 50
       surf.scrollTop = 0
       sc = Scroll.make(surf, { itemCount: 20 })
       got = []
       sc.onEnd = upward => got.push(upward)
       surfListeners.wheel({ deltaY: -100 })
       surfListeners.wheel({ deltaY: -10 })
       equal(got.length, 2, 'each stalled wheel up is reported')
       equal(got[0], 1, 'up is 1, like scroll up')
     })

test('onEnd', 'fires on a wheel that cannot scroll down',
     () => {
       let got, sc, surf

       surf = makeSurf(50)
       surf.scrollHeight = 400
       surf.clientHeight = 50
       surf.scrollTop = 350
       sc = Scroll.make(surf, { itemCount: 20 })
       got = []
       sc.onEnd = upward => got.push(upward)
       surfListeners.wheel({ deltaY: 100 })
       equal(got.length, 1)
       equal(got[0], 0, 'down is 0, like scroll down')
     })

test('onEnd', 'stays quiet while the wheel can still scroll',
     () => {
       let got, sc, surf

       surf = makeSurf(50)
       surf.scrollHeight = 400
       surf.clientHeight = 50
       surf.scrollTop = 100
       sc = Scroll.make(surf, { itemCount: 20 })
       got = []
       sc.onEnd = upward => got.push(upward)
       surfListeners.wheel({ deltaY: -100 })
       surfListeners.wheel({ deltaY: 100 })
       equal(got.length, 0, 'no end yet')
     })

test('onEnd', 'ignores a horizontal wheel and a missing handler',
     () => {
       let got, sc, surf

       surf = makeSurf(50)
       surf.scrollHeight = 400
       surf.clientHeight = 50
       surf.scrollTop = 0
       sc = Scroll.make(surf, { itemCount: 20 })
       got = []
       // no onEnd set: must not throw
       surfListeners.wheel({ deltaY: -100 })
       sc.onEnd = upward => got.push(upward)
       surfListeners.wheel({ deltaY: 0 })
       surfListeners.wheel({ deltaX: -100, deltaY: 0 })
       equal(got.length, 0, 'no vertical movement, no end')
     })

test('destroy', 'stops reporting wheel ends',
     () => {
       let got, sc, surf

       surf = makeSurf(50)
       surf.scrollHeight = 400
       surf.clientHeight = 50
       surf.scrollTop = 0
       sc = Scroll.make(surf, { itemCount: 20 })
       got = 0
       sc.onEnd = () => got += 1
       sc.destroy()
       equal(surfListeners.wheel, undefined, 'the wheel listener is removed')
     })

test('destroy', 'cancels a pending scroll frame',
     () => {
       let got, sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 5 })
       got = 0
       sc.onScroll = () => got += 1
       surfListeners.scroll()
       equal(rafCbs.length, 1)
       sc.destroy()
       rafCbs.forEach(cb => cb && cb())
       equal(got, 0, 'a destroyed scroll must not redraw')
     })

test('make', 'line height cached per surf',
     () => {
       let sc, surf

       surf = makeSurf(40)
       sc = Scroll.make(surf, { itemCount: 5 })
       sc.render()
       equal(computedCalls, 2)
       computedCalls = 0
       sc.render()
       equal(computedCalls, 0)
     })

test('make', 'destroy evicts line height cache',
     () => {
       let sc, surf

       surf = makeSurf(40)
       sc = Scroll.make(surf, { itemCount: 5 })
       sc.render()
       equal(computedCalls, 2)
       sc.destroy()
       computedCalls = 0
       sc.render()
       equal(computedCalls, 2, 'a destroyed scroll must measure again, not reuse the cache')
     })

test('make', 'registers one destroy listener per surf',
     () => {
       let sc, surf

       surf = makeSurf(40)
       sc = Scroll.make(surf, { itemCount: 5 })
       sc.render()
       Opt.set('core.fontSize', 18)
       computedCalls = 0
       sc.render()
       equal(computedCalls, 2, 'a font size change must force a fresh measurement')
       equal(surfAdds['scroll-mjs.destroy'], 1, 'a second measurement must not add a second destroy listener')
       sc.destroy()
       computedCalls = 0
       sc.render()
       equal(computedCalls, 2, 'destroy must still evict the cache')
       equal(surfAdds['scroll-mjs.destroy'], 1, 're-measuring after a destroy must not add another listener')
     })

test('make', 'init does not re-add destroy listeners to live surfs',
     () => {
       let sc, surf, surf2

       surf = makeSurf(40)
       sc = Scroll.make(surf, { itemCount: 5 })
       sc.render()
       equal(surfAdds['scroll-mjs.destroy'], 1)

       Opt.set('core.fontSize', 18)
       Scroll.init() // a font size change goes through init
       computedCalls = 0
       sc.render()
       equal(computedCalls, 2, 'init must clear the cache, so the surf is measured again')
       equal(surfAdds['scroll-mjs.destroy'], 1, 'init must not add a second destroy listener to a live surf')

       // the listener registered before init must still evict from the new cache
       sc.destroy()
       computedCalls = 0
       sc.render()
       equal(computedCalls, 2, 'a listener from before init must still evict the cache')
       equal(surfAdds['scroll-mjs.destroy'], 1, 'and must still be the only listener')

       // init must still watch surfaces it has never seen
       surf2 = makeSurf(40)
       Scroll.make(surf2, { itemCount: 5 }).render()
       equal(surfAdds['scroll-mjs.destroy'], 2, 'a new surf must still get its own destroy listener')
     })

test('init', 'fontSize change clears cache',
     () => {
       let sc, surf

       surf = makeSurf(40)
       sc = Scroll.make(surf, { itemCount: 5 })
       sc.render()
       equal(computedCalls, 2)
       Opt.set('core.fontSize', 18)
       computedCalls = 0
       sc.render()
       equal(computedCalls, 2)
     })

// The fakes above answer querySelector for them, so they cannot show whether
// render() leaves an index in the DOM. These drive a real one: the cells are
// appended to the item and moved into the fragment, exactly as dir and the
// messages view do it.
function realDomScroll
(itemCount) {
  let dom, sc, surf

  dom = setupDom()
  surf = dom.document.createElement('div')
  surf.style.setProperty('--line-height', '1') // 16px at the default font size
  surf.style.height = '160px'
  dom.document.body.append(surf)
  sc = Scroll.make(surf, { itemCount,
                           idForItem: i => 'id-' + i,
                           renderItem
                           (el, i) {
                             let cell

                             // one direct child per row, as dir does: the
                             // surface is a grid and the cells are its items
                             cell = dom.document.createElement('div')
                             cell.className = 'dir-name'
                             cell.textContent = 'row ' + i
                             el.append(cell)
                           } })
  return { dom, sc, surf }
}

test('render', 'a drawn row carries its index in the DOM',
     () => {
       let dom, sc, surf

       saveGlobals()
       try {
         ({ dom, sc, surf } = realDomScroll(100))
         sc.render()
         equal(surf.querySelectorAll('[data-index]').length > 0, true, 'a drawn row must be findable by its index')
         equal(surf.querySelector('[data-index="0"]').textContent, 'row 0', 'the first drawn row is row 0')
         equal(surf.querySelector('[data-index="0"]').dataset.id, 'id-0')
         equal(surf.querySelector('[data-index="0"]').parentNode, surf, 'the marker rides on the row the surface lays out, not a wrapper around it')

         surf.scrollTop = 400 // 25 rows down
         sc.render()
         equal(surf.querySelector('[data-index="25"]').textContent, 'row 25', 'a row drawn after a scroll keeps its index')
       }
       finally {
         dom?.happyDOM?.cancelAsync()
         restoreGlobals()
       }
     })

test('drawn', 'is true for a real render at a scrolled position',
     () => {
       let dom, sc, surf

       saveGlobals()
       try {
         ({ dom, sc, surf } = realDomScroll(100))
         sc.render()
         equal(sc.drawn, true, 'the first page is on screen')

         surf.scrollTop = 400
         equal(sc.drawn, false, 'the rows are from the top, the position is not')
         sc.render()
         equal(sc.drawn, true, 'the rows were drawn for this position, so a wheel must not rebuild them')
       }
       finally {
         dom?.happyDOM?.cancelAsync()
         restoreGlobals()
       }
     })

test('toIndex', 'finds the row it scrolled to in a real DOM',
     () => {
       let dom, sc, surf

       saveGlobals()
       try {
         ({ dom, sc, surf } = realDomScroll(100))
         equal(sc.toIndex(40).textContent, 'row 40', 'toIndex returns the row at the index')
         equal(surf.scrollTop, 640, 'and scrolls the surface to it')
         equal(sc.drawn, true, 'the rows on screen are the ones for the new position')
       }
       finally {
         dom?.happyDOM?.cancelAsync()
         restoreGlobals()
       }
     })

// The messages view, in the nesting the app builds: `.pane` holds one in-flow
// child (`.bred-view-w`, height 100%) beside an absolutely positioned head, so
// its scrollHeight equals its clientHeight wherever the reader is -- measured
// in Chromium at 80 drawn rows: 594 == 594. The element that scrolls is the
// `.mess-w` surface Scroll.make was given (2552 of 551 there), so only it can
// answer "is the reader at the end". happy-dom has no layout, so the surface's
// metrics are defined here.
function messagesScroll
(itemCount) {
  let dom, messW, pane, viewW

  dom = setupDom()
  pane = dom.document.createElement('div')
  pane.className = 'pane'
  viewW = dom.document.createElement('div')
  viewW.className = 'bred-view-w'
  messW = dom.document.createElement('div')
  messW.className = 'mess-w'
  messW.style.setProperty('--line-height', '1') // 16px at the default font size
  Object.defineProperty(messW, 'clientHeight', { get: () => 160 })
  Object.defineProperty(messW, 'scrollHeight', { get: () => 1600 })
  viewW.append(messW)
  pane.append(viewW)
  dom.document.body.append(pane)

  return { dom,
           surf: messW,
           sc: Scroll.make(messW, { itemCount,
                                    renderItem
                                    (el) {
                                      el.append(dom.document.createElement('div'))
                                    } }) }
}

test('follow', 'a reader scrolled up is not moved by a new item',
     () => {
       let dom, sc, surf

       saveGlobals()
       try {
         ({ dom, sc, surf } = messagesScroll(40))
         surf.scrollTop = 300
         sc.follow(41)
         equal(surf.scrollTop, 300, 'a reader above the end stays where they are')
       }
       finally {
         dom?.happyDOM?.cancelAsync()
         restoreGlobals()
       }
     })

test('follow', 'a reader at the end follows the new item',
     () => {
       let dom, sc, surf

       saveGlobals()
       try {
         ({ dom, sc, surf } = messagesScroll(40))
         surf.scrollTop = 1440 // 1600 - 160: the end
         sc.follow(41)
         equal(surf.scrollTop, 40 * 16, 'the new last item is on screen')
       }
       finally {
         dom?.happyDOM?.cancelAsync()
         restoreGlobals()
       }
     })

test('follow', 'a reader within a few pixels of the end still follows',
     () => {
       let dom, sc, surf

       saveGlobals()
       try {
         ({ dom, sc, surf } = messagesScroll(40))
         surf.scrollTop = 1435 // a fractional scroll stops just short
         sc.follow(41)
         equal(surf.scrollTop, 640, 'the slack is the same few pixels atEnd allows')
       }
       finally {
         dom?.happyDOM?.cancelAsync()
         restoreGlobals()
       }
     })

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
