import * as Opt from './opt.mjs'
//import { d } from './mess.mjs'

let lineHeights, destroyEvent, destroyWatched

destroyEvent = 'scroll-mjs.destroy'

// Created once, like destroyEvent: init() runs again on a font size change,
// but the surfaces live on and their listener is still attached, so the guard
// must survive init() or every font change would add another listener.
destroyWatched = new WeakSet()

function getLineHeightPx
(surf) {
  let base, mult, px

  if (lineHeights.has(surf))
    return lineHeights.get(surf)

  base = parseFloat(globalThis.getComputedStyle(globalThis.document.documentElement).fontSize)
  mult = parseFloat(globalThis.getComputedStyle(surf).getPropertyValue('--line-height') || 1) || 1
  px = base * mult

  lineHeights.set(surf, px)

  // One eviction listener per surface: a lost cache entry must not
  // accumulate another listener every time it is measured again.
  if (destroyWatched.has(surf) == 0) {
    destroyWatched.add(surf)
    surf.addEventListener(destroyEvent, () => {
                                          lineHeights.delete(surf)
                                        })
  }

  return px
}

// True when the surface is showing its end, within a few pixels: a fractional
// scroll (hidpi, a zoom) can stop just short of the exact bottom and a reader
// there still means "follow the listing".
export
function atEnd
(surf) {
  return Math.abs((surf.scrollHeight - Math.ceil(surf.scrollTop)) - surf.clientHeight) < 10
}

export function make
(surf, spec) {
  let onEndCb, onScrollCb, rafId, ro

  function getFirstVisible
  () {
    return Math.floor(surf.scrollTop / getLineHeightPx(surf))
  }

  function visibleCount
  () {
    let avail

    avail = Math.ceil(surf.getBoundingClientRect().height / getLineHeightPx(surf))
    return Math.min(avail, spec.itemCount)
  }

  // The index of the first row the DOM was last drawn for. A scroll that no
  // render has followed leaves it behind the position the listing is at now.
  function renderedFirst
  () {
    let first

    first = surf.querySelector('[data-index]')
    return first ? Number(first.dataset.index) : -1
  }

  // True when the rows on screen are the ones for the current scroll position,
  // so drawing them again would just rebuild the same page. Off by one when a
  // scroll stops part way into a row, so allow a row of slack.
  function drawn
  () {
    let px

    px = getLineHeightPx(surf)
    if (px <= 0)
      return 0
    return Math.abs(renderedFirst() - Math.floor(surf.scrollTop / px)) <= 1
  }

  function render
  () {
    let first, needed, last, frag, padTop, padBottom, i, px

    px = getLineHeightPx(surf)
    first = getFirstVisible()
    needed = visibleCount()
    last = Math.min(first + needed + 5, spec.itemCount)

    frag = new globalThis.DocumentFragment()

    padTop = globalThis.document.createElement('div')
    padTop.style.height = (first * px) + 'px'
    padTop.className = 'bred-gap'
    frag.append(padTop)

    for (i = first; i < last; i++) {
      let item, row

      item = globalThis.document.createElement('div')
      item.style.height = px + 'px'
      spec.renderItem(item, i)
      // The item is only a place to render into: its children join the surface
      // itself, because each one lays its rows out as a grid or a column (dir
      // and the messages view are grids, hex a column), and a wrapper per row
      // would collapse a row into one grid cell. So the index and id go on the
      // first element that survives the move; a marker left on the item would
      // be dropped with it, and then no drawn row could say which row it is.
      row = item.firstChild
      if (row?.dataset) {
        row.dataset.index = i
        row.dataset.id = spec.idForItem(i)
      }
      while (item.firstChild)
        frag.append(item.firstChild)
    }

    padBottom = globalThis.document.createElement('div')
    padBottom.style.height = ((spec.itemCount - last) * px) + 'px'
    padBottom.className = 'bred-gap'
    frag.append(padBottom)

    surf.innerHTML = ''
    surf.append(frag)
  }

  function onScroll
  () {
    if (rafId || onScrollCb == null)
      return
    rafId = globalThis.requestAnimationFrame(() => {
                                               rafId = 0
                                               onScrollCb()
                                             })
  }

  // A wheel or trackpad gesture at either end of the listing cannot scroll any
  // further, so hand it to spec.onEnd, which gets 1 for upwards and 0 for
  // downwards: the dir listing moves the point to the first or last row there,
  // like a scroll up at the top does.
  function onWheel
  (e) {
    let dir, max, stalled

    if (onEndCb == null)
      return
    dir = e.deltaY
    if (dir == 0)
      return
    max = Math.max(0, (surf.scrollHeight || 0) - (surf.clientHeight || 0))
    stalled = dir < 0
              ? (surf.scrollTop <= 0)
              : (surf.scrollTop >= max)
    if (stalled)
      onEndCb(dir < 0 ? 1 : 0)
  }

  spec = spec || {}
  spec.itemCount = spec.itemCount || 0
  spec.renderItem = spec.renderItem || (() => {})
  spec.idForItem = spec.idForItem || (i => i)

  rafId = 0

  // A surface drawn before it was laid out measures a height of zero, and
  // `render` then draws only the five overscan rows and leaves the rest of the
  // pane blank until a scroll redraws it: that is the message log showing its
  // first five entries with empty space below. Observe the box so the first real
  // size draws the page, and a later resize keeps the rows matching the space.
  // Border-box, so the scrollbar a surface grows when its content becomes
  // scrollable is not itself a resize (browse.mjs observes the same box).
  if (globalThis.ResizeObserver)
    ro = new globalThis.ResizeObserver(() => render(), { box: 'border-box' })
  ro?.observe(surf)

  surf.addEventListener('scroll', onScroll)
  surf.addEventListener('wheel', onWheel)

  return { set onScroll
           (fn) {
             onScrollCb = fn
           },

           set onEnd
           (fn) {
             onEndCb = fn
           },

           set renderItem
           (fn) {
             spec.renderItem = fn
           },

           get visibleCount
           () {
             return visibleCount()
           },

           get drawn
           () {
             return drawn()
           },

           toIndex
           (idx) {
             let px, scrollTop

             px = getLineHeightPx(surf)
             scrollTop = idx * px
             surf.scrollTop = scrollTop
             render()
             return surf.querySelector('[data-index="' + idx + '"]')
           },

           scrollTo
           (index) {
             surf.scrollTop = index * getLineHeightPx(surf)
           },

           scrollBy
           (delta) {
             surf.scrollTop += delta * getLineHeightPx(surf)
           },

           refresh
           () {
             surf.scrollTop = 0
             render()
           },

           updateItemCount
           (n) {
             spec.itemCount = n
           },

           // Take a new item count and draw it, following the end only when the
           // reader is already there. The question is asked of the surface this
           // scroll was made for, before the redraw changes its size: the pane
           // above a message log never scrolls (its only in-flow child is the
           // view, height 100%, and the head is absolutely positioned), so
           // asking it always answered "at the end" and pulled a reader who had
           // scrolled up back to the bottom.
           follow
           (n) {
             let at

             at = atEnd(surf)
             spec.itemCount = n
             render()
             if (at && (n > 0))
               surf.scrollTop = (n - 1) * getLineHeightPx(surf)
           },

           render,

           destroy
           () {
             if (rafId)
               globalThis.cancelAnimationFrame(rafId)
             rafId = 0
             ro?.disconnect()
             surf.removeEventListener('scroll', onScroll)
             surf.removeEventListener('wheel', onWheel)
             surf.dispatchEvent(new globalThis.CustomEvent(destroyEvent))
           } }
}

export function init
() {
  lineHeights = new Map()

  // do not recreate destroyWatched here, see above

  Opt.onSet('core.fontSize', () => {
                               lineHeights.clear()
                             })
}
