import { equal } from 'node:assert/strict'
import * as Opt from '../js/opt.mjs'
import * as Scroll from '../js/scroll.mjs'

let computedCalls, els, rafCbs, styleMap, surfAdds, surfListeners, tests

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
  els = []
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
                            els.push(el)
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

test('render', 'items get index and id',
     () => {
       let sc, surf

       surf = makeSurf(50)
       sc = Scroll.make(surf, { itemCount: 10, idForItem: i => 'id-' + i, renderItem: el => el.firstChild = { parent: el } })
       sc.render()
       equal(els[1].dataset.index, 0)
       equal(els[1].dataset.id, 'id-0')
       equal(els[9].dataset.index, 8)
       equal(els[9].dataset.id, 'id-8')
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

Object.entries(tests).forEach(group => globalThis.describe(group[0],
                                                           () => group[1].forEach(t => globalThis.it(t.name,
                                                                                                     t.cb))))
